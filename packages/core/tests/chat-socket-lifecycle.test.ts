import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import { ChatConnection, type ChatTransport } from '../src/chat-connection.js';
import { setNetworkSource } from '../src/reconnect.js';
import { TestNetworkSource } from './device.js';

function pending<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

class Wire extends EventTarget {
  readyState: WebSocket['readyState'] = 0;
  binaryType = 'blob';
  frames: unknown[] = [];
  closed = false;

  send(data: string) {
    this.frames.push(JSON.parse(data));
  }
  close() {
    this.closed = true;
    this.readyState = 3;
  }
  frame(value: object) {
    this.dispatchEvent(
      new MessageEvent('message', { data: JSON.stringify(value) }),
    );
  }
  hello(connection_id: string) {
    this.readyState = 1;
    this.dispatchEvent(new Event('open'));
    this.frame({ type: 'connection.ok', connection_id });
  }
  drop() {
    this.dispatchEvent(new Event('error'));
    this.dispatchEvent(
      Object.assign(new Event('close'), { code: 1006, reason: '' }),
    );
  }
}

describe('chat socket lifecycle', () => {
  let client: ChatConnection;
  let wires: Wire[];
  let network: TestNetworkSource;
  let request: ChatTransport['request'];
  beforeEach(() => {
    mock.timers.enable({
      apis: ['Date', 'setTimeout', 'setInterval'],
      now: 1_000,
    });
    network = new TestNetworkSource();
    setNetworkSource(network);
    wires = [];
    request = async () => Response.json({ messages: [] });
    client = new ChatConnection('key', {
      openSocket: () => {
        const wire = new Wire();
        wires.push(wire);
        return wire;
      },
      request: (url, init) => request(url, init),
    });
  });
  afterEach(async () => {
    await client.disconnectUser();
    setNetworkSource(undefined);
    mock.timers.reset();
  });

  async function connected(
    tokens: string | (() => Promise<string>) = 'fixture',
  ) {
    const opened = client.connectUser({ id: 'john' }, tokens);
    await setImmediate();
    wires[0]!.hello('first');
    await opened;
    return wires[0]!;
  }

  it('bounds an open socket that never answers the auth frame', async () => {
    const opening = client.connectUser({ id: 'john' }, 'fixture');
    const failed = assert.rejects(opening, /timed out/);
    await setImmediate();
    wires[0]!.dispatchEvent(new Event('open'));
    const watch = assert.rejects(
      client.channel('agent', 'a').watch(),
      /timed out/,
    );
    await setImmediate();
    mock.timers.tick(10_000);
    await Promise.all([failed, watch]);
    assert.equal(wires[0]!.closed, true);
    network.foreground();
    await setImmediate();
    assert.equal(wires.length, 1);
  });

  it('sends two heartbeats with a stable client id and recovers after silence', async () => {
    const wire = await connected();
    for (let i = 0; i < 2; i++) {
      mock.timers.tick(25_000);
      wire.frame({ type: 'health.check' });
    }
    const ping = wire.frames[1] as { type: string; client_id: string }[];
    assert.equal(ping[0]?.type, 'health.check');
    assert.match(ping[0]!.client_id, /^john--/);
    assert.deepEqual(wire.frames[2], ping);
    // Deliver the next scheduled check on time, then the silence deadline.
    mock.timers.tick(10_000);
    mock.timers.tick(25_000);
    mock.timers.tick(1_000);
    assert.equal(wire.closed, true);
    network.foreground();
    await setImmediate();
    assert.equal(wires.length, 2);
  });

  it('allows a queued heartbeat to arrive on foreground after suspension', async () => {
    const wire = await connected();
    mock.timers.setTime(Date.now() + 50_000);
    network.foreground();
    wire.frame({ type: 'health.check' });
    mock.timers.tick(1_000);
    assert.equal(wire.closed, false);
    assert.equal(wires.length, 1);
  });

  it('ignores stale callbacks and recovers active watches using only the latest socket', async () => {
    const wire = await connected();
    const a = client.channel('agent', 'a');
    const b = client.channel('agent', 'b');
    const aside = client.channel('agent', 'aside');
    await Promise.all([a.watch(), b.watch(), aside.watch()]);
    a.activate();
    b.activate();
    const reads: string[] = [];
    const oldPage = pending<Response>();
    request = async (url) => {
      const { pathname, searchParams } = new URL(url);
      const id = searchParams.get('connection_id')!;
      reads.push(pathname.split('/').at(-2) + '/' + id);
      if (id === 'second') return oldPage.promise;
      return Response.json({ messages: [{ id }] });
    };
    wire.drop();
    network.foreground();
    network.foreground();
    await setImmediate();
    wires[1]!.hello('second');
    await setImmediate();
    wire.hello('old');
    wire.drop();
    assert.equal(wire.frames.length, 1);
    wires[1]!.drop();
    network.foreground();
    await setImmediate();
    wires[2]!.hello('third');
    await setImmediate();
    oldPage.resolve(Response.json({ messages: [{ id: 'obsolete' }] }));
    await setImmediate();
    assert.deepEqual(reads.sort(), [
      'a/second',
      'a/third',
      'b/second',
      'b/third',
    ]);
    assert.deepEqual(a.state.getLatestValue().messages, [{ id: 'third' }]);
    assert.equal(wires.length, 3);
  });

  it('rejects waiting watches and stops retrying after a permanent refusal', async () => {
    const wire = await connected();
    wire.drop();
    const watch = assert.rejects(
      client.channel('agent', 'a').watch(),
      /forbidden/,
    );
    network.foreground();
    await setImmediate();
    wires[1]!.frame({
      type: 'connection.error',
      error: { StatusCode: 403, code: 17, message: 'forbidden' },
    });
    await watch;
    network.foreground();
    mock.timers.tick(60_000);
    await setImmediate();
    assert.equal(wires.length, 2);
  });

  it('retries a temporary token-provider failure without dialing with the expired token', async () => {
    let calls = 0;
    const wire = await connected(async () => {
      calls++;
      if (calls === 2) throw new Error('token service unavailable');
      return calls === 1 ? 'old' : 'fresh';
    });
    wire.frame({ type: 'connection.error', error: { code: 40 } });
    network.foreground();
    await setImmediate();
    assert.equal(wires.length, 1);
    mock.timers.tick(1_000);
    await setImmediate();
    wires[1]!.hello('second');
    assert.equal((wires[1]!.frames[0] as { token: string }).token, 'fresh');
    assert.equal(calls, 3);
  });

  it('does not refresh twice when a delayed HTTP rejection names an old socket token', async () => {
    let calls = 0;
    const wire = await connected(async () => 'token-' + ++calls);
    const firstResponse = pending<Response>();
    const sent: string[] = [];
    request = async (_url, init) => {
      sent.push(new Headers(init.headers).get('Authorization')!);
      return sent.length === 1
        ? firstResponse.promise
        : Response.json({ messages: [] });
    };
    const watch = client.channel('agent', 'a').watch();
    await setImmediate();
    wire.frame({ type: 'connection.error', error: { code: 40 } });
    network.foreground();
    await setImmediate();
    wires[1]!.hello('second');
    firstResponse.resolve(Response.json({ code: 40 }, { status: 401 }));
    await watch;
    assert.deepEqual(sent, ['token-1', 'token-2']);
    assert.equal(calls, 2);
  });

  it('rejects a hello without an ID and never sends a watch with an empty ID', async () => {
    const opening = assert.rejects(
      client.connectUser({ id: 'john' }, 'fixture'),
      /connection id/,
    );
    const watch = assert.rejects(
      client.channel('agent', 'a').watch(),
      /connection id/,
    );
    request = async () => assert.fail('unexpected watch request');
    await setImmediate();
    wires[0]!.hello('');
    await Promise.all([opening, watch]);
  });

  it('cancels a refresh in flight, pending history, and retained channels on sign-out', async () => {
    const refresh = pending<string>();
    let calls = 0;
    const wire = await connected(async () =>
      ++calls === 1 ? 'old' : refresh.promise,
    );
    const held = client.channel('agent', 'a');
    request = async () => Response.json({ messages: [{ id: 'earlier' }] });
    await held.watch(1);
    wire.frame({ type: 'connection.error', error: { code: 40 } });
    wire.drop();
    network.foreground();
    await setImmediate();
    const history = assert.rejects(held.loadOlder(), /closed/);
    await client.disconnectUser();
    await history;
    refresh.resolve('fresh');
    await setImmediate();
    assert.equal(wires.length, 1);
    assert.equal(calls, 2);
    await assert.rejects(held.loadOlder(), /closed/);
  });
});
