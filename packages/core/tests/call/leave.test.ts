import assert from 'node:assert/strict';
import { describe } from 'node:test';

import {
  useRunningClock,
  joinAndPublish,
  scenario,
  SVJS,
  useFakeClock,
} from './harness.js';

/*
 * Leaving the call: one last stats report, the peer connections closed, the SFU told with
 * leaveCallRequest, the socket closed cleanly, and the device let go.
 * Paths below are under stream-video-js@87866c1d9 packages/client/src/.
 */

describe('leave', () => {
  scenario(
    'tells the SFU with leaveCallRequest, then closes the socket with 1000 and the reason',
    [
      `${SVJS} Call.ts:903, 930 (default reason 'user is leaving the call', then leaveAndClose)`,
      `${SVJS} StreamSfuClient.ts:439-468 (leaveCallRequest, then close NORMAL_CLOSURE)`,
      `${SVJS} StreamSfuClient.ts:760-772 (notifyLeave: sessionId and reason)`,
      `${SVJS} __tests__/StreamSfuClient.test.ts:356 (notifies the SFU when the join had completed)`,
    ],
    async (world, t) => {
      useRunningClock(t);
      const { fake, call, states } = world;
      await joinAndPublish(world);
      const socket = fake.socket;
      await call.leave();
      const leave = await socket.waitForRequest('leaveCallRequest');
      assert.equal(leave.sessionId, socket.sessionId);
      assert.equal(leave.reason, 'user is leaving the call');
      const closed = await socket.closed;
      assert.equal(closed.code, 1000);
      assert.equal(closed.reason, 'js-client: user is leaving the call');
      assert.equal(closed.byServer, false);
      assert.equal(states.at(-1), 'left');
    },
  );

  scenario(
    'passes the given reason to leaveCallRequest',
    [
      `${SVJS} Call.ts:903 (message ?? reason ?? the default)`,
      `${SVJS} StreamSfuClient.ts:760-772 (notifyLeave sends it whole)`,
      `${SVJS} StreamSfuClient.ts:402 (the close frame: 'js-client: ' + the reason)`,
    ],
    async (world) => {
      const { fake, call } = world;
      await joinAndPublish(world);
      const socket = fake.socket;
      const reason = 'done for today';
      await call.leave({ reason });
      assert.equal(
        (await socket.waitForRequest('leaveCallRequest')).reason,
        reason,
      );
      const closed = await socket.closed;
      assert.equal(closed.code, 1000);
      assert.equal(closed.reason, `js-client: ${reason}`);
    },
  );

  scenario(
    'closes the peer connections before telling the SFU, and lets the device go',
    [
      `${SVJS} Call.ts:915-930 (subscriber and publisher disposed, then leaveAndClose)`,
      'src/call/media-platform.ts (audioSession stopped once the call is left; microphone released)',
    ],
    async (world) => {
      const { fake, platform, call } = world;
      await joinAndPublish(world);
      const socket = fake.socket;
      const [publisher] = platform.publishers;
      const [microphone] = platform.microphones;
      let closedBeforeLeave: boolean | undefined;
      void socket.waitForRequest('leaveCallRequest').then(() => {
        closedBeforeLeave = platform.peerConnections.every((pc) => pc.closed);
      });
      await call.leave();
      await socket.closed;
      assert.equal(
        closedBeforeLeave,
        true,
        'every peer connection closed before leaveCallRequest',
      );
      assert.equal(publisher?.closed, true);
      assert.ok(
        microphone?.getTracks().every((track) => track.readyState === 'ended'),
      );
      const ops = platform.operations.map((o) => o.op);
      assert.ok(
        ops.lastIndexOf('audioSession.stop') >
          ops.lastIndexOf('audioSession.start'),
      );
    },
  );

  scenario(
    'stops pinging and reporting once left',
    [
      `${SVJS} StreamSfuClient.ts:405-418 (dispose clears the keep-alive and the connection check)`,
      `${SVJS} Call.ts:909-911 (the stats reporter is stopped)`,
      `${SVJS} stats/SfuStatsReporter.ts:273-284 (the last report is not awaited)`,
      `${SVJS} StreamSfuClient.ts:774-783 (the leave's leaveCallRequest is a fire-and-forget ws.send)`,
    ],
    async (world, t) => {
      const { fake, call } = world;
      const clock = useFakeClock(t);
      await joinAndPublish(world);
      const socket = fake.socket;
      await call.leave();
      // the leave's own messages are not awaited: let them land before counting
      await socket.closed;
      await clock.settle();
      const recorded = fake.recorded.length;
      await clock.advance(30_000);
      assert.equal(
        fake.recorded.length,
        recorded,
        'nothing more reaches the fake',
      );
    },
  );

  scenario(
    'a leave asked for while another is under way waits for it; one asked for once left rejects',
    [
      `${SVJS} Call.ts:828-850 (a leave once LEFT throws; leaves run one at a time, one that finds LEFT returns)`,
      'src/call/types.ts (VoiceCall.leave)',
      'decision 7 in tests/call/README.md',
    ],
    async (world) => {
      const { fake, call } = world;
      await joinAndPublish(world);
      const socket = fake.socket;
      const settled: string[] = [];
      const first = call.leave().then(() => settled.push('first'));
      const second = call.leave().then(() => {
        settled.push('second');
        assert.equal(
          world.now().callingState,
          'left',
          'the second waits for the call to be left',
        );
      });
      await Promise.all([first, second]);
      assert.deepEqual(settled, ['first', 'second']);
      // fire-and-forget (StreamSfuClient.ts:774-783): it lands once the socket closes
      await socket.closed;
      assert.equal(
        socket.requests('leaveCallRequest').length,
        1,
        'one leave reaches the SFU',
      );

      await assert.rejects(call.leave(), {
        message: 'Cannot leave call that has already been left.',
      });
      assert.equal(socket.requests('leaveCallRequest').length, 1);
    },
  );

  scenario(
    'cuts a long reason so the close frame fits in 123 bytes, and sends it whole in leaveCallRequest',
    [
      `${SVJS} StreamSfuClient.ts:466 (reason.substring(0, 115))`,
      `${SVJS} StreamSfuClient.ts:402 ('js-client: ' prefix)`,
      'RFC 6455 5.5 (a control frame payload is at most 125 bytes: a 2-byte code and 123 of reason)',
      'decision: cut to fit, not to 115 (README, decision 9)',
    ],
    async (world) => {
      const { fake, call } = world;
      await joinAndPublish(world);
      const socket = fake.socket;
      const reason = 'x'.repeat(200);
      await call.leave({ reason });
      assert.equal(
        (await socket.waitForRequest('leaveCallRequest')).reason,
        reason,
      );
      const closed = await socket.closed;
      assert.equal(closed.code, 1000);
      assert.equal(closed.reason, `js-client: ${reason.slice(0, 112)}`);
      assert.ok(Buffer.byteLength(closed.reason) <= 123);
    },
  );

  scenario(
    'leaving during the join waits up to 1 s for the join response before telling the SFU',
    [
      `${SVJS} StreamSfuClient.ts:244 (LEAVE_NOTIFY_GRACE_MS = 1000)`,
      `${SVJS} StreamSfuClient.ts:446-462 (notify only if the join completed in the grace period)`,
      `${SVJS} __tests__/StreamSfuClient.test.ts:224, 401 (bounded by the grace period; no notify without a join)`,
    ],
    async ({ fake, call, now }, t) => {
      useRunningClock(t);
      fake.joinBehaviour = () => ({ kind: 'ignore' });
      const joining = call.join({ create: true }).catch(() => undefined);
      const socket = await fake.waitForSocket(1);
      await socket.waitForRequest('joinRequest');
      const started = Date.now();
      await call.leave();
      await joining;
      const closed = await socket.closed;
      assert.ok(Date.now() - started >= 900, 'waited for the grace period');
      assert.equal(
        socket.requests('leaveCallRequest').length,
        0,
        'no join response: no leave',
      );
      assert.equal(closed.code, 1000);
      assert.equal(now().callingState, 'left');
    },
  );

  scenario(
    'leaving during the join tells the SFU when the join response lands in the grace period',
    [
      `${SVJS} StreamSfuClient.ts:446-458`,
      `${SVJS} __tests__/StreamSfuClient.test.ts:375`,
      `${SVJS} StreamSfuClient.ts:774-783 (the leave's leaveCallRequest is a fire-and-forget ws.send)`,
    ],
    async ({ fake, call }, t) => {
      useRunningClock(t);
      fake.joinBehaviour = () => ({ kind: 'accept', delayMs: 300 });
      const joining = call.join({ create: true }).catch(() => undefined);
      const socket = await fake.waitForSocket(1);
      await socket.waitForRequest('joinRequest');
      await call.leave();
      await joining;
      await socket.closed;
      assert.equal(socket.requests('leaveCallRequest').length, 1);
    },
  );
});
