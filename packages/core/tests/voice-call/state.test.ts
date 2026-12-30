import assert from 'node:assert/strict';
import {
  afterEach,
  beforeEach,
  describe,
  it,
  type TestContext,
} from 'node:test';

import { AgentSessionState } from '../../src/chat.js';
import { StreamAgents, Tools } from '../../src/index.js';
import { VoiceState, type VoiceStateValue } from '../../src/voice.js';
import { type Connection, TestRouter } from '../router.js';
import { channelPage, chatClient, QUERY_PATH, until } from '../stream-chat.js';
import {
  fakeCalls,
  fakePlatform,
  type FakeVoiceCall,
  participant,
} from './fake-call.js';
import { useFakeClock } from '../clock.js';

const SESSIONS = '/v1/agents/sessions';
const VOICE = '/v1/agents/sessions/sess_1/voice';

/** The support agent's session in writing, held in the channel `agent:support-1`. */
const WRITTEN = {
  id: 'sess_1',
  conversation_id: 'agent:support-1',
  user_id: 'agent_user',
  agent_id: 'support',
  state: 'live',
  created_at: '2026-01-01T00:00:00Z',
};

/** The same session with the agent on its call. */
const ON_CALL = { ...WRITTEN, call_id: 'sess_1', call_type: 'agent' };

/** The agent on the call, speaking or not, as loudly as the SFU says. */
const agent = (isSpeaking = false, audioLevel = 0) =>
  participant({ userId: 'agent_user', isSpeaking, audioLevel });

function refunds(): Tools {
  return new Tools().register({
    name: 'refund',
    description: 'Refund an order',
    parameters: { type: 'object', properties: {} },
    approval: { title: 'Refund it?' },
    run: () => 'refunded',
  });
}

