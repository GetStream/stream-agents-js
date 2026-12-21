import { tokenFor } from './tokens.js';
import { CoordinatorSocketError } from '@stream-io/ws';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { followRewinds } from '../src/chat/branches/rewinds.js';
import { ChatConnection } from '../src/chat/connection/connection.js';
import { ChatRequestError } from '../src/chat/connection/errors.js';
import { type ChatChannel } from '../src/chat/connection/channel.js';
import { type ChatConnectionOptions } from '../src/chat/connection/types.js';
import { setNetworkSource, TestNetworkSource } from './device.js';
import { TestRouter, type Connection } from './router.js';
import { until } from './stream-chat.js';
import { useFakeClock } from './clock.js';

const CID = 'agent:kept';
const QUERY = '/api/v2/chat/channels/agent/kept/query';

const send: ChatConnectionOptions['request'] = (url, init) => fetch(url, init);

/** A top-level message of the channel, written `second` seconds into 2026, as the API sends it. */
function message(
  id: string,
  second: number,
  fields: Record<string, unknown> = {},
): Record<string, unknown> {
  const at = Date.UTC(2026, 0, 1, 0, 0, second) * 1e6;
  return {
    id,
    cid: CID,
    text: id,
    type: 'regular',
    user: { id: 'agent' },
    created_at: at,
    updated_at: at,
    custom: fields,
  };
}

function page(messages: Record<string, unknown>[]) {
  return {
    status: 201,
    body: { channel: { cid: CID }, members: [], messages },
  };
}

function ids(channel: ChatChannel): string[] {
  return channel.state.getLatestValue().messages.map(({ id }) => id);
}

