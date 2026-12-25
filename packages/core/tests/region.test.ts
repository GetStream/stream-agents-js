import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, it } from 'node:test';

import {
  type BackendOptions,
  ConfigurationError,
  DEFAULT_URL,
  RouterError,
  StreamAgents,
} from '../src/index.js';
import { type Received, TestRouter } from './router.js';
import { regionUrl } from '../src/backend/region.js';

const DEFAULT_HOST = 'accelerate.gcp.stream-io-api.com';
const REGIONAL_HOST = 'accelerate-us-east4.gcp.stream-io-api.com';
const VARIABLES = [
  'STREAM_ACCELERATION_URL',
  'STREAM_ACCELERATION_REGION',
  'STREAM_ACCELERATION_CUSTOMER_ID',
  'STREAM_ACCELERATION_AUTHENTICATE',
  'STREAM_API_KEY',
  'STREAM_API_SECRET',
];

describe('Regional clients', () => {
  let router: TestRouter;
  let saved: Record<string, string | undefined>;
  /** The URLs the SDK asked for, before they were sent to the test router instead. */
  let requested: URL[];

  beforeEach(async () => {
    saved = Object.fromEntries(
      VARIABLES.map((name) => [name, process.env[name]]),
    );
    for (const name of VARIABLES) {
      delete process.env[name];
    }
    process.env['STREAM_API_KEY'] = 'test-key';
    process.env['STREAM_API_SECRET'] = 'test-secret';

    router = await TestRouter.start();
    router.serve('GET', '/v1/agents/configs', (request) =>
      authenticated(request)
        ? {
            body: [
              { id: 'cfg_1', name: 'john', created_at: '2026-01-01T00:00:00Z' },
            ],
          }
        : {
            status: 401,
            body: { error: 'expected an authenticated regional request' },
          },
    );
    requested = [];
  });

  afterEach(async () => {
    await router.stop();
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
  });

  /** Keeps the regional URL the SDK built, but connects only to the test router. */
  function client(options: BackendOptions = {}): StreamAgents {
    const redirect: typeof fetch = (input, init) => {
      const original = new URL(
        input instanceof Request ? input.url : input.toString(),
      );
      requested.push(original);
      const local = new URL(original.pathname + original.search, router.url);
      return fetch(local, init);
    };
    return new StreamAgents({ ...options, fetch: redirect });
  }

  async function listConfigs(
    api: StreamAgents,
    host: string = REGIONAL_HOST,
  ): Promise<void> {
    const configs = await api.get('/v1/agents/configs');

    assert.equal(configs[0]?.name, 'john');
    assert.equal(requested.at(-1)?.host, host);
    assert.equal(requested.at(-1)?.protocol, 'https:');
  }

  it('lists configs from the nearest host with the default client', async () => {
    await listConfigs(client(), DEFAULT_HOST);
  });

  it('lists configs from the regional host with an explicit region', async () => {
    await listConfigs(client({ region: 'us-east4' }));
  });

  it('lists configs from the regional host with a region from the environment', async () => {
    process.env['STREAM_ACCELERATION_REGION'] = 'us-east4';

    await listConfigs(client());
  });

  it('refuses a conflicting url and region', () => {
    assert.throws(
      () => new StreamAgents({ region: 'europe-west4', url: DEFAULT_URL }),
      ConfigurationError,
    );
  });

  it('refuses an invalid region with a url', () => {
    assert.throws(
      () =>
        new StreamAgents({
          region: 'us-east4.evil.com/x',
          url: DEFAULT_URL,
        }),
      ConfigurationError,
    );
  });

  it('lets a regional client act for a user', async () => {
    const api = client({ region: 'us-east4' });

    await api.setUser('jean', 'user-token');

    assert.equal(api.backend.url, regionUrl('us-east4'));
    assert.equal(api.backend.userId, 'jean');
    await listConfigs(api);
    assert.equal(router.last.headers['authorization'], 'Bearer user-token');
  });
});