describe('VoiceState on the audio-only call', () => {
  let router: TestRouter;
  let api: StreamAgents;
  let log: string[];
  let calls: FakeVoiceCall[];
  let restore: () => void;
  let microphone: number | undefined;
  let holdOutput: Promise<void> | undefined;
  let closing: (() => Promise<void>)[];

  beforeEach(async () => {
    router = await TestRouter.start();
    api = new StreamAgents({
      url: router.url,
      customerId: 'local',
      maxRetries: 0,
    });
    router.serve('POST', SESSIONS, { status: 201, body: WRITTEN });
    router.serve('POST', VOICE, { body: ON_CALL });
    router.serve('DELETE', VOICE, { body: WRITTEN });
    router.serve('POST', QUERY_PATH, channelPage([]));
    log = [];
    microphone = undefined;
    holdOutput = undefined;
    ({ calls, restore } = fakeCalls(log, {
      script: () => ({ output: holdOutput }),
      platform: fakePlatform(() => microphone ?? 0),
    }));
    api.use({ chat: (await chatClient(router.url)) as never });
    closing = [];
  });

  afterEach(async () => {
    for (const close of closing.splice(0)) {
      await close();
    }
    restore();
    await router.stop();
  });

  /** A conversation with the support agent, open, and its voice. */
  async function opened(tools?: Tools) {
    const state = AgentSessionState.create(
      api.agent('support'),
      tools ? { tools } : {},
    );
    closing.push(() => state.close());
    const connection = await router.socket();
    await until(
      () => state.state.getLatestValue().connection.kind === 'ready',
      'the session never opened',
    );
    const voice = VoiceState.forSession(state);
    const value = (): VoiceStateValue => voice.state.getLatestValue();
    return { state, connection, voice, value };
  }

  /** Starts the call, and has the agent show up on it. */
  async function onCall(
    voice: VoiceState,
    value: () => VoiceStateValue,
    connection: Connection,
  ) {
    voice.start();
    await until(
      () => value().isCallJoined,
      'this device never joined the call',
    );
    calls[0]!.others(agent());
    // The router says the agent joined, as it does once it is on the call.
    connection.send({ type: 'joined', on_call: true });
  }

  it("puts the agent on the session's call and joins it, then takes it back to writing on hang-up", async () => {
    const { voice, value, state } = await opened();
    assert.equal(value().phase.kind, 'idle');

    voice.start();
    assert.equal(value().phase.kind, 'connecting');
    assert.equal(value().isActive, true);
    await until(
      () => value().isCallJoined,
      'this device never joined the call',
    );
    assert.equal(
      router.requestsTo('POST', VOICE).length,
      1,
      'the agent was put on the call',
    );
    assert.equal(value().phase.kind, 'ready');
    assert.equal(value().call, calls[0]);
    await until(() => log.includes('mic.on'), 'the microphone never turned on');
    assert.deepEqual(log, ['join {"create":true,"muted":true}', 'mic.on']);

    voice.hangUp();
    assert.deepEqual(
      [value().phase.kind, value().isCallJoined, value().call],
      ['idle', false, undefined],
    );
    await until(
      () => router.requestsTo('DELETE', VOICE).length === 1,
      'the agent was never taken off the call',
    );
    assert.ok(log.includes('leave'));
    // The session says so once the router's answer is read, which can come after the request.
    await until(
      () =>
        state.state.getLatestValue().session?.state.getLatestValue()
          .isOnCall === false,
      'the session never said the agent left the call',
    );
  });

  it('is the same voice for one state each time', async () => {
    const { state, voice } = await opened();
    assert.equal(VoiceState.forSession(state), voice);
  });

  it('leaves the call and takes the agent off it when the state closes', async () => {
    const { state, voice, value } = await opened();
    voice.start();
    await until(
      () => value().isCallJoined,
      'this device never joined the call',
    );

    await state.close();

    assert.ok(log.includes('leave'), 'the call was left');
    assert.equal(
      router.requestsTo('DELETE', VOICE).length,
      1,
      'the agent was taken off the call before the session closed',
    );
  });

  it('keeps each call of the conversation once it is over, with how it ended', async () => {
    const { state, voice, value, connection } = await opened();
    const kept = () => state.voiceCalls.getLatestValue().calls;
    assert.equal(value().joinedAt, undefined);

    voice.start();
    voice.hangUp();
    assert.deepEqual(
      kept().map(({ durationMs, outcome }) => [outcome, durationMs]),
      [['cancelled', undefined]],
    );

    await onCall(voice, value, connection);
    const { joinedAt } = value();
    assert.ok(joinedAt !== undefined && joinedAt <= Date.now());
    voice.hangUp();
    assert.equal(value().joinedAt, undefined);
    voice.hangUp();
    assert.deepEqual(
      kept().map(({ outcome }) => outcome),
      ['cancelled', 'ended'],
      'hanging up again adds nothing',
    );
    assert.ok(kept()[1]!.durationMs! >= 0);
    assert.notEqual(kept()[0]!.id, kept()[1]!.id);
  });

  it('never shows the person as muted while the microphone comes on', async () => {
    const { voice, value } = await opened();
    const muted: boolean[] = [];
    voice.state.subscribeWithSelector(
      ({ isMuted }) => ({ isMuted }),
      ({ isMuted }) => muted.push(isMuted),
    );
    voice.start();
    await until(() => log.includes('mic.on'), 'the microphone never came on');
    await until(() => value().isCallJoined, 'never joined the call');
    assert.deepEqual(muted, [false]);
    voice.setMuted(true);
    await until(() => value().isMuted, 'could not be muted');
  });

  it('never turns the microphone on when muted while it connects', async () => {
    const { voice, value } = await opened();
    voice.start();
    voice.setMuted(true);
    assert.equal(value().isMuted, true);
    await until(
      () => value().isCallJoined,
      'this device never joined the call',
    );
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(value().isMuted, true);
    assert.ok(!log.includes('mic.on'), 'the microphone was turned on');
  });

  it('keeps a call that could not be joined as failed, once', async () => {
    router.serve('POST', VOICE, {
      status: 409,
      body: { error: { message: 'busy', type: 'conflict', code: 'conflict' } },
    });
    const { state, voice, value } = await opened();
    voice.start();
    await until(
      () => value().phase.kind === 'failed',
      'the failure never showed',
    );
    assert.equal(state.voiceCalls.getLatestValue().isLive, false);
    voice.hangUp();
    const { calls: kept } = state.voiceCalls.getLatestValue();
    assert.deepEqual(
      kept.map(({ durationMs, outcome }) => [outcome, durationMs]),
      [['failed', undefined]],
    );
  });

  it('says whether a call is up, from its start until it is over', async () => {
    const { state, voice, value } = await opened();
    const isLive = () => state.voiceCalls.getLatestValue().isLive;
    assert.equal(isLive(), false);
    voice.start();
    assert.equal(isLive(), true);
    await until(() => value().isCallJoined, 'never joined the call');
    assert.equal(isLive(), true);
    state.createResponse('What did you find?');
    assert.equal(isLive(), true);
    voice.hangUp();
    assert.equal(isLive(), false);
    assert.equal(state.voiceCalls.getLatestValue().calls.length, 1);
  });

  it('still has a call up as a second one follows the first', async () => {
    const { state, voice } = await opened();
    voice.start();
    voice.hangUp();
    voice.start();
    const { calls: kept, isLive } = state.voiceCalls.getLatestValue();
    assert.equal(isLive, true);
    assert.equal(kept.length, 1);
  });

  it('has the call up that a listener starts as the last one ends', async () => {
    const { state, voice } = await opened();
    voice.start();
    let isAgain = false;
    const stop = voice.state.subscribeWithSelector(
      ({ isActive }) => ({ isActive }),
      ({ isActive }) => {
        if (isActive || isAgain) return;
        isAgain = true;
        voice.start();
      },
    );
    voice.hangUp();
    stop();
    assert.equal(voice.state.getLatestValue().isActive, true);
    assert.equal(state.voiceCalls.getLatestValue().isLive, true);
  });

  it('has no call up that a listener hangs up as it starts', async () => {
    const { state, voice } = await opened();
    const stop = voice.state.subscribeWithSelector(
      ({ isActive }) => ({ isActive }),
      ({ isActive }) => {
        if (isActive) voice.hangUp();
      },
    );
    voice.start();
    stop();
    assert.equal(voice.state.getLatestValue().isActive, false);
    assert.equal(state.voiceCalls.getLatestValue().isLive, false);
  });

  it('has no call up once the conversation is another one', async () => {
    const { state, voice } = await opened();
    voice.start();
    await state.reset();
    assert.equal(state.voiceCalls.getLatestValue().isLive, false);
  });

  it('leaves a call at the end of the conversation until something is asked after it', async () => {
    const { state, voice } = await opened();
    const last = () => state.voiceCalls.getLatestValue().calls.at(-1)!;
    voice.start();
    voice.hangUp();
    assert.equal(last().after, undefined);
    state.createResponse('Send me that as text');
    assert.deepEqual(last().after, { questionId: undefined });
  });

  it('starts another conversation with no calls', async () => {
    const { state, voice } = await opened();
    voice.start();
    await state.reset();
    assert.equal(voice.state.getLatestValue().isActive, false);
    assert.deepEqual(state.voiceCalls.getLatestValue().calls, []);
  });

  it('hangs up when voice is stopped elsewhere, without stopping it again', async () => {
    const { voice, value, connection } = await opened();
    await onCall(voice, value, connection);

    connection.send({ type: 'joined', on_call: false });
    await until(
      () => value().phase.kind === 'idle',
      'the call was never hung up',
    );
    await until(() => log.includes('leave'), 'the call was never left');
    assert.equal(
      router.requestsTo('DELETE', VOICE).length,
      0,
      'voice was off already',
    );
  });

  it('hangs up and takes the agent off the call when the agent leaves it by itself', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    const { voice, value, connection } = await opened();
    await onCall(voice, value, connection);

    calls[0]!.others();

    await until(
      () => value().phase.kind === 'idle',
      'the call was never hung up',
    );
    await until(
      () => router.requestsTo('DELETE', VOICE).length === 1,
      'the agent was never taken off the call',
    );
  });

  it('stays on a call whose participants go while it reconnects', async () => {
    const { voice, value, connection } = await opened();
    await onCall(voice, value, connection);

    calls[0]!.going('reconnecting');
    calls[0]!.others();
    await new Promise((resolve) => setImmediate(resolve));
    calls[0]!.going('joined');
    calls[0]!.others(agent());
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(value().isCallJoined, true);
    assert.equal(router.requestsTo('DELETE', VOICE).length, 0);
  });

  it('shows the session ending under the call, rather than hanging up to idle', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    const { voice, value, connection } = await opened();
    await onCall(voice, value, connection);

    // The router ended the session, the agent off its call with it, and the socket drops.
    router.serve('GET', '/v1/agents/sessions/sess_1', {
      body: { ...WRITTEN, state: 'ended' },
    });
    connection.socket.terminate();

    await until(
      () => value().phase.kind === 'failed',
      'the session ending never showed',
    );
    assert.equal(value().error?.kind, 'call');
  });

  it("says a tool's answer was not sent when the call no longer waits on this socket", async () => {
    const { voice, value, connection, state } = await opened(refunds());
    await onCall(voice, value, connection);
    connection.send({
      type: 'tool_call',
      id: 'call_1',
      name: 'refund',
      arguments: '{}',
    });
    await until(
      () => value().pendingApproval !== undefined,
      'the question never showed',
    );
    const session = state.state.getLatestValue().session!;
    session.asks = () => false;

    voice.decideTool('call_1', true);

    assert.deepEqual(
      [value().pendingApproval?.isSending, value().pendingApproval?.failed],
      [false, true],
      'the person can answer again',
    );
  });

  it('starts nothing once closed, nor once its session was ended', async () => {
    const { state, voice, value } = await opened();
    voice.start();
    await until(
      () => value().isCallJoined,
      'this device never joined the call',
    );
    voice.end();
    assert.equal(value().canStart, false);
    voice.start();
    assert.equal(
      value().phase.kind,
      'idle',
      "an ended session's voice starts no call",
    );

    await state.close();
    assert.equal(value().canStart, false);
  });

  it('does not hang up for somebody else coming or going before the agent arrives', async () => {
    const { voice, value } = await opened();
    voice.start();
    await until(
      () => value().isCallJoined,
      'this device never joined the call',
    );

    calls[0]!.others(participant({ userId: 'someone' }));
    calls[0]!.others();
    await new Promise((resolve) => setTimeout(resolve, 20));

    assert.equal(value().isCallJoined, true);
    assert.equal(router.requestsTo('DELETE', VOICE).length, 0);
  });

  it('fails when the agent cannot be put on the call, and joins once started again', async () => {
    router.serve('POST', VOICE, {
      status: 409,
      body: { error: { message: 'busy', type: 'conflict', code: 'conflict' } },
    });
    const { voice, value } = await opened();

    voice.start();
    await until(
      () => value().phase.kind === 'failed',
      'the failure never showed',
    );
    assert.equal(value().error?.kind, 'call');
    assert.equal(value().isActive, false);
    assert.equal(calls.length, 0, 'no call was joined');

    router.serve('POST', VOICE, { body: ON_CALL });
    voice.start();
    assert.equal(value().error, undefined, 'starting again clears what failed');
    await until(
      () => value().isCallJoined,
      'this device never joined the call',
    );
  });

  it('joins nothing when hung up while the agent is being put on the call, and takes the agent back off', async () => {
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    router.serve('POST', VOICE, async () => {
      await held;
      return { body: ON_CALL };
    });
    const { voice, value } = await opened();

    voice.start();
    await until(
      () => router.requestsTo('POST', VOICE).length === 1,
      'the agent was never put on the call',
    );
    voice.hangUp();
    answer();

    await until(
      () => router.requestsTo('DELETE', VOICE).length === 1,
      'the agent was left on the call',
    );
    assert.equal(calls.length, 0, 'no call was joined');
    assert.equal(value().phase.kind, 'idle');
  });

  it("shows a tool's question, and that its answer is on its way, until it is answered", async () => {
    const { voice, value, connection } = await opened(refunds());
    await onCall(voice, value, connection);

    connection.send({
      type: 'tool_call',
      id: 'call_1',
      name: 'refund',
      arguments: '{}',
    });
    await until(
      () => value().pendingApproval !== undefined,
      'the question never showed',
    );
    assert.equal(value().pendingApproval?.request.id, 'call_1');

    voice.decideTool('call_1', true);

    assert.equal(
      value().pendingApproval,
      undefined,
      'answered, it is no longer asked',
    );
    assert.deepEqual(await connection.next(), {
      type: 'tool_approval',
      tool_call_id: 'call_1',
      allowed: true,
    });
  });

  /** Has the agent ask whether it may make the refund `id`, and waits for it to be asked. */
  async function askRefund(
    connection: Connection,
    isAsked: () => boolean,
    id = 'call_1',
  ) {
    // The router says the agent answers before the answer calls anything.
    connection.send({ type: 'responding', turn_id: 'turn_1' });
    connection.send({
      type: 'tool_call',
      id,
      name: 'refund',
      arguments: '{}',
      request_id: 'req_1',
      turn_id: 'turn_1',
    });
    await until(isAsked, 'the question never showed');
  }

  it("declines the tool's question the call shows as the person hangs up", async () => {
    const { voice, value, connection } = await opened(refunds());
    await onCall(voice, value, connection);
    await askRefund(connection, () => value().pendingApproval !== undefined);

    voice.hangUp();

    assert.equal(value().pendingApproval, undefined);
    assert.deepEqual(await connection.next(), {
      type: 'tool_approval',
      tool_call_id: 'call_1',
      allowed: false,
      request_id: 'req_1',
      turn_id: 'turn_1',
    });
    assert.deepEqual(await connection.next(), {
      type: 'tool_result',
      tool_call_id: 'call_1',
      request_id: 'req_1',
      turn_id: 'turn_1',
      error: 'The person declined this call.',
    });
    await until(
      () => router.requestsTo('DELETE', VOICE).length === 1,
      'the agent was never taken off the call',
    );
  });

  /** Loses the call for good: this device could not reconnect to it. */
  async function lose(call: FakeVoiceCall, value: () => VoiceStateValue) {
    call.state.partialNext({ callingState: 'reconnecting-failed' });
    await until(
      () => value().phase.kind === 'failed',
      'the call was never lost',
    );
  }

  it("leaves the tool's question to the chat as the voice closes, such as with the page", async () => {
    const { voice, value, connection, state } = await opened(refunds());
    await onCall(voice, value, connection);
    await askRefund(connection, () => value().pendingApproval !== undefined);
    const session = state.state.getLatestValue().session!;

    await voice.close();

    assert.equal(value().pendingApproval, undefined);
    assert.equal(session.asks('call_1'), true, 'the chat no longer asks');
  });

  it('declines on hang-up what the call asked before it was lost and joined again', async () => {
    const { voice, value, connection, state } = await opened(refunds());
    await onCall(voice, value, connection);
    await askRefund(connection, () => value().pendingApproval !== undefined);
    await lose(calls[0]!, value);

    voice.start();
    await until(() => value().isCallJoined, 'the call was never joined again');
    assert.equal(value().pendingApproval?.request.id, 'call_1');
    voice.hangUp();

    const session = state.state.getLatestValue().session!;
    assert.equal(session.asks('call_1'), false, 'the refund still waits');
  });

  it('declines on hang-up what the agent asked while it was being put on the call', async () => {
    let onIt!: () => void;
    const held = new Promise<void>((resolve) => (onIt = resolve));
    router.serve('POST', VOICE, async () => {
      await held;
      return { body: ON_CALL };
    });
    const { voice, value, connection, state } = await opened(refunds());
    const session = state.state.getLatestValue().session!;
    voice.start();
    await until(
      () => router.requestsTo('POST', VOICE).length === 1,
      'voice was never started',
    );
    await askRefund(connection, () => session.asks('call_1'));
    onIt();
    await until(() => value().isCallJoined, 'the call was never joined');

    voice.hangUp();

    assert.equal(session.asks('call_1'), false, 'the refund still waits');
  });

  it('leaves a question from before that reaches this device only on the call to the chat', async () => {
    const { voice, value, connection, state } = await opened(refunds());
    await onCall(voice, value, connection);
    // As the router sends a socket that attaches the calls still waiting: without the turn.
    connection.send({
      type: 'tool_call',
      id: 'call_1',
      name: 'refund',
      arguments: '{}',
      request_id: 'req_0',
      turn_id: 'turn_0',
    });
    await until(
      () => value().pendingApproval !== undefined,
      'the question never showed',
    );

    voice.hangUp();

    const session = state.state.getLatestValue().session!;
    assert.equal(session.asks('call_1'), true, 'the chat no longer asks');
  });

  it('leaves what is asked to the chat once the call was lost', async () => {
    const { voice, value, connection, state } = await opened(refunds());
    await onCall(voice, value, connection);
    await askRefund(connection, () => value().pendingApproval !== undefined);
    await lose(calls[0]!, value);

    voice.hangUp();

    const session = state.state.getLatestValue().session!;
    assert.equal(session.asks('call_1'), true, 'the chat no longer asks');
  });

  it('leaves what the chat asked after a call was lost to the chat, on the next call too', async () => {
    const { voice, value, connection, state } = await opened(refunds());
    await onCall(voice, value, connection);
    await lose(calls[0]!, value);
    const session = state.state.getLatestValue().session!;
    await askRefund(connection, () => session.asks('call_1'));

    voice.start();
    await until(() => value().isCallJoined, 'the call was never joined again');
    voice.hangUp();

    assert.equal(session.asks('call_1'), true, 'the chat no longer asks');
  });

  it('declines only the question the call shows, never showing the one behind it', async () => {
    const { voice, value, connection, state } = await opened(refunds());
    await onCall(voice, value, connection);
    const session = state.state.getLatestValue().session!;
    const waiting = () =>
      session.state.getLatestValue().approvals.map(({ id }) => id);
    await askRefund(connection, () => waiting().length === 1);
    await askRefund(connection, () => waiting().length === 2, 'call_2');
    const shown: (string | undefined)[] = [];
    voice.state.subscribeWithSelector(
      ({ pendingApproval }) => ({ pendingApproval }),
      ({ pendingApproval }) => shown.push(pendingApproval?.request.id),
    );

    voice.hangUp();

    assert.deepEqual(waiting(), ['call_2']);
    assert.deepEqual(shown, ['call_1', undefined]);
  });

  it('leaves a question the chat asked before the call to the chat on hang-up', async () => {
    const { voice, value, connection, state } = await opened(refunds());
    const session = state.state.getLatestValue().session!;
    const isWaiting = () =>
      session.state.getLatestValue().approvals.length === 1;
    await askRefund(connection, isWaiting);
    await onCall(voice, value, connection);
    assert.equal(value().pendingApproval?.request.id, 'call_1');

    voice.hangUp();

    assert.equal(value().pendingApproval, undefined);
    assert.ok(isWaiting(), 'the chat no longer asks');
  });

  it("leaves the tool's question to the chat when voice is stopped elsewhere", async () => {
    const { voice, value, connection, state } = await opened(refunds());
    await onCall(voice, value, connection);
    await askRefund(connection, () => value().pendingApproval !== undefined);

    connection.send({ type: 'joined', on_call: false });
    await until(
      () => value().phase.kind === 'idle',
      'the call was never hung up',
    );

    const session = state.state.getLatestValue().session!;
    assert.equal(session.asks('call_1'), true, 'the chat no longer asks');
  });

  it("leaves the tool's question to the chat when the agent leaves the call by itself", async (t) => {
    useFakeClock(t, { autoAdvance: true });
    const { voice, value, connection, state } = await opened(refunds());
    await onCall(voice, value, connection);
    await askRefund(connection, () => value().pendingApproval !== undefined);

    calls[0]!.others();
    await until(
      () => value().phase.kind === 'idle',
      'the call was never hung up',
    );

    const session = state.state.getLatestValue().session!;
    assert.equal(session.asks('call_1'), true, 'the chat no longer asks');
  });

  it('shows the tools the agent calls on the call until it starts to talk, then only those running or failed', async () => {
    const { voice, value, connection, state } = await opened();
    const call = (id: string, turn: string) => ({
      tool_call_id: id,
      tool: 'look_up_order',
      turn_id: turn,
      started_at: '2026-01-01T00:00:00Z',
    });
    const turns = () =>
      state.state.getLatestValue().session?.state.getLatestValue().turns ?? [];
    // Answered in writing before the call: the chat shows that call, not the call screen.
    connection.send({ type: 'responding', turn_id: 't0' });
    connection.send({
      type: 'tool_call.started',
      ...call('c0', 't0'),
      status: 'in_progress',
    });
    await until(
      () => turns().some((turn) => turn.id === 't0'),
      'the written answer never arrived',
    );
    await onCall(voice, value, connection);
    assert.deepEqual(value().toolCalls, []);

    connection.send({ type: 'heard', text: 'Where is my order?' });
    connection.send({ type: 'responding', turn_id: 't1' });
    connection.send({
      type: 'tool_call.started',
      ...call('c1', 't1'),
      status: 'in_progress',
    });
    await until(() => value().toolCalls.length === 1, 'the call never showed');
    assert.deepEqual(
      [value().toolCalls[0]?.id, value().toolCalls[0]?.status],
      ['c1', 'running'],
    );
    connection.send({
      type: 'tool_call.finished',
      ...call('c1', 't1'),
      status: 'success',
      duration_ms: 840,
    });
    await until(
      () => value().toolCalls[0]?.status === 'completed',
      'the call never ended',
    );
    // Done, while the agent has said nothing yet: it stays, as it ended.
    assert.deepEqual(
      value().toolCalls.map((shown) => [
        shown.id,
        shown.status,
        shown.durationMs,
      ]),
      [['c1', 'completed', 840]],
    );

    // As on a call: the agent says it is on it as it calls the next tool.
    connection.send({
      type: 'response_delta',
      turn_id: 't1',
      text: 'Just a second.',
    });
    connection.send({
      type: 'tool_call.started',
      ...call('c2', 't1'),
      status: 'in_progress',
    });
    await until(
      () =>
        value()
          .toolCalls.map((shown) => `${shown.id} ${shown.status}`)
          .join() === 'c2 running',
      'the done call stayed once the agent talked, or the running one never showed',
    );
    connection.send({
      type: 'tool_call.finished',
      ...call('c2', 't1'),
      status: 'success',
      duration_ms: 300,
    });
    await until(
      () => value().toolCalls.length === 0,
      'the call stayed once it ended while the agent talked',
    );

    // The router counts the agent on the answer while it talks, so the turn ends with work still
    // pending, and the answer is a turn that carries it on.
    connection.send({
      type: 'responded',
      turn_id: 't1',
      text: 'Just a second.',
      pending_work: true,
    });
    connection.send({ type: 'responding', turn_id: 't2', continues: 't1' });
    connection.send({
      type: 'response_delta',
      turn_id: 't2',
      text: 'It ships today.',
    });
    await until(
      () => turns().some((turn) => turn.id === 't2' && turn.text !== ''),
      'the answer never began',
    );
    assert.deepEqual(value().toolCalls, []);

    // A failure stays once the agent talks: it says what went wrong, and a call has no reply to
    // show it on later.
    connection.send({
      type: 'tool_call.started',
      ...call('c3', 't2'),
      status: 'in_progress',
    });
    connection.send({
      type: 'tool_call.finished',
      ...call('c3', 't2'),
      status: 'failed',
      error: 'Orders are down',
      duration_ms: 90,
    });
    await until(
      () =>
        value()
          .toolCalls.map(
            (shown) => `${shown.id} ${shown.status} ${shown.detail}`,
          )
          .join() === 'c3 failed Orders are down',
      'the failed call went once it ended while the agent talked',
    );
  });

  it("shows a failure of the agent's while the call stays up, until the agent hears again", async () => {
    const { voice, value, connection } = await opened();
    await onCall(voice, value, connection);

    connection.send({ type: 'error', error: 'stt down', context: 'stt' });
    await until(() => value().error !== undefined, 'the failure never showed');
    const error = value().error;
    assert.equal(
      error?.kind === 'agent' ? error.failure.context : error?.kind,
      'stt',
    );
    assert.equal(value().isCallJoined, true);
    assert.notEqual(value().phase.kind, 'failed');

    connection.send({ type: 'heard', text: 'Hello' });
    await until(() => value().error === undefined, 'the failure never cleared');
  });

  it('speaks while the agent is heard on the call, after the phase settles', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    const { voice, value, connection } = await opened();
    await onCall(voice, value, connection);

    calls[0]!.others(agent(true));

    await until(
      () => value().phase.kind === 'speaking',
      'the agent never showed speaking',
    );
    calls[0]!.others(agent());
    await until(
      () => value().phase.kind === 'ready',
      'the agent never went back to ready',
    );
  });

  it("moves with the agent's level as the call reports it, and the person's as the platform's microphone reads it", async (t) => {
    useFakeClock(t, { autoAdvance: true });
    const { voice, value, connection } = await opened();
    await onCall(voice, value, connection);

    calls[0]!.others(agent(true, 0.3));
    await until(
      () => value().phase.kind === 'speaking',
      'the agent never showed speaking',
    );
    assert.equal(voice.audioLevel(), 0.3);

    calls[0]!.others(agent(false));
    microphone = 0.4;
    calls[0]!.speaking(true, 0.6);
    await until(
      () => value().phase.kind === 'listening',
      'the person was never shown talking',
    );
    assert.equal(voice.audioLevel(), 0.4, "the microphone's, not the call's");
  });

  it("moves with the person's level as the call reports it, where the platform cannot read the microphone", async (t) => {
    useFakeClock(t, { autoAdvance: true });
    restore();
    ({ calls, restore } = fakeCalls(log, { platform: fakePlatform() }));
    const { voice, value, connection } = await opened();
    await onCall(voice, value, connection);

    calls[0]!.speaking(true, 0.6);
    await until(
      () => value().phase.kind === 'listening',
      'the person was never shown talking',
    );
    assert.equal(voice.audioLevel(), 0.6);
    calls[0]!.speaking(false);
    await until(() => voice.audioLevel() === undefined);
  });

  it("speaks with the agent's level as this device plays it, where the call measures it, over the SFU's flag", async (t) => {
    useFakeClock(t, { autoAdvance: true });
    const { voice, value, connection } = await opened();
    await onCall(voice, value, connection);

    // The SFU has not said the agent speaks yet; its audio is already heard here.
    calls[0]!.levels.set('agent_user-session', 0.3);
    await until(
      () => value().phase.kind === 'speaking',
      'the agent never showed speaking from its measured level',
    );
    assert.equal(voice.audioLevel(), 0.3);

    // Silent here while the SFU still says it speaks: the audio heard wins.
    calls[0]!.others(agent(true, 0.8));
    calls[0]!.levels.set('agent_user-session', 0);
    await until(
      () => value().phase.kind === 'ready',
      'the agent never went back to ready once silent',
    );
  });

  it('shows the agent blocked by autoplay, and plays it on resumeAudio', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    const { voice, value, connection } = await opened();
    await onCall(voice, value, connection);

    calls[0]!.state.partialNext({ isAudioBlocked: true });
    await until(() => value().isAudioBlocked, 'never shown blocked');

    await voice.resumeAudio();
    assert.ok(log.includes('audio.resume'));
    await until(() => !value().isAudioBlocked, 'still shown blocked');

    voice.hangUp();
    assert.equal(value().isAudioBlocked, false);
  });

  /** A browser that can play the call on an output the person picks. */
  const canPickOutput = (t: TestContext) => {
    const media = globalThis as { HTMLMediaElement?: unknown };
    const had = media.HTMLMediaElement;
    media.HTMLMediaElement = class {
      setSinkId(): Promise<void> {
        return Promise.resolve();
      }
    };
    t.after(() => {
      media.HTMLMediaElement = had;
    });
  };

  // Defect: the microphone came on under somebody who had just muted themselves.
  it('stays muted when the person mutes as the call is joined, before the microphone is on', async (t) => {
    canPickOutput(t);
    const { voice, value } = await opened();
    let picked = () => {};
    holdOutput = new Promise((resolve) => (picked = resolve));
    await voice.setAudioOutput('speaker-2');
    voice.start();
    await until(
      () => log.includes('audio.output speaker-2'),
      'the call never picked its output',
    );
    assert.equal(value().isMuted, false);

    voice.toggleMute();
    assert.equal(value().isMuted, true);
    picked();
    await new Promise((resolve) => setTimeout(resolve, 20));

    assert.equal(value().isMuted, true);
    assert.ok(!log.includes('mic.on'), 'the microphone came on');

    voice.toggleMute();
    await until(() => log.includes('mic.on'), 'it could not be unmuted');
    assert.equal(value().isMuted, false);
  });

  it('plays the call on the output picked, before the call and on it', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    canPickOutput(t);
    const { voice, value, connection } = await opened();

    await voice.setAudioOutput('speaker-2');
    assert.equal(value().audioOutput, 'speaker-2');
    await onCall(voice, value, connection);
    await until(
      () => log.includes('audio.output speaker-2'),
      'the call never played on the output picked before it',
    );

    await voice.setAudioOutput(undefined);
    assert.ok(log.includes('audio.output default'));
    await until(() => value().audioOutput === undefined);
  });

  it('rejects picking an output where the device picks it itself', async () => {
    const { voice, value } = await opened();
    await assert.rejects(voice.setAudioOutput('speaker-2'), {
      name: 'ConfigurationError',
      message: /picks itself/,
    });
    assert.equal(value().audioOutput, undefined);
  });

  it('mutes and unmutes the microphone on the call', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    const { voice, value, connection } = await opened();
    await onCall(voice, value, connection);

    voice.toggleMute();
    await until(() => value().isMuted, 'never shown muted');
    voice.setMuted(false);
    await until(() => !value().isMuted, 'never shown unmuted');
    assert.deepEqual(log.slice(-2), ['mic.off', 'mic.on']);
  });

  it('hears only the agent as the agent, not somebody else speaking on the call', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    const { voice, value, connection } = await opened();
    await onCall(voice, value, connection);

    calls[0]!.others(
      participant({ userId: 'guest', isSpeaking: true }),
      agent(),
    );
    // Longer than the phase takes to settle on the agent speaking.
    await new Promise((resolve) => setTimeout(resolve, 1000));
    assert.notEqual(
      value().phase.kind,
      'speaking',
      "the guest's voice was taken for the agent's",
    );

    calls[0]!.others(participant({ userId: 'guest' }), agent(true));
    await until(
      () => value().phase.kind === 'speaking',
      'the agent never showed speaking',
    );
  });

  it("is a preview for a preview's state, which starts listening and hangs up to idle", async () => {
    const decided: [string, boolean][] = [];
    const voice = VoiceState.preview({
      phase: { kind: 'idle' },
      onDecideTool: (id, allowed) => decided.push([id, allowed]),
    });
    assert.equal(voice.state.getLatestValue().isActive, false);

    voice.start();
    assert.deepEqual(
      [
        voice.state.getLatestValue().phase.kind,
        voice.state.getLatestValue().isCallJoined,
      ],
      ['listening', true],
    );
    assert.equal(voice.audioLevel(), 0.55);
    voice.decideTool('call_1', false);
    voice.hangUp();

    assert.deepEqual(
      [voice.state.getLatestValue().phase.kind, voice.audioLevel()],
      ['idle', undefined],
    );
    assert.deepEqual(decided, [['call_1', false]]);
    assert.equal(
      VoiceState.forSession(AgentSessionState.preview()).state.getLatestValue()
        .phase.kind,
      'speaking',
    );
  });

  it('declines the question a preview shows on hang-up, unless its answer is on its way', () => {
    const hungUpWhile = (isSending: boolean) => {
      const did: unknown[] = [];
      const voice = VoiceState.preview({
        pendingApproval: {
          request: {
            id: 'call_1',
            name: 'refund',
            arguments: '{}',
            approval: { title: 'Refund it?' },
            reason: '',
          },
          isSending,
          failed: false,
        },
        onDecideTool: (id, allowed) => did.push([id, allowed]),
        onHangUp: () => did.push('hangUp'),
      });
      voice.hangUp();
      return did;
    };

    assert.deepEqual(hungUpWhile(false), [['call_1', false], 'hangUp']);
    assert.deepEqual(hungUpWhile(true), ['hangUp']);
  });
});
