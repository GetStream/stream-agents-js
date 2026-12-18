import assert from 'node:assert/strict';
import { describe } from 'node:test';

import { ParticipantSource } from '../../src/generated/sfu/video/sfu/models/models.js';
import {
  ErrorCode,
  participant,
  WebsocketReconnectStrategy,
} from '../helpers/fake-sfu.js';
import {
  useRunningClock,
  CALL_ID,
  CALL_TYPE,
  CID,
  scenario,
  SVJS,
  USER_ID,
  USER_TOKEN,
  useFakeClock,
} from './harness.js';
import { PLATFORM_DETAILS } from './platform.js';

/*
 * Joining: the coordinator's join, then the SFU socket and its joinRequest.
 * Paths below are under stream-video-js@87866c1d9 packages/client/src/.
 */

describe('join', () => {
  scenario(
    'asks the coordinator for credentials, then opens the SFU socket and sends joinRequest first',
    [
      `${SVJS} Call.ts:1544-1573 (coordinator join before the SFU client)`,
      `${SVJS} Call.ts:2247-2275 (doJoinRequest: location hint, then POST)`,
      `${SVJS} gen/coordinator/video/VideoApi.ts:296 (/api/v2/video/call/{type}/{id}/join)`,
      `${SVJS} StreamSfuClient.ts:614-702 (joinRequest once the socket is open)`,
    ],
    async ({ fake, call }) => {
      await call.join({ create: true });

      const [hint, join] = [fake.hints[0], fake.joins[0]];
      assert.ok(hint && join, 'a location hint and a coordinator join');
      assert.equal(fake.joins.length, 1);
      // Decision 3 in tests/call/README.md: /api/v2, as stream-video-js (the brief said /video/call/...)
      assert.equal(
        join.path,
        `/api/v2/video/call/${CALL_TYPE}/${CALL_ID}/join`,
      );
      assert.ok(
        hint.seq < join.seq,
        'the hint is read before the join is sent',
      );

      const socket = fake.socket;
      const opened = fake.recorded.find(
        (r) => r.kind === 'open' && r.socket === socket,
      );
      assert.ok(
        opened && join.seq < opened.seq,
        'the socket opens after the coordinator answered',
      );
      assert.equal(socket.edge, join.edge);
      assert.equal(
        socket.received[0]?.payload.oneofKind,
        'joinRequest',
        'joinRequest is the first message',
      );
    },
  );

  scenario(
    'sends the coordinator create, the location and e2ee, with the user token',
    [
      `${SVJS} Call.ts:2265-2274 (JoinCallRequest: ...data, location, e2ee)`,
      `${SVJS} coordinator/connection/client.ts:648-650, 665-683 (Authorization, stream-auth-type, api_key, user_id)`,
    ],
    async ({ fake, call }) => {
      await call.join({ create: true });
      const join = fake.joins[0];
      assert.ok(join);
      assert.equal(join.body.create, true);
      assert.equal(join.body.location, 'AMS');
      assert.equal(join.body.e2ee, false);
      assert.equal(join.body.migrating_from, undefined);
      assert.equal(join.body.migrating_from_list, undefined);
      assert.equal(join.headers.authorization, USER_TOKEN);
      assert.equal(join.headers['stream-auth-type'], 'jwt');
      assert.equal(join.query.get('api_key'), fake.apiKey);
      assert.equal(join.query.get('user_id'), USER_ID);
    },
  );

  scenario(
    'opens the SFU socket on ws_endpoint with attempt, user_id, api_key, user_session_id and cid',
    [
      `${SVJS} StreamSfuClient.ts:103-109, 296-302, 317 (socket URL parameters)`,
      `${SVJS} Call.ts:1604-1606 (the first SFU client's tag is 0)`,
    ],
    async ({ fake, call }) => {
      await call.join({ create: true });
      const socket = fake.socket;
      const join = socket.requests('joinRequest')[0];
      assert.ok(join);
      assert.deepEqual(Object.fromEntries(socket.query), {
        attempt: '0',
        user_id: USER_ID,
        api_key: fake.apiKey,
        user_session_id: join.sessionId,
        cid: CID,
      });
    },
  );

  scenario(
    'fills joinRequest as stream-video-js does for a first join, audio only',
    [
      `${SVJS} Call.ts:1628-1685 (generic SDPs, preferred options, capabilities, source)`,
      `${SVJS} StreamSfuClient.ts:687-696 (sessionId and the SFU token)`,
      `${SVJS} Call.ts:1625, 1664 (unifiedSessionId is the first session id)`,
      `${SVJS} Call.ts:387-389 (default capabilities: SUBSCRIBER_VIDEO_PAUSE)`,
      'deviation: no ClientCapability is sent',
      `${SVJS} helpers/client-details.ts:133-141 (os, device, webrtcVersion)`,
      'deviation: audio only, no video m-section in the generic SDPs',
    ],
    async ({ fake, call }) => {
      await call.join({ create: true });
      const request = fake.socket.requests('joinRequest')[0];
      assert.ok(request);
      assert.equal(
        request.token,
        'sfu-token-1',
        'the SFU token from the coordinator credentials',
      );
      assert.ok(request.sessionId, 'a session id');
      assert.equal(request.unifiedSessionId, request.sessionId);
      assert.equal(request.fastReconnect, false);
      assert.equal(request.reconnectDetails, undefined);
      assert.deepEqual(request.preferredPublishOptions, []);
      assert.deepEqual(request.preferredSubscribeOptions, []);
      assert.deepEqual(request.capabilities, [], 'no capabilities (deviation)');
      assert.equal(request.source, ParticipantSource.WEBRTC_UNSPECIFIED);

      assert.match(request.subscriberSdp, /^m=audio /m);
      assert.match(request.subscriberSdp, /^a=recvonly$/m);
      assert.doesNotMatch(request.subscriberSdp, /^m=video /m);
      assert.match(request.publisherSdp, /^m=audio /m);
      assert.match(request.publisherSdp, /^a=sendonly$/m);
      assert.doesNotMatch(request.publisherSdp, /^m=video /m);

      const details = request.clientDetails;
      assert.ok(details?.sdk, 'the SDK part is the call client’s');
      assert.deepEqual(details.os, PLATFORM_DETAILS.os);
      assert.deepEqual(details.device, PLATFORM_DETAILS.device);
      assert.equal(details.webrtcVersion, PLATFORM_DETAILS.webrtcVersion);
    },
  );

  scenario(
    'makes the generic SDPs on two throwaway peer connections with one audio transceiver each',
    [
      `${SVJS} rtc/codecs.ts:12-32 (getGenericSdp: transceivers, createOffer, stop, close)`,
      `${SVJS} Call.ts:1641-1644 (recvonly for the subscriber, sendonly for the publisher)`,
      'deviation: no video transceiver',
    ],
    async ({ fake, platform, call }) => {
      await call.join({ create: true });
      const request = fake.socket.requests('joinRequest')[0];
      assert.ok(request);
      const throwaways = platform.throwaways;
      assert.equal(throwaways.length, 2);
      const directions = throwaways.flatMap((pc) =>
        pc.operations.flatMap((o) =>
          o.op === 'addTransceiver' ? [`${o.kind}:${o.direction}`] : [],
        ),
      );
      assert.deepEqual(directions.sort(), ['audio:recvonly', 'audio:sendonly']);
      for (const pc of throwaways)
        assert.ok(pc.transceivers.every((t) => t.stopped));
    },
  );

  scenario(
    'goes idle → joining → joined, and lists the local participant from the call state',
    [
      `${SVJS} Call.ts:1535, 1734-1736 (JOINING, then JOINED)`,
      `${SVJS} Call.ts:1704-1710, store/CallState.ts:1255-1283 (participants from callState)`,
    ],
    async ({ fake, call, states, now }) => {
      fake.joinBehaviour = (socket) => {
        socket.remoteParticipants = [
          participant({ userId: 'agent', sessionId: 'agent-1' }),
        ];
        return { kind: 'accept' };
      };
      assert.equal(now().callingState, 'idle');
      await call.join({ create: true });
      assert.deepEqual(states, ['idle', 'joining', 'joined']);

      const sessionId = fake.socket.sessionId;
      const { participants, localParticipant } = now();
      assert.deepEqual(
        participants.map((p) => [p.userId, p.sessionId, p.isLocal]),
        [
          [USER_ID, sessionId, true],
          ['agent', 'agent-1', false],
        ],
      );
      assert.equal(localParticipant?.sessionId, sessionId);
    },
  );

  scenario(
    'gives a join asked for while joining the one under way, and refuses one once joined',
    [
      `${SVJS} Call.ts:1334 (join = singleFlight(...))`,
      `${SVJS} helpers/concurrency.ts:55-69 (singleFlight returns the pending promise)`,
      `${SVJS} Call.ts:1356-1358 (Illegal State: call.join() shall be called only once)`,
    ],
    async ({ fake, platform, call }) => {
      const first = call.join({ create: true });
      const second = call.join({ create: true });
      await Promise.all([first, second]);
      assert.equal(fake.joins.length, 1);
      assert.equal(fake.sockets.length, 1);
      assert.equal(
        platform.operations.filter((o) => o.op === 'getMicrophone').length,
        1,
        'the microphone opened once',
      );
      await assert.rejects(call.join({ create: true }), /only once/);
      assert.equal(fake.joins.length, 1);
    },
  );

  scenario(
    'gives up on an SFU that never answers joinRequest after 5 s, closing the socket with 4101, and retries',
    [
      `${SVJS} StreamSfuClient.ts:255, 680-685 (joinResponseTimeout 5000 ms)`,
      `${SVJS} Call.ts:1711-1723 (close with JOIN_FAILED, restore the state)`,
      `${SVJS} StreamSfuClient.ts:238 (JOIN_FAILED = 4101)`,
      `${SVJS} Call.ts:1440-1492 (retry, sleeping retryInterval(attempt))`,
      `${SVJS} Call.ts:1544-1551 (the retry reuses the credentials: no second coordinator join)`,
    ],
    async ({ fake, call }, t) => {
      const clock = useFakeClock(t);
      fake.joinBehaviour = (socket) =>
        socket.index === 1 ? { kind: 'ignore' } : { kind: 'accept' };
      const joined = call.join({ create: true });
      await fake.waitForSocket(1);
      await fake.sockets[0]?.waitForRequest('joinRequest');
      await clock.advance(4900);
      assert.equal(fake.sockets[0]?.isOpen, true, 'still waiting at 4.9 s');
      await clock.advance(200);
      const closed = await fake.sockets[0]?.closed;
      assert.equal(closed?.code, 4101);
      await clock.advance(1000); // retryInterval(0) is 250-500 ms
      await joined;
      assert.equal(fake.joins.length, 1);
      assert.deepEqual(
        fake.sockets.map((s) => s.edge),
        ['sfu-1', 'sfu-1'],
      );
    },
  );

  scenario(
    'retries a failing join 3 times, asking the coordinator to avoid an SFU that failed twice',
    [
      `${SVJS} Call.ts:1337, 1435 (maxJoinRetries defaults to 3)`,
      `${SVJS} Call.ts:1466-1490 (two failures on one SFU set migrating_from and migrating_from_list)`,
      `${SVJS} Call.ts:1544-1551 (only a join with migrating_from asks the coordinator again)`,
    ],
    async ({ fake, call, now }, t) => {
      const clock = useFakeClock(t);
      fake.joinBehaviour = () => ({ kind: 'ignore' });
      const joined = call.join({ create: true });
      const failure = assert.rejects(joined);
      for (let i = 1; i <= 3; i++) {
        await fake.waitForSocket(i);
        await clock.advance(5100 + 5000);
      }
      await failure;
      assert.deepEqual(
        fake.joins.map((j) => [
          j.body.migrating_from,
          j.body.migrating_from_list,
        ]),
        [
          [undefined, undefined],
          ['sfu-1', ['sfu-1']],
        ],
      );
      assert.deepEqual(
        fake.sockets.map((s) => s.edge),
        ['sfu-1', 'sfu-1', 'sfu-2'],
      );
      assert.equal(
        now().callingState,
        'idle',
        'the state before the join is restored',
      );
    },
  );

  scenario(
    'moves to another SFU right away when the SFU refuses the join as full',
    [
      `${SVJS} StreamSfuClient.ts:647-653 (a join error code rejects the join)`,
      `${SVJS} errors/SfuJoinError.ts:18-25 (SFU_FULL, SFU_SHUTTING_DOWN, CALL_PARTICIPANT_LIMIT_REACHED)`,
      `${SVJS} Call.ts:1466-1478 (switchSfu sets migrating_from on the first failure)`,
    ],
    async ({ fake, call }, t) => {
      useRunningClock(t);
      fake.joinBehaviour = (socket) =>
        socket.index === 1
          ? {
              kind: 'refuse',
              code: ErrorCode.SFU_FULL,
              strategy: WebsocketReconnectStrategy.REJOIN,
            }
          : { kind: 'accept' };
      await call.join({ create: true });
      assert.equal(fake.joins.length, 2);
      assert.equal(fake.joins[1]?.body.migrating_from, 'sfu-1');
      assert.deepEqual(fake.joins[1]?.body.migrating_from_list, ['sfu-1']);
      assert.equal(fake.socket.edge, 'sfu-2');
    },
  );

  scenario(
    'fails at once, without retrying, on an unrecoverable coordinator error',
    [
      `${SVJS} Call.ts:1458-1464 (ErrorFromResponse.unrecoverable is thrown)`,
      `${SVJS} coordinator/connection/client.ts:570-577 (unrecoverable from the response body)`,
    ],
    async ({ fake, call, now }) => {
      fake.onJoin = () => ({
        status: 403,
        body: { code: 17, message: 'not allowed', unrecoverable: true },
      });
      await assert.rejects(call.join({ create: true }));
      assert.equal(fake.joins.length, 1);
      assert.equal(fake.sockets.length, 0);
      assert.equal(now().callingState, 'idle');
    },
  );

  scenario(
    'retries a coordinator join that failed for a recoverable reason',
    [
      `${SVJS} Call.ts:1440-1492 (any other error is retried, up to maxJoinRetries)`,
    ],
    async ({ fake, call, states }, t) => {
      useRunningClock(t);
      fake.onJoin = (_join, calls) =>
        calls === 1
          ? { status: 500, body: { code: -1, message: 'boom' } }
          : undefined;
      await call.join({ create: true });
      assert.equal(fake.joins.length, 2);
      assert.equal(states.at(-1), 'joined');
    },
  );

  scenario(
    'asks for a new user token and repeats the join when the coordinator says it expired',
    [
      `${SVJS} coordinator/connection/client.ts:552-564 (TOKEN_EXPIRED: load the token again, repeat)`,
      `${SVJS} coordinator/connection/utils.ts:36 (TOKEN_EXPIRED = 40)`,
      'src/call/types.ts VoiceCallCredentials.token (asked again whenever the coordinator says it expired)',
    ],
    async ({ fake, call, tokenRequests }) => {
      fake.onJoin = (_join, calls) =>
        calls === 1
          ? { status: 401, body: { code: 40, message: 'token expired' } }
          : undefined;
      await call.join({ create: true });
      assert.equal(fake.joins.length, 2);
      assert.ok(tokenRequests() >= 2, 'the token was asked for again');
    },
  );

  scenario(
    'gives up on an expired token the provider hands back again, rather than asking forever',
    [
      `${SVJS} coordinator/connection/client.ts:554 (no refresh for a static token)`,
      'deviation: the token always comes from a provider here; the same one back is given up on',
    ],
    async ({ fake, call, now }, t) => {
      const clock = useFakeClock(t);
      fake.onJoin = () => ({
        status: 401,
        body: { code: 40, message: 'token expired' },
      });
      const failure = assert.rejects(call.join({ create: true }));
      await clock.advance(60_000, 250);
      await failure;
      assert.ok(
        fake.joins.length <= 3,
        `one request per join attempt, got ${fake.joins.length}`,
      );
      assert.notEqual(now().callingState, 'joined');
    },
    { token: async () => USER_TOKEN },
  );

  scenario(
    'loads a new token at most 3 times per request when the coordinator keeps saying it expired',
    [
      `${SVJS} coordinator/connection/client.ts:552-564 (TOKEN_EXPIRED: load the token again, repeat)`,
      'deviation: bounded, as a provider may keep minting tokens the coordinator refuses',
    ],
    async ({ fake, call, tokenRequests }, t) => {
      const clock = useFakeClock(t);
      fake.onJoin = () => ({
        status: 401,
        body: { code: 40, message: 'token expired' },
      });
      const failure = assert.rejects(call.join({ create: true }));
      await clock.advance(120_000, 250);
      await failure;
      // each of at most 3 join attempts: the request, then 3 more with a new token
      assert.ok(fake.joins.length <= 12, `got ${fake.joins.length}`);
      assert.ok(tokenRequests() >= 4, 'new tokens were asked for');
    },
  );
});
