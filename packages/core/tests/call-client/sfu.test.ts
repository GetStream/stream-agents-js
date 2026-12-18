import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { CoordinatorClient } from '../../src/call/coordinator.js';
import { Dispatcher } from '../../src/call/dispatcher.js';
import {
  ErrorFromResponse,
  SfuJoinError,
  SfuTimeoutError,
} from '../../src/call/errors.js';
import { StreamSfuClient, toCloseReason } from '../../src/call/sfu-client.js';
import { JoinRequest } from '../../src/generated/sfu/video/sfu/event/events.js';
import {
  ErrorCode,
  WebsocketReconnectStrategy,
} from '../../src/generated/sfu/video/sfu/models/models.js';
import {
  FakeWebSocket,
  installFakeFetch,
  installFakeWebSocket,
  waitFor,
} from './fakes.js';

describe('call client: coordinator', () => {
  let fetchMock: ReturnType<typeof installFakeFetch> | undefined;
  afterEach(() => fetchMock?.restore());

  it('posts the join with the user, the key and the token', async () => {
    fetchMock = installFakeFetch(() => ({ body: { ok: true } }));
    const client = new CoordinatorClient({
      baseURL: 'https://coordinator.test',
      apiKey: 'key',
      userId: 'user',
      token: async () => 'jwt',
    });
    await client.joinCall('default', 'a b', { location: 'FRA', create: true });

    const [call] = fetchMock.calls;
    assert.ok(call);
    assert.equal(
      call.url.origin + call.url.pathname,
      'https://coordinator.test/api/v2/video/call/default/a%20b/join',
    );
    assert.equal(call.url.searchParams.get('user_id'), 'user');
    assert.equal(call.url.searchParams.get('api_key'), 'key');
    const headers = call.init.headers as Record<string, string>;
    assert.equal(headers.Authorization, 'jwt');
    assert.equal(headers['stream-auth-type'], 'jwt');
    assert.match(
      headers['X-Stream-Client'] ?? '',
      /^stream-video-js-v.+\|client_bundle=react-native$/,
    );
    assert.deepEqual(call.body, { location: 'FRA', create: true });
  });

  it('reloads an expired token and retries', async () => {
    let tokens = 0;
    fetchMock = installFakeFetch(({ init }) => {
      const auth = (init.headers as Record<string, string>).Authorization;
      return auth === 'jwt-1'
        ? { status: 401, body: { code: 40, message: 'expired' } }
        : { body: { ok: true } };
    });
    const client = new CoordinatorClient({
      apiKey: 'key',
      userId: 'user',
      token: async () => `jwt-${++tokens}`,
    });
    await client.joinCall('default', 'id', { location: 'FRA' });
    assert.equal(tokens, 2);
    assert.equal(fetchMock.calls.length, 2);
  });

  it('rejects with the error the coordinator sent', async () => {
    fetchMock = installFakeFetch(() => ({
      status: 403,
      body: { code: 17, message: 'nope', unrecoverable: true },
    }));
    const client = new CoordinatorClient({
      apiKey: 'k',
      userId: 'u',
      token: async () => 't',
    });
    await assert.rejects(
      client.joinCall('default', 'id', { location: 'FRA' }),
      (err) => {
        assert.ok(err instanceof ErrorFromResponse);
        assert.equal(err.code, 17);
        assert.equal(err.status, 403);
        assert.equal(err.unrecoverable, true);
        assert.equal(err.message, 'Stream error code 17: nope');
        return true;
      },
    );
  });
});

