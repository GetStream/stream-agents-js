import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import {
  Agent,
  ConfigurationError,
  RouterError,
  StreamAgents,
  type Voicemail,
} from '../src/index.js';
import { captureLogs, messages, quiet } from './logs.js';
import { TestRouter } from './router.js';

const placed = {
  status: 'queued',
  vendor: 'telnyx',
  vendor_call_id: 'vc_1',
  session_id: 'sess_1',
};

const session = {
  id: 'sess_1',
  call_id: 'sess_1',
  call_type: 'agent',
  user_id: 'john',
  agent_id: 'john',
  state: 'live',
  created_at: '2026-01-01T00:00:00Z',
};

const number = {
  e164: '+15125550100',
  vendor: 'telnyx',
  status: 'active',
};

describe('client.phone', () => {
  let router: TestRouter;
  let api: StreamAgents;

  beforeEach(async () => {
    router = await TestRouter.start();
    api = new StreamAgents({ url: router.url, customerId: 'local' });
  });

  afterEach(async () => {
    quiet();
    await router.stop();
  });

  function bodyOf(method: string, path: string): unknown {
    return router.requestsTo(method, path).at(-1)?.body;
  }

  it('places a call with every option it was given, and nothing else', async () => {
    router.serve('POST', '/v1/phone/calls', { status: 202, body: placed });

    const call = await api.phone.calls.create({
      from: '+15125550100',
      to: '+15125550123',
      sessionId: 'sess_1',
      ringTimeout: 30,
      initialDigits: 'ww1#',
      custom: { order: '42' },
      detectVoicemail: true,
      tags: { team: 'sales' },
    });

    assert.deepEqual(bodyOf('POST', '/v1/phone/calls'), {
      from: '+15125550100',
      to: '+15125550123',
      session_id: 'sess_1',
      ring_timeout_seconds: 30,
      initial_digits: 'ww1#',
      custom: { order: '42' },
      detect_voicemail: true,
      tags: { team: 'sales' },
    });
    assert.equal(call.vendorCallId, 'vc_1');
    assert.equal(call.vendor, 'telnyx');
    assert.equal(call.sessionId, 'sess_1');
    assert.equal(call.status, 'queued');
    assert.equal(call.from, '+15125550100');
    assert.equal(call.to, '+15125550123');
  });

  it('places a call with only the two numbers when no option is set', async () => {
    router.serve('POST', '/v1/phone/calls', { status: 202, body: placed });

    await api.phone.calls.create({ from: '+15125550100', to: '+15125550123' });

    assert.deepEqual(bodyOf('POST', '/v1/phone/calls'), {
      from: '+15125550100',
      to: '+15125550123',
    });
  });

  it('refuses a call with no number to ring, before any request', async () => {
    await assert.rejects(
      () => api.phone.calls.create({ from: '+15125550100', to: '' }),
      ConfigurationError,
    );
    assert.equal(router.received.length, 0);
  });

  it('gives the refusal of the router as a RouterError', async () => {
    router.serve('POST', '/v1/phone/calls', {
      status: 400,
      body: {
        error: {
          message: 'the number is not yours',
          type: 'bad_request',
          code: 'unsupported',
        },
      },
    });

    await assert.rejects(
      () =>
        api.phone.calls.create({
          from: '+15125550100',
          to: '+15125550123',
        }),
      (error: unknown) => error instanceof RouterError && error.status === 400,
    );
  });

  it('presses keys on the call by its vendor, and does not log the keys', async () => {
    router.serve('POST', '/v1/phone/calls', { status: 202, body: placed });
    router.serve('POST', '/v1/phone/calls/vc_1/digits', { status: 204 });
    const call = await api.phone.calls.create({
      from: '+15125550100',
      to: '+15125550123',
    });
    const logged = captureLogs();

    await call.pressDigits('1234#');

    assert.deepEqual(bodyOf('POST', '/v1/phone/calls/vc_1/digits'), {
      digits: '1234#',
      vendor: 'telnyx',
    });
    assert.ok(
      messages(logged).every((line) => !line.includes('1234')),
      'a key press can be a PIN',
    );
  });

  it('presses keys on the second call of a transfer with an empty vendor, which the router takes from the call', async () => {
    router.serve('POST', '/v1/phone/calls/transfer', {
      status: 202,
      body: { status: 'queued', vendor_call_id: 'vc_2' },
    });
    router.serve('POST', '/v1/phone/calls', { status: 202, body: placed });
    router.serve('POST', '/v1/phone/calls/vc_2/digits', { status: 204 });
    const call = await api.phone.calls.create({
      from: '+15125550100',
      to: '+15125550123',
    });
    const second = await call.transfer({
      from: '+15125550100',
      to: '+15125550199',
    });

    await second.pressDigits('1');

    assert.deepEqual(bodyOf('POST', '/v1/phone/calls/vc_2/digits'), {
      digits: '1',
      vendor: '',
    });
  });

  it('transfers into the session of the call, and the second call keeps that session', async () => {
    router.serve('POST', '/v1/phone/calls', { status: 202, body: placed });
    router.serve('POST', '/v1/phone/calls/transfer', {
      status: 202,
      body: { status: 'queued', vendor_call_id: 'vc_2' },
    });
    const call = await api.phone.calls.create({
      from: '+15125550100',
      to: '+15125550123',
    });

    const second = await call.transfer({
      from: '+15125550100',
      to: '+15125550199',
    });

    assert.deepEqual(bodyOf('POST', '/v1/phone/calls/transfer'), {
      from: '+15125550100',
      to: '+15125550199',
      session_id: 'sess_1',
    });
    assert.equal(second.vendorCallId, 'vc_2');
    assert.equal(second.sessionId, 'sess_1');
    assert.equal(second.to, '+15125550199');
  });

  it('gives the second call of a transfer the number it rang from', async () => {
    router.serve('POST', '/v1/phone/calls', { status: 202, body: placed });
    router.serve('POST', '/v1/phone/calls/transfer', {
      status: 202,
      body: { status: 'queued', vendor_call_id: 'vc_2' },
    });
    const call = await api.phone.calls.create({
      from: '+15125550100',
      to: '+15125550123',
    });
    const second = await call.transfer({
      from: '+15125550111',
      to: '+15125550199',
    });
    assert.equal(second.from, '+15125550111');
  });

  it('rejects the promise for buy and setAgent', async () => {
    await assert.rejects(
      api.phone.buy({ vendor: '', e164: '+15125550100' }),
      ConfigurationError,
    );
    await assert.rejects(
      api.phone.setAgent('+15125550100', ''),
      ConfigurationError,
    );
  });

  it('lists, searches, buys, attaches, detaches and releases numbers', async () => {
    router
      .serve('GET', '/v1/phone/numbers', { body: [number] })
      .serve('GET', '/v1/phone/numbers/available', {
        body: { numbers: [], skipped: [] },
      })
      .serve('POST', '/v1/phone/numbers', { status: 201, body: number })
      .serve('POST', '/v1/phone/numbers/%2B15125550100/attach', {
        body: { number: '+15125550100', trunk_id: 't_1', sip_uri: 'sip:x' },
      })
      .serve('DELETE', '/v1/phone/numbers/%2B15125550100/attach', {
        status: 204,
      })
      .serve('DELETE', '/v1/phone/numbers/%2B15125550100', { status: 204 });

    assert.deepEqual(await api.phone.numbers(), [number]);
    await api.phone.search({
      country: 'US',
      areaCode: '512',
      features: ['voice'],
      limit: 5,
    });
    const searched = router.requestsTo('GET', '/v1/phone/numbers/available')[0]
      ?.query;
    assert.equal(searched?.get('country'), 'US');
    assert.equal(searched?.get('area_code'), '512');
    assert.equal(searched?.get('limit'), '5');
    assert.equal(searched?.has('vendor'), false);

    await api.phone.buy({ vendor: 'telnyx', e164: '+15125550100' });
    assert.deepEqual(bodyOf('POST', '/v1/phone/numbers'), {
      vendor: 'telnyx',
      e164: '+15125550100',
    });

    await api.phone.attach('+15125550100', { allowedIps: ['10.0.0.0/8'] });
    assert.deepEqual(
      bodyOf('POST', '/v1/phone/numbers/%2B15125550100/attach'),
      { allowed_ips: ['10.0.0.0/8'] },
    );
    await api.phone.detach('+15125550100');
    await api.phone.release('+15125550100');
    assert.equal(
      router.requestsTo('DELETE', '/v1/phone/numbers/%2B15125550100').length,
      1,
    );
  });

  it('sets and removes the agent of a number', async () => {
    router
      .serve('PUT', '/v1/phone/numbers/%2B15125550100/agent', { body: number })
      .serve('DELETE', '/v1/phone/numbers/%2B15125550100/agent', {
        status: 204,
      });

    await api.phone.setAgent('+15125550100', 'support');
    assert.deepEqual(bodyOf('PUT', '/v1/phone/numbers/%2B15125550100/agent'), {
      agent: 'support',
    });
    await api.phone.removeAgent('+15125550100');
    assert.equal(
      router.requestsTo('DELETE', '/v1/phone/numbers/%2B15125550100/agent')
        .length,
      1,
    );
  });

  it('detaches a number', async () => {
    router.serve('DELETE', '/v1/phone/numbers/%2B15125550100/attach', {
      status: 204,
    });
    await api.phone.detach('+15125550100');
    assert.equal(
      router.requestsTo('DELETE', '/v1/phone/numbers/%2B15125550100/attach')
        .length,
      1,
    );
  });

  it('searches with every filter under its API name, and repeats features', async () => {
    router.serve('GET', '/v1/phone/numbers/available', {
      body: { numbers: [], skipped: [] },
    });
    await api.phone.search({
      country: 'US',
      vendor: 'telnyx',
      areaCode: '512',
      contains: '55',
      prefix: '512',
      locality: 'Austin',
      administrativeArea: 'TX',
      numberType: 'local',
      features: ['sms', 'mms'],
      limit: 5,
    });
    const query = router.requestsTo('GET', '/v1/phone/numbers/available')[0]!
      .query;
    assert.deepEqual(
      Object.fromEntries(
        [...new Set(query.keys())].map((k) => [k, query.getAll(k)]),
      ),
      {
        country: ['US'],
        vendor: ['telnyx'],
        area_code: ['512'],
        contains: ['55'],
        prefix: ['512'],
        locality: ['Austin'],
        administrative_area: ['TX'],
        number_type: ['local'],
        features: ['sms', 'mms'],
        limit: ['5'],
      },
    );
  });

  it('lists the released numbers too when asked', async () => {
    router.serve('GET', '/v1/phone/numbers', { body: [] });
    await api.phone.numbers({ includeReleased: true });
    assert.equal(
      router
        .requestsTo('GET', '/v1/phone/numbers')[0]
        ?.query.get('include_released'),
      'true',
    );
  });

  it('buys a number with its country and tags', async () => {
    router.serve('POST', '/v1/phone/numbers', { status: 201, body: number });
    await api.phone.buy({
      vendor: 'telnyx',
      e164: '+15125550100',
      country: 'CA',
      tags: { team: 'sales' },
    });
    assert.deepEqual(bodyOf('POST', '/v1/phone/numbers'), {
      vendor: 'telnyx',
      e164: '+15125550100',
      country: 'CA',
      tags: { team: 'sales' },
    });
  });

  it('transfers with tags', async () => {
    router.serve('POST', '/v1/phone/calls', { status: 202, body: placed });
    router.serve('POST', '/v1/phone/calls/transfer', {
      status: 202,
      body: { status: 'queued', vendor_call_id: 'vc_2' },
    });
    const call = await api.phone.calls.create({
      from: '+15125550100',
      to: '+15125550123',
    });
    await call.transfer({
      from: '+15125550100',
      to: '+15125550199',
      tags: { team: 'sales' },
    });
    assert.deepEqual(bodyOf('POST', '/v1/phone/calls/transfer'), {
      from: '+15125550100',
      to: '+15125550199',
      session_id: 'sess_1',
      tags: { team: 'sales' },
    });
  });

  it('rounds a ring time to whole seconds', async () => {
    router.serve('POST', '/v1/phone/calls', { status: 202, body: placed });
    await api.phone.calls.create({
      from: '+15125550100',
      to: '+15125550123',
      ringTimeout: 45.6,
    });
    assert.equal(
      (bodyOf('POST', '/v1/phone/calls') as { ring_timeout_seconds: number })
        .ring_timeout_seconds,
      46,
    );
  });

  it('refuses each incomplete request before sending it', async () => {
    router.serve('POST', '/v1/phone/calls', { status: 202, body: placed });
    const call = await api.phone.calls.create({
      from: '+15125550100',
      to: '+15125550123',
    });
    router.serve('POST', '/v1/phone/calls', {
      status: 202,
      body: { status: 'queued', vendor: 'telnyx', vendor_call_id: 'vc_3' },
    });
    const sessionless = await api.phone.calls.create({
      from: '+15125550100',
      to: '+15125550123',
    });
    const before = router.received.length;
    for (const refused of [
      () => call.transfer({ from: '+15125550100', to: '' }),
      () => call.transfer({ from: '', to: '+15125550199' }),
      () => sessionless.transfer({ from: '+15125550100', to: '+15125550199' }),
      () => call.pressDigits(''),
      () => api.phone.calls.create({ from: '', to: '+15125550123' }),
      () => api.phone.search({ country: '' }),
      () => api.phone.buy({ vendor: '', e164: '+15125550100' }),
      () => api.phone.buy({ vendor: 'telnyx', e164: '' }),
      () => api.phone.setAgent('+15125550100', ''),
    ]) {
      await assert.rejects(async () => refused(), ConfigurationError);
    }
    assert.equal(router.received.length, before);
  });

  it('rejects the promise, not the call, for a refused argument', async () => {
    const refusing = api.phone.search({ country: '' });
    assert.ok(refusing instanceof Promise);
    await assert.rejects(refusing, ConfigurationError);
  });
});

