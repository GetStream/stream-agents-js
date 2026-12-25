import assert from 'node:assert/strict';
import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, it } from 'node:test';

import {
  ApiKeyCredentials,
  BearerToken,
  ClientCredentials,
  ConfigurationError,
  type Connection,
  RouterError,
  type Schemas,
  StreamAgents,
} from '../src/index.js';
import { claimsOf, type Received, TestRouter } from './router.js';

/** The JWT `user_id` claim a request was sent with, or the empty string. */
function userOf(request: Received): string {
  const token = (request.headers['authorization'] ?? '').replace(
    /^Bearer /,
    '',
  );
  if (token.split('.').length !== 3) {
    return '';
  }
  const userId = claimsOf(token)['user_id'];
  return typeof userId === 'string' ? userId : '';
}

/** A connection as the router describes one, with only the fields a test cares about set. */
function connection(
  over: Partial<Connection> & Pick<Connection, 'id' | 'owner'>,
): Connection {
  return {
    auth_scheme: 'oauth2_client_credentials',
    connector_id: 'salesforce',
    created_at: '2026-12-15T00:00:00Z',
    updated_at: '2026-12-15T00:00:00Z',
    definition_revision: 1,
    definition_status: 'current',
    granted_scopes: [],
    inputs: {},
    metadata: {},
    revision: 3,
    status: 'pending',
    used_by: [],
    ...over,
  };
}

describe('Connection credentials', () => {
  let router: TestRouter;
  let api: StreamAgents;

  beforeEach(async () => {
    router = await TestRouter.start();
    api = new StreamAgents({
      url: router.url,
      apiKey: 'vak_live_x',
      apiSecret: 'shh',
    });
  });

  afterEach(async () => {
    await router.stop();
  });

  it('creates a connection with the auth scheme and inputs it was given, and leaves empty ones out', async () => {
    router.serve('POST', '/v1/agents/connections', (request) => ({
      status: 201,
      body: connection({
        id: 'c1',
        owner: (request.body as Schemas['ConnectionRequest']).owner,
      }),
    }));

    await api.connections.create('salesforce', {
      authScheme: 'oauth2_client_credentials',
      inputs: { environment: 'sandbox' },
    });
    await api.connections.create('linear', { authScheme: '', inputs: {} });

    assert.deepEqual(
      router
        .requestsTo('POST', '/v1/agents/connections')
        .map((one) => one.body),
      [
        {
          connector_id: 'salesforce',
          auth_scheme: 'oauth2_client_credentials',
          inputs: { environment: 'sandbox' },
          owner: { type: 'app' },
        },
        { connector_id: 'linear', owner: { type: 'app' } },
      ],
    );
  });

  it("stores each scheme's values at the revision read, acting for the connection's owner", async () => {
    router.serve('PUT', '/v1/agents/connections/c1/credentials', {
      body: connection({
        id: 'c1',
        owner: { type: 'user', user_id: 'anya' },
        status: 'connected',
        revision: 4,
      }),
    });
    const annas = connection({
      id: 'c1',
      owner: { type: 'user', user_id: 'anya' },
    });
    const apps = connection({ id: 'c1', owner: { type: 'app' } });

    const stored = await api.connections.setCredentials(
      annas,
      new ClientCredentials('client-1', 'secret-1'),
    );
    await api.connections.setCredentials(apps, new BearerToken('token-1'));
    await api.connections.setCredentials(
      apps,
      new ApiKeyCredentials('key-1', 'X-API-Key'),
    );
    await api.connections.setCredentials(apps, null);

    const sent = router.requestsTo(
      'PUT',
      '/v1/agents/connections/c1/credentials',
    );
    assert.deepEqual(
      sent.map((one) => one.body),
      [
        {
          expected_revision: 3,
          values: { client_id: 'client-1', client_secret: 'secret-1' },
        },
        { expected_revision: 3, values: { token: 'token-1' } },
        {
          expected_revision: 3,
          values: { api_key: 'key-1', header: 'X-API-Key' },
        },
        { expected_revision: 3 },
      ],
    );
    assert.deepEqual(
      sent.map((one) => userOf(one)),
      ['anya', '', '', ''],
    );
    assert.equal(stored.status, 'connected');
    assert.equal(stored.revision, 4);
  });

  it('passes on a 409 for a connection that changed since it was read', async () => {
    router.serve('PUT', '/v1/agents/connections/c1/credentials', {
      status: 409,
      body: {
        error: {
          message: 'the connection changed: read it again',
          type: 'conflict',
          code: 'conflict',
          doc_url: '',
        },
      },
    });

    await assert.rejects(
      api.connections.setCredentials(
        connection({ id: 'c1', owner: { type: 'app' } }),
        new BearerToken('token-1'),
      ),
      (error: unknown) => error instanceof RouterError && error.status === 409,
    );
  });

  it('refuses a connection with no id, or credentials it did not make, before asking the router', async () => {
    await assert.rejects(
      api.connections.setCredentials(
        connection({ id: '', owner: { type: 'app' } }),
        null,
      ),
      ConfigurationError,
    );
    await assert.rejects(
      api.connections.setCredentials(
        connection({ id: 'c1', owner: { type: 'app' } }),
        { scheme: 'bearer' } as unknown as BearerToken,
      ),
      ConfigurationError,
    );
    assert.equal(router.received.length, 0);
  });

  it('never shows a secret when printed, logged or serialized', () => {
    for (const credentials of [
      new ClientCredentials('client-1', 'secret-1'),
      new BearerToken('token-1'),
      new ApiKeyCredentials('key-1', 'X-API-Key'),
    ]) {
      for (const shown of [
        String(credentials),
        `${credentials}`,
        JSON.stringify(credentials),
        JSON.stringify({ credentials }),
        inspect(credentials, { showHidden: true, depth: 5 }),
        inspect({ credentials }, { showHidden: true, depth: 5 }),
        Object.values(credentials).join(' '),
      ]) {
        for (const secret of ['secret-1', 'token-1', 'key-1']) {
          assert.ok(!shown.includes(secret), `${shown} shows ${secret}`);
        }
      }
    }
    assert.deepEqual(
      JSON.parse(JSON.stringify(new ClientCredentials('client-1', 'secret-1'))),
      { scheme: 'oauth2_client_credentials', clientId: 'client-1' },
    );
  });
});