describe('A refusal for the wrong region', () => {
  const EUROPE = 'https://accelerate-europe-west4.gcp.stream-io-api.com';

  /** A client of an app of its own whose requests are answered by host, with no network. */
  function hostedApp(
    answer: (host: string) => Response,
    options: BackendOptions = {},
  ): { api: StreamAgents; sent: URL[] } {
    const sent: URL[] = [];
    const api = new StreamAgents({
      apiKey: `key-${randomUUID()}`,
      token: 'user-token',
      ...options,
      fetch: async (input) => {
        const url = new URL(
          input instanceof Request ? input.url : input.toString(),
        );
        sent.push(url);
        return answer(url.host);
      },
    });
    return { api, sent };
  }

  /** The router's refusal of an app kept in another region, as `shardhandover.go` writes it. */
  function refusal(named: string, status = 403, code = 'wrong_region') {
    return Response.json(
      { error: { message: 'refused', type: 'permission', code, doc_url: '' } },
      { status, headers: { 'Stream-Region-URL': named } },
    );
  }

  const configs = () => Response.json([]);

  async function refused(
    api: StreamAgents,
    status = 403,
    code = 'wrong_region',
  ) {
    await assert.rejects(
      api.get('/v1/agents/configs'),
      (error: unknown) =>
        error instanceof RouterError &&
        error.status === status &&
        error.code === code,
    );
  }

  it('sends the request once to the region named and keeps it for the app', async () => {
    const { api, sent } = hostedApp((host) =>
      host === DEFAULT_HOST ? refusal(`https://${REGIONAL_HOST}`) : configs(),
    );

    await api.get('/v1/agents/configs');
    assert.deepEqual(
      sent.map((url) => url.host),
      [DEFAULT_HOST, REGIONAL_HOST],
    );
    assert.equal(sent[1]?.search, sent[0]?.search);

    await api.get('/v1/agents/configs');
    assert.equal(sent.at(-1)?.host, REGIONAL_HOST);
    assert.equal(
      new URL(await api.backend.socketURL('/v1/agents/sessions/s1/events'))
        .host,
      REGIONAL_HOST,
    );
    const sameApp = new StreamAgents({
      apiKey: api.backend.apiKey,
      token: 'user-token',
    });
    assert.equal(sameApp.backend.routerUrl, regionUrl('us-east4'));
  });

  it('hands the refusal back to a client set to a region', async () => {
    const { api, sent } = hostedApp(() => refusal(`https://${REGIONAL_HOST}`), {
      region: 'europe-west4',
    });

    await refused(api);
    assert.equal(sent.length, 1);
  });

  it('follows only a region of the hosted router', async () => {
    for (const named of [
      `https://${REGIONAL_HOST}:8443`,
      `https://${REGIONAL_HOST}/v1`,
      `https://user@${REGIONAL_HOST}`,
      `http://${REGIONAL_HOST}`,
      `https://${REGIONAL_HOST}.example.com`,
      'https://accelerate-us-east4.example.com',
      DEFAULT_URL,
      '',
    ]) {
      const { api, sent } = hostedApp(() => refusal(named));

      await refused(api);
      assert.deepEqual(
        sent.map((url) => url.host),
        [DEFAULT_HOST],
        named,
      );
    }
  });

  it('follows no other refusal', async () => {
    for (const [status, code] of [
      [401, 'unauthenticated'],
      [403, 'forbidden'],
    ] as const) {
      const { api, sent } = hostedApp(() =>
        refusal(`https://${REGIONAL_HOST}`, status, code),
      );

      await refused(api, status, code);
      assert.ok(sent.every((url) => url.host === DEFAULT_HOST));
    }
  });

  it('hands a second refusal back and keeps nothing', async () => {
    const { api, sent } = hostedApp((host) =>
      refusal(host === DEFAULT_HOST ? `https://${REGIONAL_HOST}` : EUROPE),
    );

    await refused(api);
    assert.deepEqual(
      sent.map((url) => url.host),
      [DEFAULT_HOST, REGIONAL_HOST],
    );
    assert.equal(api.backend.routerUrl, DEFAULT_URL);
  });

  it('hands back a refusal from the kept region', async () => {
    let regionRefuses = false;
    const { api, sent } = hostedApp((host) => {
      if (host === DEFAULT_HOST) {
        return refusal(`https://${REGIONAL_HOST}`);
      }
      return regionRefuses ? refusal(EUROPE) : configs();
    });
    await api.get('/v1/agents/configs');
    regionRefuses = true;

    await refused(api);
    assert.equal(sent.at(-1)?.host, REGIONAL_HOST);
    assert.equal(api.backend.routerUrl, regionUrl('us-east4'));
  });
});

function authenticated(request: Received): boolean {
  return (
    request.query.get('api_key') === 'test-key' &&
    Boolean(request.headers['authorization'])
  );
}