describe('call client: SFU client', () => {
  let restore: () => void = () => undefined;
  beforeEach(() => {
    restore = installFakeWebSocket();
  });
  afterEach(() => restore());

  const credentials = {
    token: 'sfu-token',
    ice_servers: [],
    server: {
      edge_name: 'sfu-1',
      url: 'https://sfu.test/twirp',
      ws_endpoint: 'wss://sfu.test/ws',
    },
  };

  const joinRequest = (fields: Partial<JoinRequest> = {}) => {
    const {
      token: _token,
      sessionId: _sessionId,
      ...rest
    } = JoinRequest.create(fields);
    return rest;
  };

  const create = (
    overrides: Partial<ConstructorParameters<typeof StreamSfuClient>[0]> = {},
  ) => {
    const dispatcher = new Dispatcher();
    const closes: string[] = [];
    const client = new StreamSfuClient({
      dispatcher,
      credentials,
      cid: 'default:id',
      tag: '0',
      userId: 'user',
      apiKey: 'key',
      enableTracing: true,
      onSignalClose: (reason) => closes.push(reason),
      ...overrides,
    });
    const ws = FakeWebSocket.sockets.at(-1)!;
    return { client, ws, dispatcher, closes };
  };

  it('opens the socket with the session parameters', () => {
    const { client, ws } = create({ sessionId: 'session-1' });
    const url = new URL(ws.url);
    assert.equal(url.origin + url.pathname, 'wss://sfu.test/ws');
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      attempt: '0',
      user_id: 'user',
      api_key: 'key',
      user_session_id: 'session-1',
      cid: 'default:id',
    });
    assert.equal(client.sessionId, 'session-1');
    client.close();
  });

  it('sends the join request and resolves with the join response', async () => {
    const { client, ws } = create();
    const joining = client.join(
      joinRequest({ subscriberSdp: 'sub', publisherSdp: 'pub' }),
    );
    ws.open();
    await waitFor(() => ws.requests('joinRequest').length === 1);
    const [request] = ws.requests('joinRequest');
    assert.equal(request?.joinRequest.token, 'sfu-token');
    assert.equal(request?.joinRequest.sessionId, client.sessionId);
    assert.equal(request?.joinRequest.subscriberSdp, 'sub');

    ws.emit({
      oneofKind: 'joinResponse',
      joinResponse: {
        reconnected: false,
        fastReconnectDeadlineSeconds: 30,
        publishOptions: [],
      },
    });
    const response = await joining;
    assert.equal(response.fastReconnectDeadlineSeconds, 30);
    assert.ok(client.isHealthy);
    client.close();
  });

  it('rejects the join on a join error code', async () => {
    const { client, ws } = create();
    const joining = client.join(joinRequest());
    ws.open();
    await waitFor(() => ws.requests('joinRequest').length === 1);
    ws.emit({
      oneofKind: 'error',
      error: {
        error: { code: ErrorCode.SFU_FULL, message: 'full', shouldRetry: true },
        reconnectStrategy: WebsocketReconnectStrategy.MIGRATE,
      },
    });
    await assert.rejects(joining, SfuJoinError);
    client.close();
  });

  it('times out waiting for the join response', async () => {
    const { client, ws } = create({ joinResponseTimeout: 30 });
    const joining = client.join(joinRequest());
    ws.open();
    await assert.rejects(joining, SfuTimeoutError);
    client.close();
  });

  it('announces the leave before closing', async () => {
    const { client, ws } = create();
    const joining = client.join(joinRequest());
    ws.open();
    await waitFor(() => ws.requests('joinRequest').length === 1);
    ws.emit({
      oneofKind: 'joinResponse',
      joinResponse: {
        reconnected: false,
        fastReconnectDeadlineSeconds: 0,
        publishOptions: [],
      },
    });
    await joining;

    await client.leaveAndClose('bye');
    const [leave] = ws.requests('leaveCallRequest');
    assert.equal(leave?.leaveCallRequest.reason, 'bye');
    assert.deepEqual(ws.closedWith, {
      code: StreamSfuClient.NORMAL_CLOSURE,
      reason: 'js-client: bye',
    });
  });

  it('cuts a long leave reason so the close frame fits in 123 bytes, and announces it whole', async () => {
    const { client, ws } = create();
    const joining = client.join(joinRequest());
    ws.open();
    await waitFor(() => ws.requests('joinRequest').length === 1);
    ws.emit({
      oneofKind: 'joinResponse',
      joinResponse: {
        reconnected: false,
        fastReconnectDeadlineSeconds: 0,
        publishOptions: [],
      },
    });
    await joining;

    const reason = 'x'.repeat(200);
    await client.leaveAndClose(reason);
    assert.equal(
      ws.requests('leaveCallRequest')[0]?.leaveCallRequest.reason,
      reason,
    );
    assert.deepEqual(ws.closedWith, {
      code: StreamSfuClient.NORMAL_CLOSURE,
      reason: `js-client: ${'x'.repeat(112)}`,
    });
  });

  it('reports an unclean close to the call', () => {
    const { ws, closes } = create();
    ws.open();
    ws.close(1006, 'gone');
    assert.deepEqual(closes, ['1006 gone']);
  });
});

describe('call client: close reason', () => {
  const bytes = (value: string) => new TextEncoder().encode(value).length;

  it('keeps a reason that fits', () => {
    assert.equal(toCloseReason('js-client: bye'), 'js-client: bye');
  });

  it('cuts to 123 bytes, never inside a character', () => {
    const ascii = toCloseReason('a'.repeat(300));
    assert.equal(ascii, 'a'.repeat(123));
    const wide = toCloseReason('é'.repeat(100)); // 2 bytes each
    assert.equal(bytes(wide), 122);
    assert.equal(wide, 'é'.repeat(61));
    const emoji = toCloseReason('😀'.repeat(40)); // 4 bytes, one code point each
    assert.equal(bytes(emoji), 120);
  });
});
