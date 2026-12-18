import assert from 'node:assert/strict';
import { describe } from 'node:test';

import {
  CallEndedReason,
  ErrorCode,
  sfuEvents,
  TrackType,
  WebsocketReconnectStrategy,
  type FakeSfuSocket,
} from '../helpers/fake-sfu.js';
import {
  useRunningClock,
  joinAndPublish,
  scenario,
  SVJS,
  useFakeClock,
  type World,
} from './harness.js';

/*
 * Reconnecting: REJOIN (a new session, through the coordinator), MIGRATE (the same session on
 * another SFU), what starts each (error events, goAway, a lost socket), and what ends the call.
 * FAST is handled as REJOIN (D12).
 * Paths below are under stream-video-js@87866c1d9 packages/client/src/.
 */

const { REJOIN, MIGRATE, FAST, DISCONNECT, UNSPECIFIED } =
  WebsocketReconnectStrategy;

const sfuError = (
  strategy: WebsocketReconnectStrategy,
  code = ErrorCode.INTERNAL_SERVER_ERROR,
) => sfuEvents.error(code, 'sfu hiccup', strategy);

/** Waits for the `n`th socket's joinRequest and returns both. */
const nextJoin = async (world: World, n: number) => {
  const socket = await world.fake.waitForSocket(n);
  const request = await socket.waitForRequest('joinRequest');
  return { socket, request };
};

/** Asserts a REJOIN onto socket `n` happened, against the session on `previous`. */
const assertRejoined = async (world: World, previous: FakeSfuSocket, n = 2) => {
  const { fake } = world;
  const { socket, request } = await nextJoin(world, n);
  await world.waitForState('joined');
  assert.notEqual(
    request.sessionId,
    previous.sessionId,
    'REJOIN starts a new session',
  );
  assert.equal(socket.query.get('user_session_id'), request.sessionId);
  assert.equal(request.fastReconnect, false);
  assert.equal(request.reconnectDetails?.strategy, REJOIN);
  assert.equal(request.reconnectDetails?.previousSessionId, previous.sessionId);
  assert.equal(request.reconnectDetails?.fromSfuId, previous.edge);
  assert.equal(fake.joins.length, n, 'a REJOIN asks the coordinator again');
  return { socket, request };
};