describe('Agent.startCall with call options', () => {
  let router: TestRouter;
  let api: StreamAgents;

  beforeEach(async () => {
    router = await TestRouter.start();
    api = new StreamAgents({ url: router.url, customerId: 'local' });
    router.serve('POST', '/v1/agents/sessions', { status: 201, body: session });
    router.serve('POST', '/v1/phone/calls', { status: 202, body: placed });
  });

  afterEach(async () => {
    await router.stop();
  });

  it('detects voicemail on the call and gives the session the action and the vendor', async () => {
    const agent = new Agent({ name: 'John', client: api });
    const voicemail: Voicemail = {
      action: 'leave_message',
      message: 'Please call us back.',
    };

    const opening = agent.startCall('+15125550100', '+15125550123', {
      voicemail,
      ringTimeout: 45,
      initialDigits: 'ww1#',
      custom: { order: '42' },
    });
    const connection = await router.socket();
    const held = await opening;

    assert.deepEqual(router.requestsTo('POST', '/v1/phone/calls')[0]?.body, {
      from: '+15125550100',
      to: '+15125550123',
      ring_timeout_seconds: 45,
      initial_digits: 'ww1#',
      custom: { order: '42' },
      detect_voicemail: true,
    });
    const created = router.requestsTo('POST', '/v1/agents/sessions')[0]
      ?.body as Record<string, unknown>;
    assert.deepEqual(created.phone, {
      number: '+15125550100',
      vendor_call_id: 'vc_1',
      vendor: 'telnyx',
      voicemail,
    });
    for (const key of ['voicemail', 'ringTimeout', 'initialDigits', 'custom']) {
      assert.equal(key in created, false, `${key} is not a session field`);
    }

    connection.socket.close();
    await held.session.wait();
  });

  it('returns the call, so the server can press keys on it and transfer it', async () => {
    router.serve('POST', '/v1/phone/calls/vc_1/digits', { status: 204 });
    router.serve('POST', '/v1/phone/calls/transfer', {
      status: 202,
      body: { status: 'queued', vendor_call_id: 'vc_2' },
    });
    const agent = new Agent({ name: 'John', client: api });

    const opening = agent.startCall('+15125550100', '+15125550123');
    const connection = await router.socket();
    const call = await opening;

    assert.equal(call.vendorCallId, 'vc_1');
    assert.equal(call.vendor, 'telnyx');
    assert.equal(call.sessionId, 'sess_1');
    assert.equal(call.session.id, 'sess_1');
    await call.pressDigits('1#');
    assert.deepEqual(
      router.requestsTo('POST', '/v1/phone/calls/vc_1/digits')[0]?.body,
      { digits: '1#', vendor: 'telnyx' },
    );
    const second = await call.transfer({
      from: '+15125550100',
      to: '+15125550199',
    });
    assert.equal(second.sessionId, 'sess_1');

    connection.socket.close();
    await call.session.wait();
  });

  it('counts a voicemail message in characters, as the router does', async () => {
    const agent = new Agent({ name: 'John', client: api });

    const opening = agent.startCall('+15125550100', '+15125550123', {
      voicemail: { action: 'leave_message', message: '📞'.repeat(1000) },
    });
    const connection = await router.socket();
    const call = await opening;

    assert.equal(router.requestsTo('POST', '/v1/phone/calls').length, 1);
    connection.socket.close();
    await call.session.wait();
  });

  for (const [name, voicemail] of [
    ['an empty message', { action: 'leave_message', message: ' ' }],
    [
      'a message over 1000 characters',
      { action: 'leave_message', message: 'a'.repeat(1001) },
    ],
    ['an unknown action', { action: 'call_back' }],
  ] as const) {
    it(`refuses a voicemail action with ${name} before the phone rings`, async () => {
      const agent = new Agent({ name: 'John', client: api });

      await assert.rejects(
        () =>
          agent.startCall('+15125550100', '+15125550123', {
            voicemail: voicemail as Voicemail,
          }),
        ConfigurationError,
      );
      assert.equal(router.received.length, 0);
    });
  }

  it("puts the agent's costTracking labels on the second call of a transfer", async () => {
    router.serve('POST', '/v1/phone/calls/transfer', {
      status: 202,
      body: { status: 'queued', vendor_call_id: 'vc_2' },
    });
    const agent = new Agent({
      name: 'John',
      client: api,
      costTracking: { team: 'sales' },
    });
    const opening = agent.startCall('+15125550100', '+15125550123');
    const connection = await router.socket();
    const call = await opening;

    await call.transfer({ from: '+15125550100', to: '+15125550199' });
    await call.transfer({
      from: '+15125550100',
      to: '+15125550199',
      tags: { team: 'support' },
    });

    const sent = router.requestsTo('POST', '/v1/phone/calls/transfer');
    assert.deepEqual((sent[0]?.body as { tags: unknown }).tags, {
      team: 'sales',
    });
    assert.deepEqual((sent[1]?.body as { tags: unknown }).tags, {
      team: 'support',
    });
    connection.socket.close();
    await call.session.wait();
  });

  it('refuses leave_message for a speech-to-speech agent before the phone rings', async () => {
    const agent = new Agent({
      name: 'John',
      client: api,
      pipeline: { sts: 'openai/gpt-realtime' },
    });

    await assert.rejects(
      () =>
        agent.startCall('+15125550100', '+15125550123', {
          voicemail: { action: 'leave_message', message: 'Hi' },
        }),
      ConfigurationError,
    );
    assert.equal(router.received.length, 0);
  });

  it('lets the router decide how long a call with a voicemail action rings', async () => {
    const agent = new Agent({ name: 'John', client: api });
    const opening = agent.startCall('+15125550100', '+15125550123', {
      voicemail: { action: 'hang_up' },
      ringTimeout: 90,
    });
    const connection = await router.socket();
    const call = await opening;
    assert.equal(
      (
        router.requestsTo('POST', '/v1/phone/calls')[0]?.body as {
          ring_timeout_seconds: number;
        }
      ).ring_timeout_seconds,
      90,
    );
    connection.socket.close();
    await call.session.wait();
  });

  it('refuses leave_message with no message from a JavaScript caller', async () => {
    const agent = new Agent({ name: 'John', client: api });
    await assert.rejects(
      () =>
        agent.startCall('+15125550100', '+15125550123', {
          voicemail: { action: 'leave_message' } as unknown as Voicemail,
        }),
      ConfigurationError,
    );
    assert.equal(router.received.length, 0);
  });

  it('lets a speech-to-speech agent hang up on a machine', async () => {
    const agent = new Agent({
      name: 'John',
      client: api,
      pipeline: { sts: 'openai/gpt-realtime' },
    });
    const opening = agent.startCall('+15125550100', '+15125550123', {
      voicemail: { action: 'hang_up' },
    });
    const connection = await router.socket();
    const call = await opening;
    assert.equal(router.requestsTo('POST', '/v1/phone/calls').length, 1);
    connection.socket.close();
    await call.session.wait();
  });

  it('lets a cascade agent leave a message', async () => {
    const agent = new Agent({
      name: 'John',
      client: api,
      pipeline: { llm: 'openai/gpt-5', tts: 'x/y' },
    });
    const opening = agent.startCall('+15125550100', '+15125550123', {
      voicemail: { action: 'leave_message', message: 'Hi' },
    });
    const connection = await router.socket();
    const call = await opening;
    assert.equal(router.requestsTo('POST', '/v1/phone/calls').length, 1);
    connection.socket.close();
    await call.session.wait();
  });

  it('returns the call with the status and numbers of the placed call', async () => {
    router.serve('POST', '/v1/phone/calls', {
      status: 202,
      body: { ...placed, status: 'initiated' },
    });
    const agent = new Agent({ name: 'John', client: api });
    const opening = agent.startCall('+15125550100', '+15125550123');
    const connection = await router.socket();
    const call = await opening;
    assert.equal(call.status, 'initiated');
    assert.equal(call.from, '+15125550100');
    assert.equal(call.to, '+15125550123');
    connection.socket.close();
    await call.session.wait();
  });

  it('sends no tags on a transfer when the agent has empty costTracking', async () => {
    router.serve('POST', '/v1/phone/calls/transfer', {
      status: 202,
      body: { status: 'queued', vendor_call_id: 'vc_2' },
    });
    const agent = new Agent({ name: 'John', client: api, costTracking: {} });
    const opening = agent.startCall('+15125550100', '+15125550123');
    const connection = await router.socket();
    const call = await opening;

    await call.transfer({ from: '+15125550100', to: '+15125550199' });

    assert.deepEqual(
      router.requestsTo('POST', '/v1/phone/calls/transfer')[0]?.body,
      { from: '+15125550100', to: '+15125550199', session_id: 'sess_1' },
    );
    connection.socket.close();
    await call.session.wait();
  });

  it('places no call when the agent config cannot be found', async () => {
    router.serve('GET', '/v1/agents/configs', {
      status: 403,
      body: {
        error: { message: 'no', type: 'permission', code: 'forbidden' },
      },
    });
    const agent = new Agent({
      name: 'John',
      client: api,
      pipeline: { config: 'support' },
    });

    await assert.rejects(() => agent.startCall('+15125550100', '+15125550123'));
    assert.equal(router.requestsTo('POST', '/v1/phone/calls').length, 0);
  });

  it('refuses a voicemail message that the router reads as only spaces', async () => {
    const agent = new Agent({ name: 'John', client: api });
    await assert.rejects(
      () =>
        agent.startCall('+15125550100', '+15125550123', {
          voicemail: { action: 'leave_message', message: '\u0085' },
        }),
      ConfigurationError,
    );
    assert.equal(router.received.length, 0);
  });

  it('places a call with a voicemail message that the router does not read as spaces', async () => {
    const agent = new Agent({ name: 'John', client: api });
    const opening = agent.startCall('+15125550100', '+15125550123', {
      voicemail: { action: 'leave_message', message: '﻿' },
    });
    const connection = await router.socket();
    const call = await opening;
    assert.equal(router.requestsTo('POST', '/v1/phone/calls').length, 1);
    connection.socket.close();
    await call.session.wait();
  });

  it('opens no session for a placed call that names none', async () => {
    router.serve('POST', '/v1/phone/calls', {
      status: 202,
      body: { status: 'queued', vendor: 'telnyx', vendor_call_id: 'vc_1' },
    });
    const agent = new Agent({ name: 'John', client: api });
    await assert.rejects(
      () => agent.startCall('+15125550100', '+15125550123'),
      RouterError,
    );
    assert.equal(router.requestsTo('POST', '/v1/agents/sessions').length, 0);
  });
});