describe('Conversations', () => {
  let router: TestRouter;
  let api: StreamAgents;

  beforeEach(async () => {
    router = await TestRouter.start();
    api = new StreamAgents({
      url: router.url,
      apiKey: 'vak_live_x',
      apiSecret: 'shh',
    });
  });

  afterEach(async () => {
    await router.stop();
  });

  it("answers a held call in the conversation's channel, with the summary only when given", async () => {
    // The channel's colon is percent-encoded in the path, which the router decodes.
    const path =
      '/v1/agents/conversations/messaging%3Asupport-42/tool_approvals';
    router.serve('POST', path, { status: 204 });

    await api.conversations.answerToolApproval('messaging:support-42', {
      toolCallId: 'call-1',
      requestId: 'request-1',
      allowed: false,
      summary: 'Not now',
    });
    await api.conversations.answerToolApproval('messaging:support-42', {
      toolCallId: 'call-2',
      requestId: 'request-1',
      allowed: true,
    });

    assert.deepEqual(
      router.requestsTo('POST', path).map((one) => one.body),
      [
        {
          tool_call_id: 'call-1',
          request_id: 'request-1',
          allowed: false,
          summary: 'Not now',
        },
        { tool_call_id: 'call-2', request_id: 'request-1', allowed: true },
      ],
    );
  });

  it('refuses an answer naming no channel, call or request before asking the router', async () => {
    for (const [cid, answer] of [
      ['', { toolCallId: 'call-1', requestId: 'request-1', allowed: true }],
      [
        'messaging:a',
        { toolCallId: '', requestId: 'request-1', allowed: true },
      ],
      ['messaging:a', { toolCallId: 'call-1', requestId: '', allowed: true }],
    ] as const) {
      await assert.rejects(
        api.conversations.answerToolApproval(cid, answer),
        ConfigurationError,
      );
    }
    assert.equal(router.received.length, 0);
  });
});