describe('reconnect', () => {
  scenario(
    'rejoins when the SFU sends an error with REJOIN: a new session, through the coordinator',
    [
      `${SVJS} Call.ts:2852-2891 (the error event's reconnectStrategy drives reconnect)`,
      `${SVJS} Call.ts:2739-2761 (reconnectRejoin: RECONNECTING, doJoin, restore tracks)`,
      `${SVJS} Call.ts:1544-1551, 1602-1619 (coordinator join; a new SFU client without a session id)`,
      `${SVJS} Call.ts:1893-1910 (reconnectDetails)`,
      `${SVJS} rtc/__tests__/Call.reconnect.test.ts:2464 (new SFU session on rejoin)`,
    ],
    async (world) => {
      const { fake, states } = world;
      await joinAndPublish(world);
      const first = fake.socket;
      const firstJoin = first.requests('joinRequest')[0];
      assert.ok(firstJoin);
      first.send(sfuError(REJOIN));
      const { socket, request } = await assertRejoined(world, first);

      assert.deepEqual(states, [
        'idle',
        'joining',
        'joined',
        'reconnecting',
        'joining',
        'joined',
      ]);
      assert.equal(socket.query.get('attempt'), '1', 'the second SFU client');
      assert.equal(fake.joins[1]?.body.migrating_from, undefined);
      assert.equal(request.reconnectDetails?.reconnectAttempt, 1);
      assert.equal(request.reconnectDetails?.reason, 'sfu hiccup');
      assert.deepEqual(
        request.reconnectDetails?.announcedTracks.map((t) => t.trackType),
        [TrackType.AUDIO],
      );
      assert.equal(
        request.unifiedSessionId,
        firstJoin.unifiedSessionId,
        'the unified session id is kept',
      );
    },
  );

  scenario(
    'rejoins with the publish options the SFU gave, rather than preferred ones',
    [
      `${SVJS} Call.ts:1657-1662 (reconnecting: currentPublishOptions, no preferred subscribe options)`,
    ],
    async (world) => {
      const { fake } = world;
      await joinAndPublish(world);
      fake.socket.send(sfuError(REJOIN));
      const { request } = await nextJoin(world, 2);
      // Decision 8 in tests/call/README.md: echo the SFU's options, its video option included.
      assert.deepEqual(
        request.preferredPublishOptions.map((o) => o.trackType),
        [TrackType.AUDIO, TrackType.VIDEO],
      );
      assert.deepEqual(request.preferredSubscribeOptions, []);
    },
  );

  scenario(
    'leaves the old session after a rejoin: leaveCallRequest on the old socket, then a clean close',
    [
      `${SVJS} Call.ts:1793-1797 (a healthy previous socket: leaveAndClose)`,
      `${SVJS} StreamSfuClient.ts:439-468, 760-772 (leaveCallRequest, then close 1000)`,
    ],
    async (world) => {
      const { fake } = world;
      await joinAndPublish(world);
      const first = fake.socket;
      first.send(sfuError(REJOIN));
      await assertRejoined(world, first);
      const leave = await first.waitForRequest('leaveCallRequest');
      assert.equal(leave.sessionId, first.sessionId);
      assert.match(leave.reason, /reconnect with strategy: REJOIN/);
      const closed = await first.closed;
      assert.equal(closed.code, 1000);
      assert.equal(closed.byServer, false);
    },
  );

  scenario(
    'publishes the microphone again in the new session, and reports the reconnection time',
    [
      `${SVJS} Call.ts:2754-2760 (restorePublishedTracks, then sendReconnectionTime(REJOIN))`,
      `${SVJS} Call.ts:2939-2973 (the audio track is published again)`,
      `${SVJS} stats/SfuStatsReporter.ts:99-109 (telemetry reconnection)`,
    ],
    async (world) => {
      const { fake } = world;
      await joinAndPublish(world);
      const first = fake.socket;
      first.send(sfuError(REJOIN));
      const { socket } = await assertRejoined(world, first);
      const republished = await fake.waitFor(
        () =>
          fake
            .calls('SetPublisher')
            .find((c) => c.request.sessionId === socket.sessionId),
        'SetPublisher in the new session',
      );
      assert.equal(republished.edge, socket.edge);
      assert.deepEqual(
        republished.request.tracks.map((t) => t.trackType),
        [TrackType.AUDIO],
      );
      const telemetry = await fake.waitFor(
        () =>
          fake
            .calls('SendStats')
            .find(
              (c) => c.request.telemetry?.data.oneofKind === 'reconnection',
            ),
        'reconnection telemetry',
      );
      const data = telemetry.request.telemetry?.data;
      assert.ok(
        data?.oneofKind === 'reconnection' &&
          data.reconnection.strategy === REJOIN,
      );
    },
  );

  scenario(
    'handles an error asking for FAST as a REJOIN',
    [
      `${SVJS} Call.ts:2577-2579, 2706-2733 (reconnectFast)`,
      'deviation D12: FAST is handled as REJOIN',
    ],
    async (world) => {
      const { fake } = world;
      await joinAndPublish(world);
      const first = fake.socket;
      first.send(sfuError(FAST));
      const { request } = await assertRejoined(world, first);
      assert.equal(request.fastReconnect, false);
    },
  );

  scenario(
    'rejoins when the SFU socket is lost while joined (FAST is handled as REJOIN)',
    [
      `${SVJS} StreamSfuClient.ts:344-355, 380-387 (a server close notifies onSignalClose)`,
      `${SVJS} Call.ts:2379-2422 (handleSfuSignalClose: FAST if both peer connections are healthy)`,
      `${SVJS} __tests__/StreamSfuClient.test.ts:326 (server-initiated close)`,
      'deviation D12: FAST is handled as REJOIN',
    ],
    async (world) => {
      const { fake } = world;
      await joinAndPublish(world);
      const first = fake.socket;
      first.drop();
      await assertRejoined(world, first);
    },
  );

  scenario(
    'rejoins when the SFU closes the socket with an error code',
    [`${SVJS} Call.ts:2379-2422`, 'deviation D12: FAST is handled as REJOIN'],
    async (world) => {
      const { fake } = world;
      await joinAndPublish(world);
      const first = fake.socket;
      first.close(4002, 'sfu going down');
      await assertRejoined(world, first);
    },
  );

  scenario(
    'migrates on goAway: the same session on another SFU, the old one closed once migration completes',
    [
      `${SVJS} Call.ts:2840-2850 (goAway → reconnect(MIGRATE))`,
      `${SVJS} Call.ts:2767-2828 (reconnectMigrate: MIGRATING, migrating_from, wait, JOINED, close the old)`,
      `${SVJS} Call.ts:1617-1619 (the previous session id is kept)`,
      `${SVJS} StreamSfuClient.ts:589-612 (enterMigration waits for participantMigrationComplete)`,
    ],
    async (world) => {
      const { fake, platform, states } = world;
      await joinAndPublish(world);
      const first = fake.socket;
      const [oldPublisher] = platform.publishers;
      first.send(sfuEvents.goAway());

      const { socket, request } = await nextJoin(world, 2);
      const join = fake.joins[1];
      assert.ok(join);
      assert.equal(join.body.migrating_from, 'sfu-1');
      assert.deepEqual(join.body.migrating_from_list, ['sfu-1']);
      assert.equal(socket.edge, 'sfu-2');
      assert.equal(
        request.sessionId,
        first.sessionId,
        'MIGRATE keeps the session',
      );
      assert.equal(request.reconnectDetails?.strategy, MIGRATE);
      assert.equal(request.reconnectDetails?.fromSfuId, 'sfu-1');
      assert.equal(request.reconnectDetails?.previousSessionId, '');

      await fake.waitFor(
        () => fake.calls('SetPublisher').find((c) => c.edge === 'sfu-2'),
        'SetPublisher on the new SFU',
      );
      // performJoin sets JOINING (Call.ts:1535); JOINED waits for the old SFU (Call.ts:2812-2818)
      assert.equal(
        world.now().callingState,
        'joining',
        'not joined until the old SFU says it is done',
      );
      assert.equal(first.isOpen, true);

      first.send(sfuEvents.participantMigrationComplete());
      await world.waitForState('joined');
      const closed = await first.closed;
      assert.equal(closed.code, 1000);
      assert.equal(closed.reason, 'js-client: Migrating away');
      assert.equal(
        first.requests('leaveCallRequest').length,
        0,
        'the session lives on: no leave',
      );
      assert.equal(oldPublisher?.closed, true);
      assert.deepEqual(states.slice(-3), ['migrating', 'joining', 'joined']);
    },
  );

  scenario(
    'rejoins when the migration does not complete within 7 s',
    [
      `${SVJS} StreamSfuClient.ts:589-612 (enterMigration times out after 7000 ms)`,
      `${SVJS} Call.ts:2663-2685 (a failed migration is followed by REJOIN)`,
    ],
    async (world, t) => {
      const { fake } = world;
      const clock = useFakeClock(t);
      await joinAndPublish(world);
      fake.socket.send(sfuEvents.goAway());
      await nextJoin(world, 2);
      await clock.advance(7100);
      await clock.advance(6000); // the backoff before the next attempt
      const { request } = await nextJoin(world, 3);
      assert.equal(request.reconnectDetails?.strategy, REJOIN);
      assert.equal(
        fake.joins[2]?.body.migrating_from,
        undefined,
        'the migration hints are not kept',
      );
    },
  );

  scenario(
    'migrates when the SFU sends an error with MIGRATE',
    [`${SVJS} Call.ts:2877-2891 (any other strategy is passed to reconnect)`],
    async (world) => {
      const { fake } = world;
      await joinAndPublish(world);
      const first = fake.socket;
      first.send(sfuError(MIGRATE, ErrorCode.PARTICIPANT_MIGRATING_OUT));
      const { request } = await nextJoin(world, 2);
      assert.equal(request.reconnectDetails?.strategy, MIGRATE);
      assert.equal(request.sessionId, first.sessionId);
      assert.equal(fake.joins[1]?.body.migrating_from, 'sfu-1');
    },
  );

  scenario(
    'leaves when the SFU sends an error with DISCONNECT',
    [
      `${SVJS} Call.ts:2872-2876 (DISCONNECT: leave the call)`,
      `${SVJS} StreamSfuClient.ts:774-783 (the leaveCallRequest is a fire-and-forget ws.send)`,
    ],
    async (world) => {
      const { fake } = world;
      await joinAndPublish(world);
      const first = fake.socket;
      first.send(sfuError(DISCONNECT));
      await world.waitForState('left');
      await first.closed;
      assert.equal(fake.joins.length, 1);
      assert.equal(first.requests('leaveCallRequest').length, 1);
    },
  );

  scenario(
    'ignores errors with no strategy, and join errors once joined',
    [
      `${SVJS} Call.ts:2867-2871 (join error codes and UNSPECIFIED are not reconnected)`,
      `${SVJS} errors/SfuJoinError.ts:18-25`,
    ],
    async (world, t) => {
      useRunningClock(t);
      const { fake } = world;
      await joinAndPublish(world);
      fake.socket.send(sfuError(UNSPECIFIED));
      fake.socket.send(sfuEvents.error(ErrorCode.SFU_FULL, 'full', MIGRATE));
      await new Promise((r) => setTimeout(r, 500));
      assert.equal(fake.joins.length, 1);
      assert.equal(fake.sockets.length, 1);
      assert.equal(world.now().callingState, 'joined');
    },
  );

  scenario(
    'leaves when the SFU ends the call',
    [`${SVJS} events/call.ts:37-65 (callEnded → leave)`],
    async (world) => {
      const { fake } = world;
      await joinAndPublish(world);
      fake.socket.send(sfuEvents.callEnded(CallEndedReason.ENDED));
      await world.waitForState('left');
      assert.equal(fake.joins.length, 1);
    },
  );

  scenario(
    'asks the coordinator to avoid an SFU after two failed rejoins on it',
    [
      `${SVJS} Call.ts:2580-2597, 2614-2626 (sfuRejoinFailures; migrating_from once an SFU failed twice)`,
      `${SVJS} rtc/__tests__/Call.reconnect.test.ts:513-538`,
    ],
    async (world, t) => {
      const { fake } = world;
      const clock = useFakeClock(t);
      await joinAndPublish(world);
      fake.joinBehaviour = (socket) =>
        socket.index <= 3 ? { kind: 'ignore' } : { kind: 'accept' };
      fake.socket.send(sfuError(REJOIN));
      for (let n = 2; n <= 4; n++) {
        await nextJoin(world, n);
        await clock.advance(5100 + 5000);
      }
      await world.waitForState('joined');
      assert.deepEqual(
        fake.joins
          .slice(1)
          .map((j) => [j.body.migrating_from, j.body.migrating_from_list]),
        [
          [undefined, undefined],
          [undefined, undefined],
          ['sfu-1', ['sfu-1']],
        ],
      );
      assert.equal(fake.socket.edge, 'sfu-2');
    },
  );

  scenario(
    'does not reconnect when the socket closes while the call is being left',
    [
      `${SVJS} Call.ts:2455-2461 (no reconnect while a leave is in progress)`,
      `${SVJS} rtc/__tests__/Call.reconnect.test.ts:1431`,
    ],
    async (world, t) => {
      useRunningClock(t);
      const { fake, call } = world;
      await joinAndPublish(world);
      const first = fake.socket;
      fake.handle('SendStats', () => ({ delayMs: 200 }));
      const leaving = call.leave();
      first.drop();
      await leaving;
      await new Promise((r) => setTimeout(r, 300));
      assert.equal(fake.joins.length, 1);
      assert.equal(fake.sockets.length, 1);
      assert.equal(world.now().callingState, 'left');
    },
  );
});
