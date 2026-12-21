import assert from 'node:assert/strict';
import { describe } from 'node:test';

import { WebsocketReconnectStrategy } from '../helpers/fake-sfu.js';
import {
  joinAndPublish,
  scenario,
  SVJS,
  useFakeClock,
  useRunningClock,
} from './harness.js';

/*
 * Going offline and back online, as MediaPlatform.onNetworkChange reports it (D12: it replaces
 * stream-video-js's `network.changed` event and NetworkReachabilityChecker; the platform's word
 * is taken, with no reachability probe and no periodic rechecks).
 * Paths below are under stream-video-js@87866c1d9 packages/client/src/.
 */

describe('offline', () => {
  scenario(
    'goes offline when the platform says so, and stops reporting stats',
    [
      `${SVJS} Call.ts:2894-2906 (network.changed → offlineState)`,
      `${SVJS} helpers/networkReachability.ts:184-201 (goOffline: OFFLINE, stats paused)`,
      `${SVJS} Call.ts:450-451 (setStatsPaused stops the reporter)`,
    ],
    async (world, t) => {
      const { fake, platform } = world;
      const clock = useFakeClock(t);
      await joinAndPublish(world);
      await clock.advance(15_000);
      platform.setOnline(false);
      await world.waitForState('offline');
      const before = fake.calls('SendStats').length;
      await clock.advance(30_000);
      assert.equal(
        fake.calls('SendStats').length,
        before,
        'no stats while offline',
      );
      assert.equal(fake.joins.length, 1, 'no reconnect while offline');
    },
  );

  scenario(
    'ignores going offline before the first join',
    [
      `${SVJS} Call.ts:2901-2904 (offline is ignored until the call has joined once)`,
    ],
    async ({ platform, call, now, fake }) => {
      platform.setOnline(false);
      assert.equal(now().callingState, 'idle');
      platform.setOnline(true);
      await call.join({ create: true });
      assert.equal(now().callingState, 'joined');
      assert.equal(fake.joins.length, 1);
    },
  );

  scenario(
    'rejoins when back online: the old socket closed with 4100, reason network_back_online',
    [
      `${SVJS} helpers/networkReachability.ts:232-243 (goOnline: discard the SFU socket, then reconnect)`,
      `${SVJS} Call.ts:444-449, StreamSfuClient.ts:402 (close 4100, 'js-client: Closing WS to reconnect after going online')`,
      `${SVJS} Call.ts:2918-2933 (FAST within the deadline, else REJOIN; reason network_back_online)`,
      `${SVJS} rtc/types.ts:25-40 (ReconnectReason.NETWORK_BACK_ONLINE)`,
      'deviation D12: FAST is handled as REJOIN',
    ],
    async (world) => {
      const { fake, platform } = world;
      await joinAndPublish(world);
      const first = fake.socket;
      platform.setOnline(false);
      await world.waitForState('offline');
      platform.setOnline(true);

      const closed = await first.closed;
      assert.equal(closed.code, 4100);
      assert.equal(
        closed.reason,
        'js-client: Closing WS to reconnect after going online',
      );
      const second = await fake.waitForSocket(2);
      const request = await second.waitForRequest('joinRequest');
      assert.equal(
        request.reconnectDetails?.strategy,
        WebsocketReconnectStrategy.REJOIN,
      );
      assert.equal(request.reconnectDetails?.reason, 'network_back_online');
      await world.waitForState('joined');
    },
  );

  scenario(
    'waits for the network when the socket drops while offline',
    [
      `${SVJS} Call.ts:2404-2413 (a lost socket while offline waits for the network)`,
      `${SVJS} Call.ts:2558-2562 (reconnect awaits offlineState.networkAvailable)`,
      `${SVJS} rtc/__tests__/Call.reconnect.test.ts:2192, 2170 (offline instead of reconnecting; reconnect on online)`,
    ],
    async (world, t) => {
      useRunningClock(t);
      const { fake, platform } = world;
      await joinAndPublish(world);
      platform.setOnline(false);
      await world.waitForState('offline');
      fake.socket.drop();
      await new Promise((r) => setTimeout(r, 500));
      assert.equal(fake.sockets.length, 1, 'no new socket while offline');
      assert.equal(world.now().callingState, 'offline');

      platform.setOnline(true);
      await fake.waitForSocket(2);
      await world.waitForState('joined');
      assert.equal(
        fake.sockets.length,
        2,
        'one rejoin, not one per lost socket',
      );
    },
  );

  scenario(
    'leaves cleanly while offline',
    [
      `${SVJS} Call.ts:901 (leave releases the offline state)`,
      `${SVJS} helpers/networkReachability.ts:186, 207-210 (no offline handling while leaving)`,
    ],
    async (world, t) => {
      useRunningClock(t);
      const { fake, platform, call } = world;
      await joinAndPublish(world);
      platform.setOnline(false);
      await world.waitForState('offline');
      await call.leave();
      assert.equal(world.now().callingState, 'left');
      platform.setOnline(true);
      await new Promise((r) => setTimeout(r, 300));
      assert.equal(
        fake.sockets.length,
        1,
        'back online after leaving: no rejoin',
      );
    },
  );
});