describe('ChatConnection', () => {
  let router: TestRouter;
  let open: ChatConnection[];

  beforeEach(async () => {
    router = await TestRouter.start();
    open = [];
  });

  afterEach(async () => {
    setNetworkSource(undefined);
    for (const connection of open) {
      await connection.disconnectUser();
    }
    await router.stop();
  });

  /** A connection as john, with its socket accepted, handing out `tokens` in turn. */
  async function connected(
    tokens: string[] = [
      tokenFor('john', 'token-1'),
      tokenFor('john', 'token-2'),
    ],
  ) {
    const asked: string[] = [];
    const connection = new ChatConnection('key', {
      request: send,
      baseURL: router.url,
    });
    open.push(connection);
    const opening = connection.connectUser(
      { id: 'john', custom: { team: 'blue' } },
      async () => {
        const token = tokens[asked.length] ?? tokenFor('john', 'token-last');
        asked.push(token);
        return token;
      },
    );
    const socket = await router.socket();
    const auth = await socket.next();
    socket.send({
      type: 'connection.ok',
      connection_id: 'conn_1',
      me: { id: 'john' },
    });
    await opening;
    return { connection, socket, auth, asked };
  }

  it('opens the socket with the key and authenticates as the user with a token', async () => {
    const { connection, socket, auth } = await connected();

    assert.equal(socket.path, '/api/v2/connect');
    assert.equal(socket.query.get('api_key'), 'key');
    assert.equal(socket.query.get('stream-auth-type'), 'jwt');
    assert.match(
      socket.query.get('X-Stream-Client') ?? '',
      /^stream-agents-js-v/,
    );
    assert.deepEqual(auth, {
      token: tokenFor('john', 'token-1'),
      user_details: { id: 'john', custom: { team: 'blue' } },
      products: ['chat'],
    });
    assert.equal(connection.userId, 'john');
  });

  it('ignores a token returned after another user signed in', async () => {
    const connection = new ChatConnection('key', {
      request: send,
      baseURL: router.url,
    });
    open.push(connection);
    let release: ((token: string) => void) | undefined;
    const first = assert.rejects(
      connection.connectUser(
        { id: 'john' },
        () =>
          new Promise<string>((resolve) => {
            release = resolve;
          }),
      ),
      /closed|disconnect/i,
    );
    await until(() => !!release);
    const previous = connection.channel('agent', 'kept');
    const second = connection.connectUser({ id: 'jane' }, () =>
      tokenFor('jane'),
    );
    const socket = await router.socket();
    await socket.next();
    socket.send({
      type: 'connection.ok',
      connection_id: 'conn_2',
      me: { id: 'jane' },
    });
    await second;

    release!(tokenFor('john'));
    await first;
    assert.notEqual(connection.channel('agent', 'kept'), previous);
    router.serve('POST', QUERY, page([]));
    await connection.post(QUERY, {});
    const [request] = router.requestsTo('POST', QUERY);
    assert.equal(request?.query.get('user_id'), 'jane');
    assert.equal(request?.headers['authorization'], tokenFor('jane'));
  });

  it('rejects when Stream Chat refuses the socket, and dials nothing more', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    const connection = new ChatConnection('key', {
      request: send,
      baseURL: router.url,
    });
    const opening = connection.connectUser({ id: 'john' }, () =>
      tokenFor('john', 'token-1'),
    );
    const socket = await router.socket();
    await socket.next();
    socket.send({
      type: 'connection.error',
      error: { code: 17, message: 'not allowed', StatusCode: 403 },
    });

    await assert.rejects(opening, (error: Error) => {
      assert.ok(error instanceof CoordinatorSocketError);
      assert.equal(error.kind, 'refused');
      assert.equal(error.code, 17);
      assert.equal(error.statusCode, 403);
      assert.match(error.message, /not allowed/);
      return true;
    });
    const state = connection.state.getLatestValue();
    assert.equal(state.kind === 'closed' && state.reason, 'refused');
    assert.equal(await router.socketWithin(800), undefined);
  });

  it('asks for a new token when the first one has expired, and connects with it', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    const connection = new ChatConnection('key', {
      request: send,
      baseURL: router.url,
    });
    open.push(connection);
    const tokens = [tokenFor('john', 'stale'), tokenFor('john', 'fresh')];
    const opening = connection.connectUser(
      { id: 'john' },
      async () => tokens.shift() ?? 'none',
    );
    const first = await router.socket();
    await first.next();
    first.send({
      type: 'connection.error',
      error: { code: 40, message: 'token expired', StatusCode: 401 },
    });
    const second = await router.socket();
    const auth = await second.next();
    second.send({ type: 'connection.ok', connection_id: 'conn_2' });

    await opening;
    assert.equal(auth['token'], tokenFor('john', 'fresh'));
  });

  it("reads the channel's latest page, watching it on the socket", async () => {
    router.serve('POST', QUERY, page([message('m2', 2), message('m1', 1)]));
    const { connection } = await connected();
    const channel = connection.channel('agent', 'kept');

    await channel.watch(2);

    assert.equal(connection.channel('agent', 'kept'), channel);
    assert.deepEqual(ids(channel), ['m1', 'm2']);
    assert.equal(channel.state.getLatestValue().hasOlder, true);
    assert.equal(channel.initialized, true);
    const [request] = router.requestsTo('POST', QUERY);
    assert.equal(
      request?.headers['authorization'],
      tokenFor('john', 'token-1'),
    );
    assert.equal(request?.headers['stream-auth-type'], 'jwt');
    assert.equal(request?.query.get('api_key'), 'key');
    assert.equal(request?.query.get('user_id'), 'john');
    assert.equal(request?.query.get('connection_id'), 'conn_1');
    assert.deepEqual(request?.body, {
      state: true,
      watch: true,
      presence: false,
      messages: { limit: 2 },
    });
  });

  it('loads the page before the oldest message, and says when there is none before it', async () => {
    router.serve('POST', QUERY, (request) =>
      (request.body as { messages: { id_lt?: string } }).messages.id_lt
        ? page([message('m1', 1)])
        : page([message('m2', 2), message('m3', 3)]),
    );
    const { connection } = await connected();
    const channel = connection.channel('agent', 'kept');
    await channel.watch(2);

    await channel.loadOlder(2);

    assert.deepEqual(ids(channel), ['m1', 'm2', 'm3']);
    assert.equal(channel.state.getLatestValue().hasOlder, false);
    const older = router.requestsTo('POST', QUERY)[1];
    assert.deepEqual(older?.body, {
      state: true,
      watch: false,
      presence: false,
      messages: { limit: 2, id_lt: 'm2' },
    });
    assert.equal(older?.query.get('connection_id'), null);
  });

  it("follows the channel's messages as they arrive, change and go, leaving out threads and other channels", async () => {
    router.serve('POST', QUERY, page([message('m1', 1)]));
    const { connection, socket } = await connected();
    const channel = connection.channel('agent', 'kept');
    await channel.watch(30);
    const told: string[] = [];
    channel.on('message.updated', (event) => {
      told.push(`${event.message?.id}:${ids(channel).length}`);
    });

    socket.send({ type: 'message.new', cid: CID, message: message('m2', 2) });
    socket.send({
      type: 'message.new',
      cid: CID,
      message: { ...message('reply', 3), parent_id: 'm1' },
    });
    socket.send({
      type: 'message.new',
      cid: 'agent:other',
      message: message('elsewhere', 4),
    });
    socket.send({
      type: 'message.updated',
      cid: CID,
      message: { ...message('m2', 2), text: 'changed' },
    });
    socket.send({
      type: 'message.deleted',
      cid: CID,
      message: { ...message('m1', 1), type: 'deleted' },
    });
    socket.send({ type: 'message.new', cid: CID, message: message('m3', 5) });
    socket.send({
      type: 'message.deleted',
      cid: CID,
      hard_delete: true,
      message: message('m3', 5),
    });
    await until(() => !ids(channel).includes('m3') && told.length > 0);
    await new Promise((resolve) => setTimeout(resolve, 20));

    const { messages } = channel.state.getLatestValue();
    assert.deepEqual(ids(channel), ['m1', 'm2']);
    assert.equal(messages[0]?.['type'], 'deleted');
    assert.equal(messages[1]?.['text'], 'changed');
    assert.deepEqual(
      told,
      ['m2:2'],
      'told of an update before it was taken in',
    );
  });

  it("deletes a user's messages in their channel, or in every channel when the event names none", async () => {
    const by = (id: string, second: number, user: string) => ({
      ...message(id, second),
      user: { id: user },
    });
    router.serve(
      'POST',
      QUERY,
      page([by('a1', 1, 'agent'), by('j1', 2, 'john'), by('m1', 3, 'mary')]),
    );
    router.serve(
      'POST',
      '/api/v2/chat/channels/agent/aside/query',
      page([by('j2', 1, 'john'), by('m2', 2, 'mary')]),
    );
    const { connection, socket } = await connected();
    const kept = connection.channel('agent', 'kept');
    const aside = connection.channel('agent', 'aside');
    await kept.watch(30);
    await aside.watch(30);

    socket.send({
      type: 'user.messages.deleted',
      cid: CID,
      user: { id: 'mary' },
      created_at: '2026-01-01T00:01:00Z',
    });
    await until(
      () => kept.state.getLatestValue().messages[2]?.['type'] === 'deleted',
    );
    assert.equal(
      kept.state.getLatestValue().messages[2]?.['deleted_at'],
      '2026-01-01T00:01:00Z',
    );
    assert.equal(aside.state.getLatestValue().messages[1]?.['type'], 'regular');

    socket.send({
      type: 'user.messages.deleted',
      user: { id: 'john' },
      hard_delete: true,
    });
    await until(() => ids(aside).length === 1);
    assert.deepEqual(ids(kept), ['a1', 'm1']);
    assert.deepEqual(ids(aside), ['m2']);
  });

  it('puts back a restored message where it belongs in what is held, and none from before it', async () => {
    router.serve('POST', QUERY, page([message('m2', 2), message('m4', 4)]));
    const { connection, socket } = await connected();
    const channel = connection.channel('agent', 'kept');
    await channel.watch(2);

    socket.send({
      type: 'message.undeleted',
      cid: CID,
      message: message('m1', 1),
    });
    socket.send({
      type: 'message.undeleted',
      cid: CID,
      message: message('m3', 3),
    });
    await until(() => ids(channel).includes('m3'));
    await new Promise((resolve) => setTimeout(resolve, 20));

    assert.deepEqual(ids(channel), ['m2', 'm3', 'm4']);
  });

  it('publishes a page once, with what arrived while it was on its way already taken in', async () => {
    const live: { socket?: Connection } = {};
    router.serve('POST', QUERY, async () => {
      live.socket?.send({
        type: 'message.new',
        cid: CID,
        message: message('m2', 2),
      });
      await new Promise((resolve) => setTimeout(resolve, 50));
      return page([message('m1', 1)]);
    });
    const opened = await connected();
    live.socket = opened.socket;
    const channel = opened.connection.channel('agent', 'kept');
    const published: string[][] = [];
    channel.state.subscribe(({ initialized, messages }) => {
      if (initialized) {
        published.push(messages.map(({ id }) => id));
      }
    });

    await channel.watch(30);

    assert.deepEqual(published, [['m1', 'm2']]);
  });

  it('drops what a truncation cut off and shows its system message, or drops everything without a cutoff', async () => {
    router.serve(
      'POST',
      QUERY,
      page([message('m1', 1), message('m2', 2), message('m3', 3)]),
    );
    const { connection, socket } = await connected();
    const channel = connection.channel('agent', 'kept');
    await channel.watch(3);
    assert.equal(channel.state.getLatestValue().hasOlder, true);

    socket.send({
      type: 'channel.truncated',
      cid: CID,
      channel: { cid: CID, truncated_at: '2026-01-01T00:00:02.500Z' },
      message: { ...message('sys1', 4), type: 'system' },
    });
    await until(() => ids(channel).includes('sys1'));
    assert.deepEqual(ids(channel), ['m3', 'sys1']);
    assert.equal(channel.state.getLatestValue().hasOlder, false);

    socket.send({
      type: 'channel.truncated',
      cid: CID,
      message: { ...message('sys2', 5), type: 'system' },
    });
    await until(() => ids(channel).includes('sys2'));
    assert.deepEqual(ids(channel), ['sys2']);
  });

  it('takes in what arrived while a page was on its way, over what the page brought', async () => {
    const live: { socket?: Connection } = {};
    router.serve('POST', QUERY, async () => {
      live.socket?.send({
        type: 'message.updated',
        cid: CID,
        message: { ...message('m1', 1), text: 'newer' },
      });
      live.socket?.send({
        type: 'message.new',
        cid: CID,
        message: message('m2', 2),
      });
      await new Promise((resolve) => setTimeout(resolve, 50));
      return page([message('m1', 1)]);
    });
    const opened = await connected();
    live.socket = opened.socket;
    const channel = opened.connection.channel('agent', 'kept');

    await channel.watch(30);

    assert.deepEqual(ids(channel), ['m1', 'm2']);
    assert.equal(channel.state.getLatestValue().messages[0]?.['text'], 'newer');
  });

  it('asks for a new token when a request says it expired, and sends the request again', async () => {
    router.serve('POST', QUERY, (_request, calls) =>
      calls === 0
        ? { status: 401, body: { code: 40, message: 'token expired' } }
        : page([message('m1', 1)]),
    );
    const { connection, asked } = await connected();
    const channel = connection.channel('agent', 'kept');

    await channel.watch(30);

    assert.deepEqual(asked, [
      tokenFor('john', 'token-1'),
      tokenFor('john', 'token-2'),
    ]);
    assert.deepEqual(
      router
        .requestsTo('POST', QUERY)
        .map((request) => request.headers['authorization']),
      [tokenFor('john', 'token-1'), tokenFor('john', 'token-2')],
    );
    assert.deepEqual(ids(channel), ['m1']);
  });

  it('sends nothing with the token of a user who signed out while it was on its way', async () => {
    const OTHER = '/api/v2/chat/channels/agent/other/query';
    router.serve('POST', QUERY, {
      status: 401,
      body: { code: 40, message: 'token expired' },
    });
    router.serve('POST', OTHER, page([]));
    let asked = 0;
    let hand!: (token: string) => void;
    const connection = new ChatConnection('key', {
      request: send,
      baseURL: router.url,
    });
    open.push(connection);
    const opening = connection.connectUser({ id: 'john' }, () =>
      ++asked === 1
        ? tokenFor('john', 'token-1')
        : new Promise<string>((resolve) => (hand = resolve)),
    );
    const socket = await router.socket();
    await socket.next();
    socket.send({
      type: 'connection.ok',
      connection_id: 'conn_1',
      me: { id: 'john' },
    });
    await opening;

    const refused = assert.rejects(
      connection.channel('agent', 'kept').watch(30),
      /closed/,
    );
    await until(() => asked === 2);
    const waiting = assert.rejects(
      connection.channel('agent', 'other').watch(30),
      /closed/,
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    await connection.disconnectUser();
    hand(tokenFor('john', 'token-2'));

    await Promise.all([refused, waiting]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(router.requestsTo('POST', OTHER).length, 0);
    assert.equal(router.requestsTo('POST', QUERY).length, 1);
  });

  it('gives up on a request Stream Chat does not answer in time', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    router.serve('POST', QUERY, async () => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return page([message('m1', 1)]);
    });
    const connection = new ChatConnection('key', {
      request: send,
      baseURL: router.url,
      requestTimeoutMs: 200,
    });
    open.push(connection);
    const opening = connection.connectUser({ id: 'john' }, () =>
      tokenFor('john', 'token-1'),
    );
    const socket = await router.socket();
    await socket.next();
    socket.send({ type: 'connection.ok', connection_id: 'conn_1' });
    await opening;
    const channel = connection.channel('agent', 'kept');

    const started = Date.now();
    await assert.rejects(channel.watch(30), /did not answer within 200 ms/);
    assert.ok(Date.now() - started < 900, 'it waited for the answer');
    assert.equal(channel.initialized, false);
  });

  it('keeps what it holds when an answer comes back that is not a page of the channel', async () => {
    router.serve(
      'POST',
      QUERY,
      (_request, calls) =>
        [
          page([message('m1', 1)]),
          { status: 200, text: '<html>a proxy</html>' },
          { status: 200, body: { duration: '1ms' } },
        ][calls] ?? page([]),
    );
    const { connection } = await connected();
    const channel = connection.channel('agent', 'kept');
    await channel.watch(30);

    await assert.rejects(channel.watch(30), (error: Error) => {
      assert.ok(error instanceof ChatRequestError);
      assert.equal(error.status, 200);
      return true;
    });
    await assert.rejects(channel.watch(30), ChatRequestError);
    assert.deepEqual(ids(channel), ['m1']);
  });

  it('rejects a request Stream Chat refused, with its status and code', async () => {
    router.serve('POST', QUERY, {
      status: 403,
      body: { code: 17, message: 'not allowed' },
    });
    const { connection } = await connected();

    await assert.rejects(
      connection.channel('agent', 'kept').watch(30),
      (error: Error) => {
        assert.ok(error instanceof ChatRequestError);
        assert.equal(error.status, 403);
        assert.equal(error.code, 17);
        return true;
      },
    );
  });

  it('dials again when the socket drops, and reads again the channels on screen', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    router.serve('POST', QUERY, (_request, calls) =>
      page(
        calls === 0 ? [message('m1', 1)] : [message('m1', 1), message('m2', 2)],
      ),
    );
    router.serve(
      'POST',
      '/api/v2/chat/channels/agent/aside/query',
      page([message('a1', 1)]),
    );
    const { connection, socket } = await connected();
    const shown = connection.channel('agent', 'kept');
    const aside = connection.channel('agent', 'aside');
    await shown.watch(30);
    await aside.watch(30);
    const failures: Error[] = [];
    shown.activate((error) => failures.push(error));

    socket.socket.close();
    const again = await router.socket();
    const auth = await again.next();
    again.send({ type: 'connection.ok', connection_id: 'conn_2' });
    await until(
      () => ids(shown).length === 2,
      'the channel was never read again',
    );

    assert.equal(auth['token'], tokenFor('john', 'token-1'));
    assert.deepEqual(ids(shown), ['m1', 'm2']);
    const reads = router.requestsTo('POST', QUERY);
    assert.equal(reads.at(-1)?.query.get('connection_id'), 'conn_2');
    assert.equal(
      router.requestsTo('POST', '/api/v2/chat/channels/agent/aside/query')
        .length,
      1,
      'a channel not on screen is not read again',
    );
    assert.deepEqual(failures, []);
  });

  it('lets go of a channel that was deleted or that the user was removed from, reading it no more', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    const ASIDE = '/api/v2/chat/channels/agent/aside/query';
    router.serve('POST', QUERY, page([message('m1', 1)]));
    router.serve('POST', ASIDE, page([]));
    const { connection, socket } = await connected();
    const kept = connection.channel('agent', 'kept');
    const aside = connection.channel('agent', 'aside');
    await kept.watch(30);
    await aside.watch(30);
    kept.activate();
    aside.activate();
    const heard: string[] = [];
    kept.on('channel.deleted', (event) => heard.push(event.type));

    socket.send({ type: 'channel.deleted', cid: CID });
    socket.send({
      type: 'notification.removed_from_channel',
      cid: 'agent:aside',
    });
    socket.send({ type: 'message.new', cid: CID, message: message('m2', 2) });
    await until(() => heard.length === 1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    socket.socket.close();
    const again = await router.socket();
    await again.next();
    again.send({ type: 'connection.ok', connection_id: 'conn_2' });
    await new Promise((resolve) => setTimeout(resolve, 200));

    assert.deepEqual(ids(kept), ['m1']);
    assert.equal(router.requestsTo('POST', QUERY).length, 1);
    assert.equal(router.requestsTo('POST', ASIDE).length, 1);
    assert.notEqual(connection.channel('agent', 'kept'), kept);
  });

  it('dials with a new token after Stream Chat said the one it had expired', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    const { socket } = await connected();

    socket.send({ type: 'connection.error', error: { code: 40 } });
    socket.socket.close();
    const again = await router.socket();
    const auth = await again.next();

    assert.equal(auth['token'], tokenFor('john', 'token-2'));
  });

  /** A connection whose second token waits for `release`, after its socket says the first expired and drops. */
  async function refreshing() {
    let release: (token: string) => void = () => undefined;
    const connection = new ChatConnection('key', {
      request: send,
      baseURL: router.url,
    });
    open.push(connection);
    let asked = 0;
    const opening = connection.connectUser({ id: 'john' }, () =>
      asked++ === 0
        ? Promise.resolve(tokenFor('john', 'token-1'))
        : new Promise<string>((resolve) => (release = resolve)),
    );
    const socket = await router.socket();
    await socket.next();
    socket.send({ type: 'connection.ok', connection_id: 'conn_1' });
    await opening;
    socket.send({ type: 'connection.error', error: { code: 40 } });
    socket.socket.close();
    await until(() => asked === 2, 'no new token was asked for');
    return { connection, release: (token: string) => release(token) };
  }

  it('dials nothing once signed out while a new token was on its way', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    const { connection, release } = await refreshing();

    await connection.disconnectUser();
    release(tokenFor('john', 'token-2'));

    assert.equal(await router.socketWithin(800), undefined);
  });

  it('dials once when the app comes back while a new token is on its way', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    const network = new TestNetworkSource();
    setNetworkSource(network);
    const { release } = await refreshing();

    network.foreground();
    release(tokenFor('john', 'token-2'));

    const again = await router.socket();
    assert.equal((await again.next())['token'], tokenFor('john', 'token-2'));
    assert.equal(await router.socketWithin(800), undefined);
  });

  it('gives up on a socket Stream Chat never accepts, rejecting the first and dialling again after a drop', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    const quiet = new ChatConnection('key', {
      request: send,
      baseURL: router.url,
      connectTimeoutMs: 200,
    });
    const first = quiet.connectUser({ id: 'john' }, () =>
      tokenFor('john', 'token-1'),
    );
    await (await router.socket()).next();
    await assert.rejects(first, (error: Error) => {
      assert.ok(error instanceof CoordinatorSocketError);
      assert.equal(error.kind, 'handshake-timeout');
      return true;
    });

    const connection = new ChatConnection('key', {
      request: send,
      baseURL: router.url,
      connectTimeoutMs: 200,
    });
    open.push(connection);
    const opening = connection.connectUser({ id: 'john' }, () =>
      tokenFor('john', 'token-1'),
    );
    const socket = await router.socket();
    await socket.next();
    socket.send({ type: 'connection.ok', connection_id: 'conn_1' });
    await opening;
    socket.socket.close();
    const silent = await router.socket();
    await silent.next();

    const again = await router.socket();
    assert.equal((await again.next())['token'], tokenFor('john', 'token-1'));
  });

  it('stops dialling once Stream Chat refuses the user for good, failing what waited for a socket', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    const network = new TestNetworkSource();
    setNetworkSource(network);
    router.serve('POST', QUERY, page([]));
    const { connection, socket } = await connected();

    socket.socket.close();
    const again = await router.socket();
    const waiting = connection.channel('agent', 'kept').watch(30);
    await again.next();
    again.send({
      type: 'connection.error',
      error: { code: 17, message: 'not allowed', StatusCode: 403 },
    });

    await assert.rejects(waiting, /not allowed/);
    network.foreground();
    assert.equal(await router.socketWithin(1500), undefined);
    await assert.rejects(
      connection.channel('agent', 'other').watch(30),
      /not allowed/,
    );
  });

  it('tells a channel on screen when reading it again after a reconnect failed', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    router.serve('POST', QUERY, (_request, calls) =>
      calls === 0
        ? page([message('m1', 1)])
        : { status: 500, body: { code: -1, message: 'down' } },
    );
    const { connection, socket } = await connected();
    const channel = connection.channel('agent', 'kept');
    await channel.watch(30);
    const failures: Error[] = [];
    const stop = channel.activate((error) => failures.push(error));

    socket.socket.close();
    const again = await router.socket();
    await again.next();
    again.send({ type: 'connection.ok', connection_id: 'conn_2' });
    await until(() => failures.length > 0, 'the failure was never told');

    assert.equal(failures[0]?.message, 'down');
    stop();
  });

  it('says where its socket is, as the socket itself does', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    const { connection, socket } = await connected();
    const kinds: string[] = [];
    const stop = connection.state.subscribe(({ kind }) => kinds.push(kind));

    socket.socket.close();
    const again = await router.socket();
    await again.next();
    again.send({ type: 'connection.ok', connection_id: 'conn_2' });
    await until(
      () => connection.state.getLatestValue().kind === 'connected',
      'it never said it was back',
    );
    const state = connection.state.getLatestValue();
    assert.equal(state.kind === 'connected' && state.resumed, true);
    assert.equal(state.kind === 'connected' && state.connectionId, 'conn_2');

    await connection.disconnectUser();
    stop();
    assert.deepEqual(kinds, [
      'connected',
      'reconnecting',
      'connecting',
      'authenticating',
      'connected',
      'closed',
    ]);
  });

  it('keeps hearing a sign-in that follows a sign-out before the old socket has closed', async () => {
    const { connection } = await connected();
    const leaving = connection.disconnectUser();

    const opening = connection.connectUser({ id: 'john' }, async () =>
      tokenFor('john', 'token'),
    );
    const socket = await router.socket();
    await socket.next();
    socket.send({
      type: 'connection.ok',
      connection_id: 'conn_2',
      me: { id: 'john' },
    });
    await Promise.all([leaving, opening]);

    assert.equal(connection.state.getLatestValue().kind, 'connected');
    const heard: string[] = [];
    connection.on('message.new', (event) => heard.push(event.type));
    socket.send({ type: 'message.new', cid: CID, message: message('m1', 1) });
    await until(() => heard.length === 1);
  });

  it('stays signed out when the sign-out came while the sign-in let go of the last socket', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    const { connection } = await connected();

    const opening = connection.connectUser({ id: 'john' }, async () =>
      tokenFor('john', 'token'),
    );
    const leaving = connection.disconnectUser();

    await assert.rejects(opening, /closed/);
    await leaving;
    assert.equal(await router.socketWithin(800), undefined);
    assert.equal(connection.state.getLatestValue().kind, 'closed');
  });

  it('connects as whoever signed in last, whichever sign-in got to its socket first', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    const { connection } = await connected();

    const first = assert.rejects(
      connection.connectUser({ id: 'jane' }, async () => tokenFor('jane')),
      /closed/,
    );
    const second = connection.connectUser({ id: 'carl' }, async () =>
      tokenFor('carl'),
    );
    const socket = await router.socket();
    const auth = await socket.next();
    socket.send({
      type: 'connection.ok',
      connection_id: 'conn_2',
      me: { id: 'carl' },
    });

    await first;
    await second;
    assert.equal((auth['user_details'] as { id: string }).id, 'carl');
    assert.equal(connection.userId, 'carl');
    assert.equal(await router.socketWithin(800), undefined);
  });

  it('closes the socket for good on disconnect', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    const { connection, socket } = await connected();
    const closed = new Promise((resolve) =>
      socket.socket.once('close', resolve),
    );

    await connection.disconnectUser();

    await closed;
    assert.equal(await router.socketWithin(800), undefined);
    await assert.rejects(
      connection.channel('agent', 'kept').watch(30),
      /closed/,
    );
  });

  it('drops a page that lands after signing out, and reads nothing more once signed out', async () => {
    let answer: () => void = () => undefined;
    router.serve('POST', QUERY, async (_request, calls) => {
      if (calls === 0) {
        return page([message('m2', 2), message('m3', 3)]);
      }
      await new Promise<void>((resolve) => (answer = resolve));
      return page([message('m1', 1)]);
    });
    const { connection } = await connected();
    const channel = connection.channel('agent', 'kept');
    await channel.watch(2);

    const older = channel.loadOlder(2);
    await until(() => router.requestsTo('POST', QUERY).length === 2);
    await connection.disconnectUser();
    answer();

    await assert.rejects(older, /closed/);
    assert.deepEqual(ids(channel), ['m2', 'm3']);
    await assert.rejects(channel.loadOlder(2), /closed/);
    assert.equal(router.requestsTo('POST', QUERY).length, 2);
  });

  it('hands every event to its listeners before the channel takes it in', async () => {
    router.serve('POST', QUERY, page([]));
    const { connection, socket } = await connected();
    const channel = connection.channel('agent', 'kept');
    await channel.watch(30);
    const heard: string[] = [];
    connection.on('message.new', (event) => {
      heard.push(`client:${event.message?.id}:${ids(channel).length}`);
    });

    socket.send({ type: 'message.new', cid: CID, message: message('m1', 1) });
    await until(() => ids(channel).length === 1);

    assert.deepEqual(heard, ['client:m1:0']);
  });

  it('drops what a rewind hid and reads the channel again', async () => {
    router.serve('POST', QUERY, (_request, calls) =>
      page(
        calls === 0
          ? [
              message('q1', 1),
              message('r1', 2),
              message('q2', 3),
              message('r2', 4),
            ]
          : [message('q1', 1), message('r1', 2)],
      ),
    );
    const { connection, socket } = await connected();
    const channel = connection.channel('agent', 'kept');
    await channel.watch(30);
    const stop = followRewinds(connection, channel, CID);

    socket.send({
      type: 'channel.rewound',
      cid: CID,
      rewind: {
        message_id: 'r1',
        inclusive: false,
        created_at: Date.UTC(2026, 0, 1, 0, 0, 5) * 1e6,
      },
    });
    await until(() => router.requestsTo('POST', QUERY).length === 2);
    await until(() => ids(channel).length === 2);

    assert.deepEqual(ids(channel), ['q1', 'r1']);
    stop?.();
  });

  it('waits for the network to dial again, and dials as soon as it is back', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    const network = new TestNetworkSource();
    setNetworkSource(network);
    const { socket } = await connected();

    network.set(true);
    socket.socket.close();
    assert.equal(await router.socketWithin(800), undefined);
    network.set(false);

    assert.ok(await router.socketWithin(150), 'nothing was dialled');
  });

  it('dials a dropped socket at once when the app comes back to the foreground', async () => {
    const network = new TestNetworkSource();
    setNetworkSource(network);
    const { socket } = await connected();

    socket.socket.close();
    await new Promise((resolve) => setTimeout(resolve, 20));
    network.foreground();

    assert.ok(
      await router.socketWithin(150),
      'it waited for its retry rather than dialling',
    );
  });
});
