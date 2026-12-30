import assert from 'node:assert/strict';
import { describe, type TestContext } from 'node:test';

import { SfuRequest } from '../../src/generated/sfu/video/sfu/event/events.js';
import { WebsocketReconnectStrategy } from '../helpers/fake-sfu.js';
import { scenario, SVJS, useFakeClock } from './harness.js';

/*
 * The SFU socket's health: a healthCheckRequest every 5 s once joined, and the socket closed
 * as unhealthy when the SFU has sent nothing for too long.
 * Paths below are under stream-video-js@87866c1d9 packages/client/src/.
 *
 * stream-video-js closes after more than 12 s of silence (pingIntervalInMs * 2 + 2 s), checked
 * every 4 s, so the close lands between 12 and 16 s; the brief said 15 s. That is open
 * question 1 in tests/call/README.md; these scenarios follow stream-video-js.
 */

const PING_INTERVAL_MS = 5000; // StreamSfuClient.ts:183
const UNHEALTHY_AFTER_MS = 12000; // StreamSfuClient.ts:184
const CHECK_EVERY_MS = 4000; // StreamSfuClient.ts:185-187

/**
 * When the client sent each healthCheckRequest and closed a socket, by the clock the test moves.
 * The fake stamps what it records on arrival, over a real socket, which can be a step or more of
 * the fake clock later.
 */
function watchClient(t: TestContext) {
  const pings: number[] = [];
  const closes: { at: number; code: number | undefined }[] = [];
  const { send, close } = WebSocket.prototype;
  t.mock.method(
    WebSocket.prototype,
    'send',
    function (this: WebSocket, data: Uint8Array<ArrayBuffer>) {
      const { requestPayload } = SfuRequest.fromBinary(data);
      if (requestPayload.oneofKind === 'healthCheckRequest') {
        pings.push(Date.now());
      }
      send.call(this, data);
    },
  );
  t.mock.method(
    WebSocket.prototype,
    'close',
    function (this: WebSocket, code?: number, reason?: string) {
      closes.push({ at: Date.now(), code });
      close.call(this, code, reason);
    },
  );
  return { pings, closes };
}

describe('health check', () => {
  scenario(
    'sends healthCheckRequest every 5 s, starting 5 s after joinResponse',
    [
      `${SVJS} StreamSfuClient.ts:183 (pingIntervalInMs = 5000)`,
      `${SVJS} StreamSfuClient.ts:670-676 (keepAlive starts on joinResponse)`,
      `${SVJS} StreamSfuClient.ts:704-713, 785-793 (healthCheckRequest on an interval)`,
    ],
    async ({ fake, call }, t) => {
      const clock = useFakeClock(t);
      const client = watchClient(t);
      await call.join({ create: true });
      const socket = fake.socket;
      const joinedAt = socket.received[0]?.at ?? 0;
      assert.equal(client.pings.length, 0, 'none before the first interval');

      await clock.advance(PING_INTERVAL_MS * 3 + 50);
      assert.deepEqual(
        client.pings.map((at) => at - joinedAt),
        [PING_INTERVAL_MS, PING_INTERVAL_MS * 2, PING_INTERVAL_MS * 3],
      );
      await socket.waitForRequest('healthCheckRequest', 3);
    },
  );

  scenario(
    'keeps a socket whose SFU answers open',
    [
      `${SVJS} StreamSfuClient.ts:319-321, 795-809 (any message resets the watchdog)`,
    ],
    async ({ fake, call, now }, t) => {
      const clock = useFakeClock(t);
      await call.join({ create: true });
      await clock.advance(60_000, 250);
      assert.equal(fake.sockets.length, 1);
      assert.equal(fake.socket.isOpen, true);
      assert.equal(now().callingState, 'joined');
    },
  );

  scenario(
    'closes a silent socket with 4001 after more than 12 s, within the next 4 s check',
    [
      `${SVJS} StreamSfuClient.ts:183-187 (unhealthyTimeoutInMs 12000, checked every 4000 ms)`,
      `${SVJS} StreamSfuClient.ts:795-809 (close with ERROR_CONNECTION_UNHEALTHY)`,
      `${SVJS} StreamSfuClient.ts:227 (ERROR_CONNECTION_UNHEALTHY = 4001)`,
      `${SVJS} __tests__/StreamSfuClient.test.ts:153 (detected shortly after the threshold)`,
    ],
    async ({ fake, call }, t) => {
      const clock = useFakeClock(t);
      const client = watchClient(t);
      fake.answerHealthChecks = false;
      await call.join({ create: true });
      const socket = fake.socket;
      const lastMessageAt = socket.received[0]?.at ?? 0;

      await clock.advance(UNHEALTHY_AFTER_MS);
      assert.equal(client.closes.length, 0, 'not closed at 12 s');
      assert.equal(socket.isOpen, true, 'still open at 12 s');
      await clock.advance(CHECK_EVERY_MS + 100);
      const [close] = client.closes;
      assert.ok(close, 'closed by the next check');
      assert.equal(close.code, 4001);
      const after = close.at - lastMessageAt;
      assert.ok(
        after > UNHEALTHY_AFTER_MS &&
          after <= UNHEALTHY_AFTER_MS + CHECK_EVERY_MS,
        `closed after ${after} ms`,
      );
      const closed = await socket.closed;
      assert.equal(closed.code, 4001);
      assert.equal(closed.byServer, false);
    },
  );

  scenario(
    'rejoins after closing an unhealthy socket (FAST is handled as REJOIN)',
    [
      `${SVJS} StreamSfuClient.ts:389-408 (an unhealthy close notifies onSignalClose)`,
      `${SVJS} Call.ts:2379-2422 (handleSfuSignalClose picks FAST or REJOIN)`,
      'deviation D12: FAST is handled as REJOIN',
    ],
    async ({ fake, call }, t) => {
      const clock = useFakeClock(t);
      fake.answerHealthChecks = false;
      await call.join({ create: true });
      await clock.advance(UNHEALTHY_AFTER_MS + CHECK_EVERY_MS + 100);
      fake.answerHealthChecks = true;
      await clock.advance(6000);
      const second = await fake.waitForSocket(2);
      const request = await second.waitForRequest('joinRequest');
      assert.equal(request.fastReconnect, false);
      assert.equal(
        request.reconnectDetails?.strategy,
        WebsocketReconnectStrategy.REJOIN,
      );
      assert.equal(fake.joins.length, 2, 'a REJOIN asks the coordinator again');
    },
  );

  scenario(
    'stops the health checks once the call is left',
    [
      `${SVJS} StreamSfuClient.ts:410-417 (dispose clears the keep-alive interval)`,
      `${SVJS} Call.ts:930 (leave closes the SFU client)`,
    ],
    async ({ fake, call }, t) => {
      const clock = useFakeClock(t);
      const client = watchClient(t);
      await call.join({ create: true });
      await clock.advance(PING_INTERVAL_MS + 50);
      assert.equal(client.pings.length, 1);
      await fake.socket.waitForRequest('healthCheckRequest');
      await call.leave();
      await clock.advance(PING_INTERVAL_MS * 3);
      assert.equal(client.pings.length, 1);
    },
  );
});
