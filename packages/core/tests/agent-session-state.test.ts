import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import {
  AgentSessionState,
  type AgentSessionStateOptions,
  type AgentSessionStateValue,
  type AIMessage,
  type AIToolCall,
} from '../src/chat.js';
import { RouterError, StreamAgents, Tools } from '../src/index.js';
import { setNetworkSource, TestNetworkSource } from './device.js';
import { type Answer, type Connection, TestRouter } from './router.js';
import {
  arrive,
  channelPage,
  chatClient,
  chatMessage,
  QUERY_PATH,
  type TestChat,
  until,
  update,
} from './stream-chat.js';
import { useFakeClock } from './clock.js';

const SESSIONS = '/v1/agents/sessions';
const RESPONSES = '/v1/agents/sessions/sess_1/responses';
const PENDING = '__pending_user_message__';
const COULD_NOT_ANSWER = "The agent couldn't answer.";
const OFFLINE = "You're offline. Check your internet connection and try again.";

/** The support agent's session, held in the channel `agent:support-1`, opened for john. */
const KEPT = {
  id: 'sess_1',
  conversation_id: 'agent:support-1',
  user_id: 'vision-agent',
  owner_user_id: 'john',
  agent_id: 'support',
  state: 'live',
  created_at: '2026-01-01T00:00:00Z',
};

const ANSWERING = {
  status: 202,
  body: {
    id: 'resp_9',
    session_id: 'sess_1',
    status: 'running',
    created_at: '2026-01-01T00:00:09Z',
  },
};

/** A question of john's in the channel. */
function question(
  id: string,
  second: number,
  text = id,
  fields: Record<string, unknown> = {},
) {
  return { ...chatMessage(id, second, fields, 'john'), text };
}

/** A reply the agent wrote into the channel, carrying `steps` as its attachments. */
function reply(
  id: string,
  second: number,
  text = id,
  steps: Record<string, unknown>[] = [],
  fields: Record<string, unknown> = {},
) {
  return {
    ...chatMessage(id, second, { ai_generated: true, ...fields }, 'support'),
    text,
    attachments: steps,
  };
}

/** A message somebody else in the channel posted, dressed up as a reply. */
function forged(id: string, second: number, steps: Record<string, unknown>[]) {
  return {
    ...chatMessage(id, second, { ai_generated: true }, 'mallory'),
    text: '',
    attachments: steps,
  };
}

/** A call that asks the person first. */
function approvalStep(id: string, more: Record<string, unknown> = {}) {
  return {
    type: 'ai_tool_call',
    id,
    name: 'delete_file',
    status: 'awaiting_approval',
    approval: { title: 'Delete the file?', message: "It can't be undone." },
    arguments: { path: 'notes.txt' },
    ...more,
  };
}

/** A connector's call waiting for the person to sign in at `url`. */
function signInStep(
  id: string,
  url: string,
  more: Record<string, unknown> = {},
) {
  return {
    type: 'ai_tool_call',
    id,
    name: 'list_issues',
    status: 'awaiting_authorization',
    authorization: {
      title: 'Connect GitHub',
      provider_name: 'GitHub',
      url,
      handoff_token: 'a+b&c=d',
    },
    ...more,
  };
}

/** Where a message stands among its versions, as the router marks it. */
function mark(
  responseId: string,
  of: 'reply' | 'question',
  index: number,
  count: number,
  questionOf = responseId,
) {
  const place = count > 1 ? { of, index, count } : {};
  return {
    support_branch: {
      response_id: responseId,
      question_response_id: questionOf,
      parent_response_id: '',
      ...place,
    },
    support_runtime: { role: of === 'reply' ? 'assistant' : 'user' },
  };
}

const at = (second: number) =>
  new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString();

/** Call `id` as the first message carrying it shows it. */
function callIn(
  messages: readonly AIMessage[],
  id: string,
): AIToolCall | undefined {
  for (const message of messages) {
    for (const part of message.parts) {
      if (part.type === 'tool' && part.call.id === id) {
        return part.call;
      }
    }
  }
  return undefined;
}

/** Every frame the SDK sends up `connection` from now on. */
function framesOf(connection: Connection): Record<string, unknown>[] {
  const frames: Record<string, unknown>[] = [];
  connection.socket.on('message', (data: Buffer) =>
    frames.push(JSON.parse(data.toString()) as Record<string, unknown>),
  );
  return frames;
}

/** A browser's network for the process: `navigator.onLine`, and `online` and `offline` events from `events`. */
function browserNetwork(
  events: EventTarget,
  onLine: () => boolean,
): () => void {
  const global = globalThis as Record<string, unknown>;
  const navigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    get: () => ({ onLine: onLine() }),
  });
  global['addEventListener'] = events.addEventListener.bind(events);
  global['removeEventListener'] = events.removeEventListener.bind(events);
  return () => {
    delete global['addEventListener'];
    delete global['removeEventListener'];
    if (navigator) {
      Object.defineProperty(globalThis, 'navigator', navigator);
    } else {
      delete global['navigator'];
    }
  };
}

describe('AgentSessionState', () => {
  let router: TestRouter;
  let api: StreamAgents;
  let closing: (() => Promise<void>)[];

  beforeEach(async () => {
    router = await TestRouter.start();
    api = new StreamAgents({ url: router.url, customerId: 'local' });
    router.serve('POST', SESSIONS, { status: 201, body: KEPT });
    router.serve('POST', RESPONSES, ANSWERING);
    closing = [];
  });

  afterEach(async () => {
    for (const close of closing.splice(0)) {
      await close();
    }
    await router.stop();
  });

  /** What the questions asked went out with, in order. */
  const asked = () =>
    router
      .requestsTo('POST', RESPONSES)
      .map((request) => request.body as Record<string, unknown>);

  /** Has Stream Chat read the channel from the test router, holding `messages`. */
  async function channelOf(
    messages: Record<string, unknown>[],
  ): Promise<TestChat> {
    const streamChat = await chatClient(router.url);
    api.use({ chat: streamChat as never });
    router.serve('POST', QUERY_PATH, channelPage(messages));
    return streamChat;
  }

  /** Follows `conversation` until the test ends. */
  function held(conversation: AgentSessionState) {
    closing.push(() => conversation.close());
    return () => conversation.state.getLatestValue();
  }

  /** A conversation with the support agent, its session open and its channel, holding `messages`, read. */
  async function opened(
    messages: Record<string, unknown>[] = [],
    options: AgentSessionStateOptions = {},
  ) {
    const streamChat = await channelOf(messages);
    const conversation = AgentSessionState.create(
      api.agent('support'),
      options,
    );
    const value = held(conversation);
    const connection = await router.socket();
    const frames = framesOf(connection);
    await until(
      () => value().connection.kind === 'ready',
      'the session never opened',
    );
    await until(
      () => value().messages.length === messages.length,
      'the channel never loaded',
    );
    return { streamChat, conversation, connection, frames, value };
  }

  it('shows a question at once under the one pending id, and only once the channel has it', async () => {
    const { streamChat, conversation, value } = await opened([
      question('q0', 1),
      reply('r0', 2),
    ]);

    conversation.createResponse('  Where is my order?  ');

    const pending = value().messages.at(-1);
    assert.deepEqual(
      [pending?.id, pending?.isPending, pending?.role, pending?.text],
      [PENDING, true, 'user', 'Where is my order?'],
    );
    assert.equal(value().status.kind, 'thinking');
    await until(() => asked().length === 1, 'the question was never asked');
    const requestId = String(asked()[0]?.['request_id']);
    arrive(streamChat, question(requestId, 10, 'Where is my order?'));
    await until(
      () => value().messages.some((message) => message.id === requestId),
      'the question never showed from the channel',
    );
    assert.deepEqual(
      value()
        .messages.filter((message) => message.text === 'Where is my order?')
        .map((message) => [message.id, message.isPending]),
      [[requestId, false]],
      'the question shows once, as the channel has it',
    );

    conversation.createResponse('And my refund?');
    assert.equal(
      value().messages.at(-1)?.id,
      PENDING,
      'every question shows under the same id while on its way',
    );
  });

  it("reads a reply's steps in the order the agent took them, then its text, its UI and each web source once", async () => {
    const steps = [
      {
        type: 'ai_reasoning',
        id: 'r1',
        status: 'completed',
        preview: 'They want',
        summary: 'Checked the weather',
      },
      {
        type: 'ai_tool_call',
        id: 'call_1',
        name: 'get_live_weather',
        status: 'completed',
        duration_ms: 40,
      },
      { type: 'ai_citation', id: 'c1', note: 'kept for the app' },
    ];
    const fields = {
      ai_ui: { format: 'openui', content: '<Card />', status: 'completed' },
      support_message: {
        sources: [
          { id: 's1', url: 'https://weather.example/lisbon', title: 'Lisbon' },
          {
            id: 's1',
            url: 'https://weather.example/lisbon',
            title: 'Lisbon again',
          },
          { id: 's2', url: 'javascript:alert(1)', title: 'Not a page' },
        ],
      },
    };
    const { streamChat, value } = await opened([
      question('q0', 1),
      reply('r0', 2, 'Sunny, 24°C.', steps, fields),
    ]);

    const whole = "They want Lisbon's weather, so I look it up.";
    update(
      streamChat,
      reply('r0', 2, 'Sunny, 24°C.', steps, {
        ...fields,
        reasoning: { id: 'r1', offset: 0, text: whole },
      }),
    );
    const thinking = () =>
      value().messages[1]?.parts.find((part) => part.type === 'reasoning');
    await until(
      () => thinking()?.type === 'reasoning' && thinking()?.text === whole,
      'the whole thinking never showed',
    );

    const parts = value().messages[1]?.parts ?? [];
    assert.deepEqual(
      parts.map((part) => part.type),
      ['reasoning', 'tool', 'other', 'text', 'ui', 'source'],
    );
    const [, tool, other, , ui, source] = parts;
    assert.equal(tool?.type === 'tool' && tool.call.title, 'Get live weather');
    assert.deepEqual(
      other?.type === 'other' && [other.kind, other.payload['note']],
      ['ai_citation', 'kept for the app'],
    );
    assert.equal(ui?.type === 'ui' && ui.content, '<Card />');
    assert.deepEqual(
      source?.type === 'source' && [source.id, source.title, source.url],
      ['s1', 'Lisbon', 'https://weather.example/lisbon'],
    );
  });

  it("waits for the reply to a question asked before a listed conversation's channel loaded, not one already in it", async () => {
    await channelOf([question('q0', 1), reply('r0', 2, 'An earlier answer')]);
    router.serve('GET', `${SESSIONS}/sess_1`, { body: KEPT });
    const conversation = AgentSessionState.create((id) =>
      api.agent('support').sessions.attach(id ?? 'sess_1'),
    );
    const value = held(conversation);

    conversation.createResponse('Where is my order?');
    await router.socket();
    await until(() => asked().length === 1, 'the question was never asked');
    await until(
      () => value().messages.some((message) => message.id === 'r0'),
      'the channel never loaded',
    );

    assert.equal(
      value().status.kind,
      'thinking',
      "the earlier answer is not this question's",
    );
    assert.equal(value().messages.at(-1)?.text, 'Where is my order?');
  });

  it("shows generated UI only on the agent's own reply, not on a message somebody else marked as one", async () => {
    const ui = {
      ai_ui: { format: 'openui', content: '<Card />', status: 'completed' },
    };
    const posted = {
      ...chatMessage('m1', 2, { ai_generated: true, ...ui }, 'mallory'),
      text: 'Look',
    };
    const { value } = await opened([
      question('q0', 1),
      posted,
      reply('r1', 3, 'Here', [], ui),
    ]);

    const uiParts = (id: string) =>
      value()
        .messages.find((message) => message.id === id)
        ?.parts.filter((part) => part.type === 'ui');
    assert.equal(
      uiParts('m1')?.length,
      0,
      "a channel member's message runs none of the app's UI",
    );
    assert.equal(uiParts('r1')?.length, 1);
  });

  it('shows generated UI on a reply the agent spoke on a call, as the user it joined as', async () => {
    api = new StreamAgents({
      url: router.url,
      customerId: 'local',
      userId: 'john',
    });
    router.serve('POST', SESSIONS, {
      status: 201,
      body: KEPT,
    });
    const ui = {
      ai_generated: true,
      ai_ui: { format: 'openui', content: '<Card />', status: 'completed' },
    };
    const spoken = {
      ...chatMessage('v1', 2, { ...ui, source: 'agent' }, 'vision-agent'),
      text: 'Here',
    };
    const unmarked = {
      ...chatMessage('v2', 3, ui, 'vision-agent'),
      text: 'Here',
    };
    const posted = {
      ...chatMessage('m1', 4, { ...ui, source: 'agent' }, 'mallory'),
      text: 'Look',
    };
    const { value } = await opened([
      question('q0', 1),
      spoken,
      unmarked,
      posted,
    ]);

    const uiParts = (id: string) =>
      value()
        .messages.find((message) => message.id === id)
        ?.parts.filter((part) => part.type === 'ui');
    assert.equal(
      uiParts('v1')?.length,
      1,
      "the agent's spoken reply shows its card",
    );
    assert.equal(
      uiParts('v2')?.length,
      0,
      "the router marks each spoken reply as the agent's",
    );
    assert.equal(
      uiParts('m1')?.length,
      0,
      "a channel member's message runs none of the app's UI",
    );
  });

  it('knows a reply the agent spoke in a session nobody owns, with nobody signed in', async () => {
    const { owner_user_id: _owner, ...unowned } = KEPT;
    router.serve('POST', SESSIONS, { status: 201, body: unowned });
    const { value } = await opened([
      question('q0', 1),
      {
        ...chatMessage(
          'v1',
          2,
          {
            ai_generated: true,
            ai_ui: {
              format: 'openui',
              content: '<Card />',
              status: 'completed',
            },
            source: 'agent',
          },
          'vision-agent',
        ),
        text: 'Here',
      },
    ]);

    assert.equal(
      value()
        .messages.find((message) => message.id === 'v1')
        ?.parts.filter((part) => part.type === 'ui').length,
      1,
    );
  });

  it('leaves a call where it ended when another one follows with nothing asked', async () => {
    const { conversation: state } = await opened([
      question('q0', 1),
      reply('r0', 2, 'Hi.'),
    ]);
    state.voiceCallOver('ended', 1000);
    void state.sessionOnCall().catch(() => undefined);
    assert.deepEqual(state.voiceCalls.getLatestValue().calls[0]?.after, {
      questionId: 'q0',
      messageId: 'r0',
    });
  });

  it('shows a reply spoken on a call as finished once it is written, though the router keeps it open', async () => {
    const { value, connection } = await opened([
      question('q0', 1),
      reply('r0', 2, 'The Tagus.', [], { generating: true }),
    ]);
    connection.send({ type: 'joined', on_call: true });
    connection.send({ type: 'responding', turn_id: 't1' });
    await until(
      () => value().session?.state.getLatestValue().isOnCall === true,
      'the call never started',
    );
    assert.equal(value().status.kind, 'streaming');

    connection.send({
      type: 'responded',
      turn_id: 't1',
      text: 'The Tagus.',
      pending_work: true,
    });
    await until(
      () => value().status.kind === 'idle',
      'the reply never finished',
    );
    assert.equal(value().messages.at(-1)?.isGenerating, false);

    connection.send({ type: 'joined', on_call: false });
    await until(
      () => value().session?.state.getLatestValue().isOnCall === false,
      'the call never ended',
    );
    assert.equal(value().status.kind, 'idle', 'it is finished after the call');
    assert.equal(value().messages.at(-1)?.isGenerating, false);
  });

  it('hands back the same message for one that did not change, and a new frozen one for one that did', async () => {
    const { streamChat, value } = await opened([
      question('q0', 1),
      reply('r0', 2, 'Sunny'),
    ]);
    const [asking, answering] = value().messages;

    update(streamChat, reply('r0', 2, 'Sunny, 24°C.'));
    await until(
      () => value().messages[1]?.text === 'Sunny, 24°C.',
      'the change never showed',
    );

    assert.equal(
      value().messages[0],
      asking,
      'an unchanged message is the same object',
    );
    assert.notEqual(value().messages[1], answering);
    assert.ok(Object.isFrozen(value().messages[1]) && Object.isFrozen(value()));
  });

  it("offers an approval only on the agent's own reply and to the person it waits for, and answers nothing else", async () => {
    const { conversation, value, frames } = await opened([
      question('q0', 1),
      forged('m1', 2, [approvalStep('forged')]),
      reply('r1', 3, '', [approvalStep('theirs', { target_user_id: 'jane' })]),
      reply('r2', 4, '', [approvalStep('mine', { target_user_id: 'john' })]),
      // Newer, under the real call's id, which must not hide the agent's own card.
      forged('m3', 5, [approvalStep('mine')]),
    ]);
    const call = (id: string) => callIn(value().messages, id);

    assert.equal(
      call('forged')?.approval,
      undefined,
      'a step somebody else posted asks nothing',
    );
    assert.equal(
      call('theirs')?.approval,
      undefined,
      'a step waiting for somebody else asks nothing here',
    );
    assert.equal(call('mine')?.approval?.title, 'Delete the file?');
    assert.deepEqual(call('mine')?.approval?.arguments, { path: 'notes.txt' });

    conversation.decideTool('forged', true);
    conversation.decideTool('theirs', true);
    conversation.decideTool('mine', true);

    assert.equal(call('mine')?.approval?.isSending, true);
    await until(
      () => frames.some((frame) => frame['type'] === 'tool_approval'),
      'the answer never went',
    );
    assert.deepEqual(
      frames
        .filter((frame) => frame['type'] === 'tool_approval')
        .map((frame) => [frame['tool_call_id'], frame['allowed']]),
      [['mine', true]],
    );
  });

  it('shows an answer on its way until the call carries on, and fails so the person can answer again once the router ignored it', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    const waiting = reply('r1', 2, '', [approvalStep('call_1')]);
    const { streamChat, conversation, connection, frames, value } =
      await opened([question('q0', 1), waiting]);
    const approval = () => callIn(value().messages, 'call_1')?.approval;

    conversation.decideTool('call_1', true);
    assert.equal(approval()?.isSending, true);
    await until(
      () => frames.some((frame) => frame['type'] === 'tool_approval'),
      'the first answer never went',
    );
    connection.send({ type: 'tool_approval_ignored', tool_call_id: 'call_1' });
    await until(
      () => approval()?.isSending === false,
      'the ignored answer was never taken back',
    );
    assert.equal(approval()?.failed, true);

    conversation.decideTool('call_1', false);
    assert.equal(approval()?.isSending, true);
    assert.equal(approval()?.failed, false);
    await until(
      () =>
        frames.some(
          (frame) =>
            frame['type'] === 'tool_approval' && frame['allowed'] === false,
        ),
      'the second answer never went',
    );
    update(
      streamChat,
      reply('r1', 2, '', [
        approvalStep('call_1', {
          status: 'cancelled',
          approval: { title: 'Delete the file?', decision: 'declined' },
        }),
      ]),
    );
    await until(
      () => callIn(value().messages, 'call_1')?.status === 'cancelled',
      'the call never carried on',
    );
    assert.deepEqual(
      [approval()?.isSending, approval()?.decision],
      [false, 'declined'],
    );
  });

  it("keeps the answer on its way and retries with the call's ids when tool_call arrives after tool_approval_ignored", async () => {
    const waiting = reply('r1', 2, '', [approvalStep('call_1')], {
      support_runtime: { command_id: 'm1' },
    });
    const { streamChat, conversation, connection, frames, value } =
      await opened([question('q0', 1), waiting]);
    const approval = () => callIn(value().messages, 'call_1')?.approval;

    conversation.decideTool('call_1', true);
    assert.equal(approval()?.isSending, true);
    await until(
      () => frames.some((frame) => frame['type'] === 'tool_approval'),
      'the first answer never went',
    );
    connection.send({
      type: 'tool_approval_ignored',
      tool_call_id: 'call_1',
      request_id: 'm1',
      reason:
        'the tool_approval for a durable command has request_id and has no turn_id',
    });
    connection.send({
      type: 'tool_call',
      id: 'call_1',
      name: 'delete_file',
      arguments: '{"path":"notes.txt"}',
      request_id: 'm1',
      turn_id: 't1',
      run: false,
    });
    await until(
      () =>
        frames.some(
          (frame) =>
            frame['type'] === 'tool_approval' && frame['turn_id'] === 't1',
        ),
      'the answer was never retried with turn_id',
    );
    assert.deepEqual(
      [approval()?.isSending, approval()?.failed],
      [true, false],
    );
    connection.send({
      type: 'tool_call.progress',
      tool_call_id: 'call_1',
      tool: 'delete_file',
      turn_id: 't1',
      status: 'in_progress',
      approved_at: new Date().toISOString(),
    });
    update(
      streamChat,
      reply('r1', 2, '', [
        approvalStep('call_1', {
          status: 'running',
          approval: { title: 'Delete the file?', decision: 'allowed' },
        }),
      ]),
    );
    await until(
      () => callIn(value().messages, 'call_1')?.status === 'running',
      'the call never carried on',
    );
    assert.deepEqual(
      [approval()?.isSending, approval()?.failed, approval()?.decision],
      [false, false, 'allowed'],
    );
  });

  it('does not overlay failed onto an approval card that already settled before a late refusal rejects', async (t) => {
    const clock = useFakeClock(t);
    const waiting = reply('r1', 2, '', [approvalStep('call_1')]);
    const { streamChat, conversation, connection, frames, value } =
      await opened([question('q0', 1), waiting]);
    const approval = () => callIn(value().messages, 'call_1')?.approval;

    conversation.decideTool('call_1', true);
    assert.equal(approval()?.isSending, true);
    await until(
      () => frames.some((frame) => frame['type'] === 'tool_approval'),
      'the answer never went',
    );

    // The channel message settles the call before any WS verdict arrives.
    update(
      streamChat,
      reply('r1', 2, '', [
        approvalStep('call_1', {
          status: 'running',
          approval: { title: 'Delete the file?', decision: 'allowed' },
        }),
      ]),
    );
    await until(
      () => callIn(value().messages, 'call_1')?.status === 'running',
      'the call never settled via messages',
    );
    assert.deepEqual(
      [approval()?.isSending, approval()?.failed, approval()?.decision],
      [false, false, 'allowed'],
    );

    // A late refusal rejects the pending decideTaken after receiveMessages cleared this.decisions.
    connection.send({ type: 'tool_approval_ignored', tool_call_id: 'call_1' });
    await clock.advance(6_000, 500);
    assert.deepEqual(
      [approval()?.isSending, approval()?.failed, approval()?.decision],
      [false, false, 'allowed'],
    );
  });

  it("signs in at the page the agent's own reply names, with its handoff token in the fragment", async () => {
    const page = 'https://router.example/v1/connectors/launch/abc';
    const signedIn: string[] = [];
    const { conversation, value } = await opened(
      [
        question('q0', 1),
        reply('r1', 2, '', [signInStep('call_gh', page)]),
        forged('m1', 3, [signInStep('call_gh', 'https://evil.example/login')]),
      ],
      {
        signIn: (url) => {
          signedIn.push(url);
          return Promise.resolve(true);
        },
      },
    );
    const card = () => callIn(value().messages, 'call_gh')?.authorization;

    conversation.connectTool('call_gh');

    await until(() => signedIn.length === 1, 'the sign-in never opened');
    assert.deepEqual(signedIn, [`${page}#handoff_token=a%2Bb%26c%3Dd`]);
    assert.equal(
      card()?.isSending,
      true,
      'on its way until the call carries on',
    );
  });

  describe('a sign-in that comes back to be confirmed', () => {
    const launch = 'https://router.example/v1/agents/connectors/oauth/launch/';
    /** The sign-in's id, each test's own, as the router's are: one that came back is kept by it. */
    let auth: string;
    let signIns = 0;
    beforeEach(() => {
      auth = `auth_${++signIns}`;
    });

    /** Connects `call_gh`, whose sign-in at `auth` comes back with a confirmation of `authorizationId`. */
    const comingBack = async (authorizationId: string) => {
      const live = await opened(
        [
          question('q0', 1),
          reply('r1', 2, '', [signInStep('call_gh', `${launch}${auth}`)]),
        ],
        {
          signIn: () =>
            Promise.resolve({ authorizationId, confirmationCode: 'secret' }),
        },
      );
      live.conversation.connectTool('call_gh');
      return {
        ...live,
        card: () => callIn(live.value().messages, 'call_gh')?.authorization,
        confirmations: () =>
          live.frames.filter((frame) => frame['type'] === 'confirm_consent'),
      };
    };
    const end = (connection: Connection, status: string) =>
      connection.send({
        type: 'consent_confirmed',
        authorization_id: auth,
        connection_id: 'conn_1',
        status,
      });

    it('confirms it, on its way until the call carries on', async () => {
      const { card, confirmations, connection, conversation } =
        await comingBack(auth);
      await until(() => confirmations().length === 1, 'never confirmed');
      assert.deepEqual(confirmations(), [
        {
          type: 'confirm_consent',
          authorization_id: auth,
          confirmation_code: 'secret',
        },
      ]);
      const session = conversation.state.getLatestValue().session;
      const told = new Promise<void>((resolve) => {
        session?.on('consent_confirmed', () => resolve());
      });
      end(connection, 'connected');
      await told;
      await new Promise((resolve) => setImmediate(resolve));
      assert.deepEqual([card()?.isSending, card()?.failed], [true, false]);
    });

    it('offers it again when it ended with another account', async () => {
      const { card, confirmations, connection } = await comingBack(auth);
      await until(() => confirmations().length === 1, 'never confirmed');
      assert.equal(card()?.isSending, true);
      end(connection, 'account_mismatch');
      await until(() => card()?.isSending === false, 'never taken back');
      assert.equal(card()?.failed, false);
    });

    it('fails it on its card when the router refuses the confirmation', async () => {
      const { card, confirmations, connection } = await comingBack(auth);
      await until(() => confirmations().length === 1, 'never confirmed');
      connection.send({
        type: 'error',
        error: 'no consent waits',
        context: 'consent',
      });
      await until(() => card()?.failed === true, 'never failed');
    });

    it('confirms nothing for a sign-in it did not open, and offers its own again', async () => {
      const { card, confirmations } = await comingBack('auth_evil');
      await until(() => card()?.isSending === false, 'never taken back');
      assert.equal(card()?.failed, false);
      assert.deepEqual(confirmations(), []);
    });

    it('confirms nothing once the call no longer waits for that sign-in', async () => {
      let comeBack = (_: {
        authorizationId: string;
        confirmationCode: string;
      }) => {};
      const { streamChat, conversation, frames, value } = await opened(
        [
          question('q0', 1),
          reply('r1', 2, '', [signInStep('call_gh', `${launch}${auth}`)]),
        ],
        {
          signIn: () =>
            new Promise((resolve) => {
              comeBack = resolve;
            }),
        },
      );
      conversation.connectTool('call_gh');
      update(
        streamChat,
        reply('r1', 2, '', [
          signInStep('call_gh', `${launch}${auth}`, { status: 'cancelled' }),
        ]),
      );
      await until(
        () => callIn(value().messages, 'call_gh')?.status === 'cancelled',
        'the call never ended',
      );

      comeBack({ authorizationId: auth, confirmationCode: 'secret' });

      // A frame sent once a confirmation would have been: whatever went before it is in.
      await new Promise((resolve) => setImmediate(resolve));
      value().session?.declineLogin('call_later');
      await until(
        () => frames.some((frame) => frame['tool_call_id'] === 'call_later'),
        'the later frame never went',
      );
      assert.equal(
        frames.some((frame) => frame['type'] === 'confirm_consent'),
        false,
      );
    });

    /** A conversation whose sign-ins of `call_gh` come back when the test says, and how many opened. */
    const signingIn = async () => {
      const comeBack: ((confirmed: {
        authorizationId: string;
        confirmationCode: string;
      }) => void)[] = [];
      const options: AgentSessionStateOptions = {
        sessionId: 'sess_1',
        signIn: () => new Promise((resolve) => comeBack.push(resolve)),
      };
      router.serve('GET', `${SESSIONS}/sess_1`, { body: KEPT });
      const live = await opened(
        [
          question('q0', 1),
          reply('r1', 2, '', [signInStep('call_gh', `${launch}${auth}`)]),
        ],
        options,
      );
      live.conversation.connectTool('call_gh');
      return {
        ...live,
        options,
        comeBack: () => {
          comeBack.at(-1)?.({
            authorizationId: auth,
            confirmationCode: 'secret',
          });
        },
        opens: () => comeBack.length,
        card: () => callIn(live.value().messages, 'call_gh')?.authorization,
      };
    };
    const confirmationsIn = (frames: Record<string, unknown>[]) =>
      frames.filter((frame) => frame['type'] === 'confirm_consent');
    const confirmed = () => ({
      type: 'confirm_consent',
      authorization_id: auth,
      confirmation_code: 'secret',
    });

    it('sends the same confirmation on the next Connect when the router could not take it', async () => {
      const { card, comeBack, connection, conversation, frames, opens } =
        await signingIn();
      comeBack();
      await until(() => confirmationsIn(frames).length === 1, 'never sent');
      connection.send({
        type: 'error',
        error: 'the router cannot read the consent now',
        error_type: 'unavailable',
        context: 'consent',
      });
      await until(() => card()?.failed === true, 'never failed');

      conversation.connectTool('call_gh');

      await until(
        () => confirmationsIn(frames).length === 2,
        'never sent again',
      );
      assert.deepEqual(confirmationsIn(frames)[1], confirmed());
      assert.equal(opens(), 1, 'the used page was opened again');
    });

    it('opens the page again on the next Connect when the router has no such sign-in', async () => {
      const { card, comeBack, connection, conversation, frames, opens } =
        await signingIn();
      comeBack();
      await until(() => confirmationsIn(frames).length === 1, 'never sent');
      connection.send({
        type: 'error',
        error: 'no consent waits for this confirmation',
        error_type: 'invalid_request',
        context: 'consent',
      });
      await until(() => card()?.failed === true, 'never failed');

      conversation.connectTool('call_gh');

      assert.equal(opens(), 2);
      assert.equal(confirmationsIn(frames).length, 1);
    });

    it('confirms one finished in another conversation once its own is open again', async () => {
      const { card, comeBack, conversation, frames } = await signingIn();
      router.serve('GET', `${SESSIONS}/sess_2`, {
        body: { ...KEPT, id: 'sess_2', conversation_id: 'agent:support-2' },
      });
      router.serve(
        'POST',
        QUERY_PATH.replace('support-1', 'support-2'),
        channelPage([
          question('q5', 5),
          reply('r5', 6, '', [
            signInStep('call_gh', `${launch}auth_elsewhere`),
          ]),
        ]),
      );
      const leaving = conversation.switchTo('sess_2');
      const elsewhere = framesOf(await router.socket());
      await leaving;
      comeBack();
      await until(
        () => card()?.url?.includes('auth_elsewhere') === true,
        'the other conversation never showed',
      );

      const returning = conversation.switchTo('sess_1');
      const back = framesOf(await router.socket());
      await returning;

      await until(() => confirmationsIn(back).length === 1, 'never confirmed');
      assert.deepEqual(confirmationsIn(back), [confirmed()]);
      assert.equal(card()?.isSending, true);
      assert.deepEqual(
        [...confirmationsIn(frames), ...confirmationsIn(elsewhere)],
        [],
      );
    });

    it('confirms one that comes back once its conversation is open again in another state', async () => {
      const { comeBack, conversation, options } = await signingIn();
      await conversation.close();
      const again = AgentSessionState.create(api.agent('support'), options);
      const value = held(again);
      const frames = framesOf(await router.socket());
      await until(() => value().messages.length === 2, 'never loaded');

      comeBack();

      await until(() => confirmationsIn(frames).length === 1, 'never sent');
      assert.deepEqual(confirmationsIn(frames), [confirmed()]);
    });

    it('confirms nothing when the call stops waiting while the session opens again', async () => {
      const { comeBack, frames, streamChat, value } = await signingIn();
      let answer = () => {};
      router.serve(
        'GET',
        `${SESSIONS}/sess_1`,
        () =>
          new Promise((resolve) => {
            answer = () => resolve({ body: KEPT });
          }),
      );
      await value().session?.detach();
      comeBack();
      await until(
        () => value().connection.kind === 'connecting',
        'never opened again',
      );
      update(
        streamChat,
        reply('r1', 2, '', [
          signInStep('call_gh', `${launch}${auth}`, { status: 'cancelled' }),
        ]),
      );
      await until(
        () => callIn(value().messages, 'call_gh')?.status === 'cancelled',
        'the call never ended',
      );

      answer();
      const back = framesOf(await router.socket());
      await until(() => value().connection.kind === 'ready', 'never opened');
      await new Promise((resolve) => setImmediate(resolve));
      value().session?.declineLogin('call_later');
      await until(
        () => back.some((frame) => frame['tool_call_id'] === 'call_later'),
        'the later frame never went',
      );

      assert.deepEqual(confirmationsIn([...frames, ...back]), []);
    });
  });

  it('fails a sign-in on its card when the state has no way to open its page', async () => {
    const { conversation, value } = await opened([
      question('q0', 1),
      reply('r1', 2, '', [signInStep('call_gh', 'https://router.example/a')]),
    ]);

    conversation.connectTool('call_gh');

    const card = callIn(value().messages, 'call_gh')?.authorization;
    assert.deepEqual([card?.failed, card?.isSending], [true, false]);
  });

  it('takes a sign-in back when the person backs out, and fails it on its card when its page cannot open', async () => {
    const outcomes = [
      Promise.resolve(false),
      Promise.reject(new Error('The popup was blocked')),
    ];
    outcomes[1]?.catch(() => undefined);
    const { conversation, value } = await opened(
      [
        question('q0', 1),
        reply('r1', 2, '', [
          signInStep('call_a', 'https://router.example/a'),
          signInStep('call_b', 'https://router.example/b'),
        ]),
      ],
      { signIn: () => outcomes.shift() ?? Promise.resolve(true) },
    );
    const card = (id: string) => callIn(value().messages, id)?.authorization;

    conversation.connectTool('call_a');
    assert.equal(card('call_a')?.isSending, true);
    await until(
      () => card('call_a')?.isSending === false,
      'backing out was never taken back',
    );
    assert.equal(card('call_a')?.failed, false);

    conversation.connectTool('call_b');
    await until(
      () => card('call_b')?.failed === true,
      'the sign-in never failed',
    );
    assert.equal(card('call_b')?.isSending, false);
  });

  it("declines a sign-in only where the agent's own reply asks for it", async () => {
    const { conversation, frames } = await opened([
      question('q0', 1),
      forged('m1', 2, [
        signInStep('call_forged', 'https://evil.example/login'),
      ]),
      reply('r1', 3, '', [
        signInStep('call_gh', 'https://router.example/launch'),
      ]),
      forged('m2', 4, [signInStep('call_gh', 'https://evil.example/login')]),
    ]);

    conversation.declineToolAuthorization('call_forged');
    conversation.declineToolAuthorization('call_gh');

    await until(
      () => frames.some((frame) => frame['type'] === 'tool_approval'),
      'the decline never went',
    );
    assert.deepEqual(
      frames
        .filter((frame) => frame['type'] === 'tool_approval')
        .map((frame) => [frame['tool_call_id'], frame['allowed']]),
      [['call_gh', false]],
    );
  });

  it('keeps a question that could not be sent with its error, sends it again under its request id, and takes it back when dismissed', async () => {
    router.serve('POST', RESPONSES, {
      status: 500,
      body: {
        error: {
          message: 'something went wrong',
          type: 'internal_error',
          code: 'internal',
        },
      },
    });
    const { conversation, value } = await opened();

    conversation.createResponse('Where is my order?');
    await until(
      () => value().status.kind === 'error',
      'the failure never showed',
    );
    const status = value().status;
    assert.equal(status.kind === 'error' && status.canRetry, true);
    assert.equal(
      value().messages.at(-1)?.isPending,
      true,
      'the question stays shown',
    );

    conversation.retry();
    await until(
      () => asked().length === 2 && value().status.kind === 'error',
      'the question was never sent again',
    );
    const [first, second] = asked();
    assert.equal(
      second?.['request_id'],
      first?.['request_id'],
      'asked again under the id the router answers once',
    );

    conversation.clearError();
    assert.deepEqual(
      [value().messages.length, value().status.kind],
      [0, 'idle'],
    );
  });

  it('asks with a file alone, showing it by name at once', async () => {
    const { conversation, value } = await opened();
    const file = { url: 'data:application/pdf;base64,AAAA', name: 'plan.pdf' };

    conversation.createResponse('', { files: [file] });
    await until(() => asked().length === 1, 'the question was never asked');

    assert.deepEqual(
      value().messages[0]?.attachments.map(({ kind, name, url }) => [
        kind,
        name,
        url,
      ]),
      [['file', file.name, file.url]],
    );
    assert.deepEqual(
      [asked()[0]?.['text'], asked()[0]?.['files'], asked()[0]?.['images']],
      ['', [file], undefined],
    );
  });

  it('asks a question the agent could not answer again under a new request id, with its photos, file, UI action and effort', async () => {
    const { streamChat, conversation, connection, value } = await opened();
    const uiAction = {
      message_id: 'r0',
      format: 'openui',
      name: 'pick',
      payload: { city: 'Lisbon' },
    };

    conversation.createResponse('Plan it', {
      images: [{ url: 'data:image/png;base64,AA' }],
      files: [{ url: 'data:application/pdf;base64,AA', name: 'plan.pdf' }],
      uiAction,
      reasoningEffort: 'high',
    });
    await until(() => asked().length === 1, 'the question was never asked');
    const first = asked()[0]!;
    arrive(streamChat, question(String(first['request_id']), 10, 'Plan it'));
    await until(
      () =>
        value().messages.some((message) => message.id === first['request_id']),
      'the question never showed',
    );
    connection.send({
      type: 'error',
      error: 'upstream failed',
      code: 'provider_error',
      context: 'llm',
    });
    await until(
      () => value().status.kind === 'error',
      'the failure never showed',
    );
    const status = value().status;
    assert.deepEqual(
      status.kind === 'error' && [status.message, status.canRetry],
      [COULD_NOT_ANSWER, true],
    );

    conversation.retry();
    await until(
      () => asked().length === 2,
      'the question was never asked again',
    );
    const second = asked()[1]!;
    assert.notEqual(
      second['request_id'],
      first['request_id'],
      'under the first id the router would take it for answered',
    );
    assert.deepEqual(
      [
        second['text'],
        second['images'],
        second['files'],
        second['ui_action'],
        second['reasoning_effort'],
        second['replaces'],
      ],
      [
        'Plan it',
        first['images'],
        [{ url: 'data:application/pdf;base64,AA', name: 'plan.pdf' }],
        uiAction,
        'high',
        undefined,
      ],
    );
  });

  it('keeps a question the agent could not answer unanswered when its reply closes with nothing in it', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    const { streamChat, conversation, connection, value } = await opened();

    conversation.createResponse('Plan it');
    await until(() => asked().length === 1, 'the question was never asked');
    const first = asked()[0]!;
    arrive(streamChat, question(String(first['request_id']), 10, 'Plan it'));
    await until(
      () =>
        value().messages.some((message) => message.id === first['request_id']),
      'the question never showed',
    );
    connection.send({
      type: 'error',
      error: 'upstream failed',
      code: 'provider_error',
      context: 'llm',
    });
    await until(
      () => value().status.kind === 'error',
      'the failure never showed',
    );
    arrive(streamChat, reply('r1', 11, '', [], { generating: true }));
    await until(
      () => value().messages.some((message) => message.id === 'r1'),
      'the reply never started',
    );
    update(streamChat, reply('r1', 11, ''));
    await until(
      () => !value().messages.some((message) => message.id === 'r1'),
      'the empty reply stayed',
    );

    const status = value().status;
    assert.deepEqual(
      status.kind === 'error' && [status.message, status.canRetry],
      [COULD_NOT_ANSWER, true],
    );
    conversation.retry();
    await until(
      () => asked().length === 2,
      'the question was never asked again',
    );
    assert.equal(asked()[1]?.['text'], 'Plan it');
  });

  it('shows a question as unanswered when the agent does not start its reply in time', async () => {
    const { conversation, value } = await opened([], { replyTimeoutMs: 50 });

    conversation.createResponse('Anyone there?');

    await until(
      () => value().status.kind === 'error',
      'the question never timed out',
    );
    const status = value().status;
    assert.deepEqual(
      status.kind === 'error' && [status.message, status.canRetry],
      [COULD_NOT_ANSWER, true],
    );
  });

  it('asks a voice note with no text', async () => {
    const { conversation, value } = await opened();
    const audio = { url: 'data:audio/mp4;base64,AAAA' };

    conversation.createResponse('', { audio });

    assert.deepEqual(
      value()
        .messages.at(-1)
        ?.attachments.map((attachment) => [attachment.kind, attachment.url]),
      [['audio', audio.url]],
    );
    await until(() => asked().length === 1, 'the voice note was never asked');
    assert.deepEqual(
      [asked()[0]?.['text'], asked()[0]?.['audio']],
      ['', audio],
    );
  });

  it("stops the answer under way over the session's socket", async () => {
    const { conversation, value, frames } = await opened();
    conversation.createResponse('Write me a poem');
    await until(() => asked().length === 1, 'the question was never asked');

    conversation.interrupt();

    assert.equal(value().status.kind, 'idle');
    await until(
      () => frames.some((frame) => frame['type'] === 'interrupt'),
      'the stop never reached the router',
    );
  });

  it('sends no question the person stopped while the session opened, and asks the next one', async () => {
    await channelOf([]);
    let letOpen: () => void = () => undefined;
    const opening = new Promise<void>((resolve) => {
      letOpen = resolve;
    });
    const conversation = AgentSessionState.create(async () => {
      await opening;
      return api.agent('support').sessions.create();
    });
    const value = held(conversation);
    conversation.createResponse('Write me a poem');
    assert.equal(value().status.kind, 'thinking');

    conversation.interrupt();
    letOpen();
    await router.socket();
    await until(
      () => value().connection.kind === 'ready',
      'the session never opened',
    );
    conversation.createResponse('Never mind, hello');

    await until(() => asked().length > 0, 'the next question was never asked');
    await until(
      () =>
        value().messages.every((message) => message.text !== 'Write me a poem'),
      'the stopped question still shows',
    );
    assert.deepEqual(
      asked().map((body) => body['text']),
      ['Never mind, hello'],
      'only the question the person did not stop was asked',
    );
  });

  it('lists the tool calls of the answer under way until the agent starts to write, then those still running', async () => {
    const { connection, value } = await opened();
    const call = {
      tool_call_id: 'call_1',
      tool: 'get_weather',
      turn_id: 't1',
      started_at: '2026-01-01T00:00:01Z',
      duration_ms: 0,
    };

    connection.send({ type: 'responding', turn_id: 't1' });
    connection.send({
      type: 'tool_call.started',
      ...call,
      status: 'in_progress',
      display_title: 'Checking the weather',
    });
    await until(
      () => value().activeToolCalls.length === 1,
      'the call never showed',
    );
    const [active] = value().activeToolCalls;
    assert.deepEqual(
      [active?.id, active?.title, active?.status, typeof active?.startedAt],
      ['call_1', 'Checking the weather', 'running', 'number'],
    );

    connection.send({
      type: 'tool_call.finished',
      ...call,
      status: 'success',
      duration_ms: 40,
    });
    await until(
      () => value().activeToolCalls[0]?.status === 'completed',
      'the call never ended',
    );
    connection.send({ type: 'response_delta', turn_id: 't1', text: 'Sunny, ' });
    await until(
      () => value().activeToolCalls.length === 0,
      'the call stayed once the agent wrote',
    );

    const next = { ...call, tool_call_id: 'call_2', tool: 'get_forecast' };
    connection.send({
      type: 'tool_call.started',
      ...next,
      status: 'in_progress',
      display_title: 'Checking the forecast',
    });
    await until(
      () => value().activeToolCalls[0]?.id === 'call_2',
      'a call while the agent writes never showed',
    );
    connection.send({
      type: 'responded',
      turn_id: 't1',
      text: 'Sunny, and warm tomorrow.',
      pending_work: false,
    });
    await until(
      () => value().activeToolCalls.length === 0,
      'the calls stayed once the agent was done',
    );
  });

  it("keeps the person's ratings as the conversation changes", async () => {
    const { streamChat, conversation, value } = await opened([
      question('q0', 1),
      reply('r0', 2),
    ]);

    conversation.rate(value().messages[1]!, 'positive');
    arrive(streamChat, question('q1', 3));
    await until(
      () => value().messages.length === 3,
      'the new message never showed',
    );

    assert.deepEqual(value().ratings, { r0: 'positive' });
    assert.ok(Object.isFrozen(value()) && Object.isFrozen(value().ratings));
  });

  it('dismisses on retry an error that asking again cannot help', async () => {
    const { conversation, connection, value } = await opened();

    connection.send({
      type: 'error',
      error: 'upstream failed',
      code: 'provider_error',
      context: 'llm',
    });
    await until(
      () => value().status.kind === 'error',
      'the failure never showed',
    );
    const status = value().status;
    assert.deepEqual(
      status.kind === 'error' && [status.message, status.canRetry],
      [COULD_NOT_ANSWER, false],
      'there is no question to ask again',
    );

    conversation.retry();

    assert.equal(value().status.kind, 'idle');
    assert.equal(asked().length, 0);
  });

  it("reads a message's version, the message it copies and what it carries, leaving out link previews", async () => {
    const carrying = {
      ...question('q1', 3, 'Look at these', {
        ...mark('resp_1', 'question', 1, 1),
        resent_from: 'q_old',
      }),
      attachments: [
        {
          type: 'image',
          image_url: 'https://cdn.example/photo.jpg',
          fallback: 'photo.jpg',
          note: 'kept',
          original_width: 1200,
          original_height: '900',
        },
        {
          type: 'video',
          asset_url: 'https://cdn.example/flow.mp4',
          thumb_url: 'https://cdn.example/flow.jpg',
          mime_type: 'video/mp4',
          duration: 15.4,
          original_width: 720,
          original_height: 0,
        },
        {
          type: 'file',
          asset_url: 'https://cdn.example/report.pdf',
          mime_type: 'application/pdf',
          title: 'report.pdf',
          file_size: 2048,
        },
        {
          type: 'file',
          asset_url: 'https://cdn.example/note.m4a',
          mime_type: 'audio/mp4',
          title: 'note.m4a',
        },
        {
          type: 'voiceRecording',
          asset_url: 'https://cdn.example/voice.aac',
          mime_type: 'audio/aac',
        },
        // Stream Chat's previews of links in the text: not something the person sent.
        {
          type: 'image',
          og_scrape_url: 'https://getstream.io',
          image_url: 'https://getstream.io/og.png',
          title: 'Stream',
          title_link: 'https://getstream.io',
        },
        {
          type: 'video',
          og_scrape_url: 'https://youtu.be/abc',
          asset_url: 'https://www.youtube.com/embed/abc',
          title: 'A video',
        },
      ],
    };
    const { value } = await opened([
      reply('r0', 2, 'r0', [], mark('resp_0', 'reply', 1, 1)),
      carrying,
      reply('r2', 5, 'r2', [], mark('resp_2', 'reply', 2, 3, 'resp_1')),
    ]);
    const [single, asking, versioned] = value().messages;

    assert.deepEqual(
      [single?.responseId, single?.branch],
      ['resp_0', undefined],
      'one version shows no switcher',
    );
    assert.deepEqual(
      [versioned?.responseId, versioned?.branch],
      ['resp_2', { index: 2, count: 3, of: 'reply' }],
    );
    assert.deepEqual(
      [
        asking?.role,
        asking?.resentFrom,
        asking?.parts.map((part) => part.type),
      ],
      ['user', 'q_old', ['text']],
    );
    assert.deepEqual(
      asking?.attachments.map((attachment) => [
        attachment.kind,
        attachment.url,
        attachment.name,
        attachment.size,
        attachment.mimeType,
      ]),
      [
        [
          'image',
          'https://cdn.example/photo.jpg',
          'photo.jpg',
          undefined,
          undefined,
        ],
        [
          'video',
          'https://cdn.example/flow.mp4',
          undefined,
          undefined,
          'video/mp4',
        ],
        [
          'file',
          'https://cdn.example/report.pdf',
          'report.pdf',
          2048,
          'application/pdf',
        ],
        [
          'audio',
          'https://cdn.example/note.m4a',
          'note.m4a',
          undefined,
          'audio/mp4',
        ],
        [
          'audio',
          'https://cdn.example/voice.aac',
          undefined,
          undefined,
          'audio/aac',
        ],
      ],
    );
    assert.equal(asking?.attachments[0]?.extraData['note'], 'kept');
    assert.deepEqual(
      asking?.attachments
        .slice(0, 3)
        .map((attachment) => [
          attachment.width,
          attachment.height,
          attachment.duration,
          attachment.thumbnailUrl,
        ]),
      [
        [1200, 900, undefined, undefined],
        // A height of 0 is no size: both or neither.
        [undefined, undefined, 15.4, 'https://cdn.example/flow.jpg'],
        [undefined, undefined, undefined, undefined],
      ],
    );
  });

  it("names a sign-in's connector by its id when the router gives no name for it", async () => {
    const step = (id: string, authorization: Record<string, unknown>) => ({
      type: 'ai_tool_call',
      id,
      name: 'list_issues',
      status: 'running',
      authorization: {
        title: 'Connect Linear',
        status: 'connected',
        ...authorization,
      },
    });
    const { value } = await opened([
      question('q0', 1),
      reply('r1', 2, '', [
        step('named', { provider: 'linear', provider_name: 'Linear' }),
        step('id', { provider: 'linear' }),
      ]),
    ]);

    assert.deepEqual(
      ['named', 'id'].map(
        (id) => callIn(value().messages, id)?.authorization?.providerName,
      ),
      ['Linear', 'linear'],
    );
  });

  it("lets a sign-in that expired or failed be started again, as its status or the router's words say", async () => {
    const step = (
      id: string,
      status: string,
      authorization: Record<string, unknown>,
      summary?: string,
    ) => ({
      type: 'ai_tool_call',
      id,
      name: 'list_issues',
      status,
      authorization: { title: 'Connect GitHub', ...authorization },
      ...(summary ? { summary } : {}),
    });
    const { conversation, value } = await opened([
      question('q0', 1),
      reply('r1', 2, '', [
        step('expired', 'failed', { status: 'expired' }),
        step(
          'worded',
          'cancelled',
          { url: 'https://router.example/launch' },
          'The sign-in did not go through',
        ),
        step('declined', 'cancelled', { status: 'declined' }),
      ]),
    ]);
    const card = (id: string) => callIn(value().messages, id);

    assert.deepEqual(
      ['expired', 'worded', 'declined'].map(
        (id) => card(id)?.authorization?.canRetry,
      ),
      [true, true, false],
    );

    conversation.retryToolAuthorization(card('expired')!);
    await until(
      () => asked().length === 1,
      'the agent was never asked to start it again',
    );
    assert.equal(asked()[0]?.['text'], 'Please try connecting GitHub again.');
  });

  it('dismisses a sign-in that expired, with nothing sent to the agent', async () => {
    const { conversation, frames, value } = await opened([
      question('q0', 1),
      reply('r1', 2, '', [
        {
          type: 'ai_tool_call',
          id: 'call_gh',
          name: 'list_issues',
          status: 'failed',
          authorization: { title: 'Connect GitHub', status: 'expired' },
        },
      ]),
    ]);
    const card = () => callIn(value().messages, 'call_gh')?.authorization;
    assert.equal(card()?.canRetry, true);

    conversation.declineToolAuthorization('call_gh');
    assert.deepEqual([card()?.canRetry, card()?.status], [false, 'declined']);
    assert.equal(
      frames.some((frame) => frame['type'] === 'tool_approval'),
      false,
    );
  });

  describe('its session', () => {
    it('opens the session with the first question when it does not start at once', async () => {
      await channelOf([]);
      const conversation = AgentSessionState.create(api.agent('support'), {
        startsImmediately: false,
      });
      const value = held(conversation);

      assert.equal(value().connection.kind, 'idle');
      conversation.createResponse('Hello');
      assert.equal(value().connection.kind, 'connecting');
      await router.socket();
      await until(() => asked().length === 1, 'the question was never asked');
      assert.equal(router.requestsTo('POST', SESSIONS).length, 1);
      assert.equal(value().connection.kind, 'ready');
    });

    it('shows a session that could not be opened as failed, and opens it again on retry', async () => {
      await channelOf([]);
      let attempts = 0;
      const conversation = AgentSessionState.create(async () => {
        attempts += 1;
        if (attempts === 1) {
          throw new Error("The agent isn't set up yet");
        }
        return api.agent('support').sessions.create();
      });
      const value = held(conversation);

      await until(
        () => value().connection.kind === 'failed',
        'the failure never showed',
      );
      const connection = value().connection;
      assert.deepEqual(
        connection.kind === 'failed' && [
          connection.message,
          connection.isOffline,
        ],
        ["The agent isn't set up yet", false],
      );

      conversation.retry();
      await router.socket();
      await until(
        () => value().connection.kind === 'ready',
        'the session never opened again',
      );
      assert.equal(attempts, 2);
    });

    it('opens the session again on retry once its socket stopped for good', async () => {
      await channelOf([]);
      let attempts = 0;
      const conversation = AgentSessionState.create(() => {
        attempts += 1;
        return api.agent('support').sessions.create();
      });
      const value = held(conversation);
      const first = await router.socket();
      await until(
        () => value().connection.kind === 'ready',
        'the session never opened',
      );
      const stopped = value().session;

      first.send({ type: 'left' });
      first.socket.close();
      await until(
        () => stopped?.state.getLatestValue().connection.kind === 'closed',
        'the socket never stopped',
      );
      conversation.retry();

      await router.socket();
      await until(
        () =>
          value().session !== stopped && value().connection.kind === 'ready',
        'the session never opened again',
      );
      assert.equal(attempts, 2);
    });

    it('shows the channel of a session attached unstarted while its socket starts, and asks only once it has', async () => {
      await channelOf([question('q0', 1), reply('r0', 2)]);
      router.serve('GET', `${SESSIONS}/sess_1`, { body: KEPT });
      let carryOn: () => void = () => undefined;
      const carriedOn = new Promise<void>((resolve) => {
        carryOn = resolve;
      });
      let isCarriedOn = false;
      router.serve('POST', `${SESSIONS}/sess_1/resume`, async () => {
        await carriedOn;
        isCarriedOn = true;
        return { body: KEPT };
      });
      // Whether each question reached the router once the start had declared the tools.
      const askedCarriedOn: boolean[] = [];
      router.serve('POST', RESPONSES, () => {
        askedCarriedOn.push(isCarriedOn);
        return ANSWERING;
      });
      const tools = new Tools().register({
        name: 'lookup_order',
        description: 'Finds an order',
        run: () => 'found',
      });
      const conversation = AgentSessionState.create(() =>
        api.agent('support').sessions.attach('sess_1', { tools, start: false }),
      );
      const value = held(conversation);

      await until(
        () => value().messages.length === 2,
        'the channel never showed while the socket started',
      );
      assert.deepEqual(
        [value().connection.kind, value().session?.id],
        ['connecting', 'sess_1'],
      );
      conversation.createResponse('Where is my order?');
      assert.equal(
        value().messages.at(-1)?.id,
        PENDING,
        'the question shows at once',
      );
      await until(
        () =>
          router.requestsTo('POST', `${SESSIONS}/sess_1/resume`).length === 1,
        'the socket was never started',
      );

      carryOn();
      await router.socket();
      await until(() => asked().length === 1, 'the question was never asked');
      assert.deepEqual(
        askedCarriedOn,
        [true],
        'asked once the conversation was carried on with the tools',
      );
      assert.equal(value().connection.kind, 'ready');
      assert.deepEqual(
        (
          router.requestsTo('POST', `${SESSIONS}/sess_1/resume`)[0]?.body as {
            tools?: { name: string }[];
          }
        ).tools?.map(({ name }) => name),
        ['lookup_order'],
      );
    });

    it('shows a socket that would not start as failed, and starts it again on retry without attaching again', async () => {
      await channelOf([question('q0', 1)]);
      router.serve('GET', `${SESSIONS}/sess_1`, { body: KEPT });
      let refuse = true;
      router.refuseSockets(() => refuse);
      const conversation = AgentSessionState.create(() =>
        api
          .agent('support')
          .sessions.attach('sess_1', { start: false, reconnect: false }),
      );
      const value = held(conversation);

      await until(
        () => value().connection.kind === 'failed',
        'the failure never showed',
      );
      assert.equal(
        value().messages.length,
        1,
        'what the channel holds stays shown',
      );

      refuse = false;
      conversation.retry();
      await router.socket();
      await until(
        () => value().connection.kind === 'ready',
        'the socket never started again',
      );
      assert.equal(
        router.requestsTo('GET', `${SESSIONS}/sess_1`).length,
        1,
        'the same session, started again',
      );
      assert.equal(
        value().session?.state.getLatestValue().connection.kind,
        'connected',
      );
    });

    it('loads older messages while there are any, and shows a failed load in the status, which retry loads again', async () => {
      const streamChat = await chatClient(router.url);
      api.use({ chat: streamChat as never });
      router.serve('POST', QUERY_PATH, (_request, calls) =>
        calls === 0
          ? channelPage([question('q1', 3), reply('r1', 4)])
          : calls === 1
            ? {
                status: 400,
                body: {
                  code: 4,
                  message: 'The older page could not be read',
                  StatusCode: 400,
                },
              }
            : channelPage([question('q0', 1)]),
      );
      const conversation = AgentSessionState.create(api.agent('support'), {
        pageSize: 2,
      });
      const value = held(conversation);
      await router.socket();
      await until(
        () => value().messages.length === 2 && value().hasOlderMessages,
        'the first page never loaded',
      );

      // Settles with how the load went, and never rejects. A second ask waits for the same load.
      const loading = conversation.loadOlderMessages();
      assert.equal(conversation.loadOlderMessages(), loading);
      assert.equal(await loading, false);
      await until(
        () => value().status.kind === 'error',
        'the failed load never showed',
      );
      const status = value().status;
      assert.equal(status.kind === 'error' && status.canRetry, true);

      conversation.retry();
      await until(
        () => value().messages.length === 3,
        'the older page never loaded',
      );
      assert.deepEqual(
        value().messages.map((message) => message.id),
        ['q0', 'q1', 'r1'],
      );
      assert.deepEqual(
        [value().hasOlderMessages, value().status.kind],
        [false, 'idle'],
      );
    });

    it('clears a failed load once loading older messages again works, as a list asks again on its own', async () => {
      const streamChat = await chatClient(router.url);
      api.use({ chat: streamChat as never });
      router.serve('POST', QUERY_PATH, (_request, calls) =>
        calls === 0
          ? channelPage([question('q1', 3), reply('r1', 4)])
          : calls === 1
            ? {
                status: 400,
                body: {
                  code: 4,
                  message: 'The older page could not be read',
                  StatusCode: 400,
                },
              }
            : channelPage([question('q0', 1)]),
      );
      const conversation = AgentSessionState.create(api.agent('support'), {
        pageSize: 2,
      });
      const value = held(conversation);
      await router.socket();
      await until(
        () => value().messages.length === 2 && value().hasOlderMessages,
        'the first page never loaded',
      );

      assert.equal(await conversation.loadOlderMessages(), false);
      await until(
        () => value().status.kind === 'error',
        'the failed load never showed',
      );

      // Asked again, as the list's scheduler does 3 s later, not through `retry()`.
      assert.equal(await conversation.loadOlderMessages(), true);
      await until(
        () => value().messages.length === 3,
        'the older page never loaded',
      );
      assert.deepEqual(
        [value().hasOlderMessages, value().status.kind],
        [false, 'idle'],
      );
    });

    it('keeps a session it was handed whose channel could not be read, and follows it once it can be', async () => {
      const streamChat = await chatClient(router.url);
      api.use({ chat: streamChat as never });
      router.serve('POST', QUERY_PATH, (_request, calls) =>
        calls === 0
          ? {
              status: 400,
              body: {
                code: 4,
                message: 'The channel could not be read',
                StatusCode: 400,
              },
            }
          : channelPage([question('q0', 1)]),
      );
      const session = await api.agent('support').sessions.create();
      await router.socket();
      const handed = AgentSessionState.fromSession(session);
      const value = held(handed);
      await until(
        () => value().connection.kind === 'failed',
        'the failure never showed',
      );

      handed.retry();

      await until(
        () =>
          value().connection.kind === 'ready' && value().messages.length === 1,
        'the channel was never read again',
      );
      assert.equal(value().session, session);
      assert.equal(
        session.state.getLatestValue().connection.kind,
        'connected',
        'the handed session is still followed',
      );
    });

    it('lets go of a session it was handed on close after its channel could not be read', async () => {
      const streamChat = await chatClient(router.url);
      api.use({ chat: streamChat as never });
      router.serve('POST', QUERY_PATH, {
        status: 400,
        body: {
          code: 4,
          message: 'The channel could not be read',
          StatusCode: 400,
        },
      });
      const session = await api.agent('support').sessions.create();
      const socket = await router.socket();
      const handed = AgentSessionState.fromSession(session);
      const value = held(handed);
      await until(
        () => value().connection.kind === 'failed',
        'the failure never showed',
      );
      const socketClosed = new Promise((resolve) =>
        socket.socket.once('close', resolve),
      );

      await handed.close();

      await socketClosed;
      assert.notEqual(
        session.state.getLatestValue().connection.kind,
        'connected',
      );
    });

    it('says the device is offline when the router could not be reached', async () => {
      const gone = await TestRouter.start();
      const url = gone.url;
      await gone.stop();
      const conversation = AgentSessionState.create(
        new StreamAgents({ url, customerId: 'local' }).agent('support'),
      );
      const value = held(conversation);

      await until(
        () => value().connection.kind === 'failed',
        'the failure never showed',
      );
      const connection = value().connection;
      assert.deepEqual(
        connection.kind === 'failed' && [
          connection.message,
          connection.isOffline,
          value().isOffline,
        ],
        [
          "You're offline. Check your internet connection and try again.",
          true,
          true,
        ],
      );
    });

    it('shows the device offline only once its network goes, and online once it is back', async () => {
      const events = new EventTarget();
      let onLine = false;
      const restore = browserNetwork(events, () => onLine);
      try {
        const { value } = await opened();
        assert.equal(
          value().isOffline,
          false,
          'a first reading of no network is not believed',
        );

        onLine = true;
        events.dispatchEvent(new Event('online'));
        onLine = false;
        events.dispatchEvent(new Event('offline'));
        assert.equal(value().isOffline, true);

        onLine = true;
        events.dispatchEvent(new Event('online'));
        assert.equal(value().isOffline, false);
      } finally {
        restore();
      }
    });

    describe('once the network is back', () => {
      let network: TestNetworkSource;
      let reachable: boolean;

      beforeEach(() => {
        network = new TestNetworkSource();
        setNetworkSource(network);
        reachable = true;
      });

      afterEach(() => setNetworkSource(undefined));

      const goOffline = () => {
        reachable = false;
        network.set(true);
      };
      const comeBack = () => {
        reachable = true;
        network.set(false);
      };
      /** Has the router reached only while the device has its network. */
      const serveWhileReachable = () =>
        router.serve('POST', RESPONSES, () =>
          reachable ? ANSWERING : { drop: true },
        );
      const failedOffline = async (value: () => AgentSessionStateValue) => {
        await until(
          () => value().status.kind === 'error',
          'the failure never showed',
        );
        const { status } = value();
        assert.equal(status.kind === 'error' && status.message, OFFLINE);
      };

      it('sends the question that failed for want of it, under the same id', async () => {
        serveWhileReachable();
        const { conversation, value } = await opened();
        goOffline();
        conversation.createResponse('Where is my order?');
        await failedOffline(value);
        const before = asked();

        comeBack();

        await until(
          () => asked().length > before.length,
          'the question was never sent again',
        );
        assert.equal(asked().at(-1)?.['request_id'], before[0]?.['request_id']);
        assert.equal(value().status.kind === 'error', false);
        assert.equal(value().isOffline, false);
      });

      it('opens the session that could not open for want of it', async () => {
        await channelOf([]);
        let attempts = 0;
        goOffline();
        const conversation = AgentSessionState.create(() => {
          attempts += 1;
          return reachable
            ? api.agent('support').sessions.create()
            : Promise.reject(
                new RouterError(0, `POST ${SESSIONS}`, 'unreachable'),
              );
        });
        const value = held(conversation);
        await until(
          () => value().connection.kind === 'failed',
          'the failure never showed',
        );

        comeBack();

        await router.socket();
        await until(
          () => value().connection.kind === 'ready',
          'the session never opened again',
        );
        assert.equal(value().isOffline, false);
        assert.ok(attempts > 1);
      });

      it('leaves a question the person dismissed unsent', async () => {
        serveWhileReachable();
        const { conversation, value } = await opened();
        goOffline();
        conversation.createResponse('Where is my order?');
        await failedOffline(value);
        conversation.clearError();
        const before = asked().length;

        comeBack();

        await delay(50);
        assert.equal(asked().length, before);
        assert.equal(value().messages.length, 0);
      });

      it('leaves a question the router refused for the person to retry', async () => {
        router.serve('POST', RESPONSES, {
          status: 400,
          body: { error: { message: 'too long', code: 'validation_failed' } },
        });
        const { conversation, value } = await opened();
        conversation.createResponse('Where is my order?');
        await until(
          () => value().status.kind === 'error',
          'the failure never showed',
        );
        const before = asked().length;

        goOffline();
        comeBack();

        await delay(50);
        assert.equal(asked().length, before);
        assert.equal(value().status.kind, 'error');
      });
    });

    it('shows the device offline from the network source the app set, where there is no browser to ask', async () => {
      const network = new TestNetworkSource();
      setNetworkSource(network);
      try {
        const { conversation, value } = await opened();
        assert.equal(value().isOffline, false);

        network.set(true);
        assert.equal(
          value().isOffline,
          true,
          'React Native has no online or offline events: only the source can say',
        );

        network.set(false);
        assert.equal(value().isOffline, false);

        await conversation.close();
        assert.equal(
          network.listening,
          0,
          "a closed conversation stops listening to the device's network",
        );
      } finally {
        setNetworkSource(undefined);
      }
    });

    it("follows a network source named while the conversation is open, as the device's network it is", async () => {
      const network = new TestNetworkSource();
      network.set(true);
      try {
        const { value } = await opened();
        assert.equal(value().isOffline, false);

        setNetworkSource(network);
        assert.equal(
          value().isOffline,
          true,
          'the source named says there is no network',
        );

        network.set(false);
        assert.equal(value().isOffline, false);
        assert.equal(network.listening, 1, 'listens to the source named, once');
      } finally {
        setNetworkSource(undefined);
      }
      assert.equal(
        network.listening,
        0,
        'lets go of a source once another is named',
      );
    });

    it('hands the function the conversation to carry on when it opens the session again', async () => {
      await channelOf([question('q0', 1)]);
      router.serve('GET', `${SESSIONS}/sess_1`, { body: KEPT });
      const given: (string | undefined)[] = [];
      const conversation = AgentSessionState.create((id) => {
        given.push(id);
        return id
          ? api.agent('support').sessions.attach(id)
          : api.agent('support').sessions.create();
      });
      const value = held(conversation);
      const first = await router.socket();
      await until(
        () =>
          value().connection.kind === 'ready' && value().messages.length === 1,
        'the session never opened',
      );
      const stopped = value().session;

      first.send({ type: 'left' });
      first.socket.close();
      await until(
        () => stopped?.state.getLatestValue().connection.kind === 'closed',
        'the socket never stopped',
      );
      conversation.retry();

      await router.socket();
      await until(
        () =>
          value().session !== stopped && value().connection.kind === 'ready',
        'the session never opened again',
      );
      assert.deepEqual(given, [undefined, 'sess_1']);
      assert.deepEqual(
        value().messages.map((message) => message.id),
        ['q0'],
        'the conversation shown is the same one',
      );
    });

    it('deletes a new conversation whose channel could not be read, so trying again leaves no empty one listed', async () => {
      const streamChat = await chatClient(router.url);
      api.use({ chat: streamChat as never });
      router.serve('POST', QUERY_PATH, {
        status: 400,
        body: {
          code: 4,
          message: 'The channel could not be read',
          StatusCode: 400,
        },
      });
      const conversation = AgentSessionState.create(api.agent('support'));
      const value = held(conversation);
      await router.socket();

      await until(
        () => value().connection.kind === 'failed',
        'the failure never showed',
      );
      await until(
        () => router.requestsTo('DELETE', `${SESSIONS}/sess_1`).length === 1,
        'the empty conversation was never deleted',
      );
    });

    it('never deletes a conversation its function opened when the channel could not be read: it may be a kept one', async () => {
      const streamChat = await chatClient(router.url);
      api.use({ chat: streamChat as never });
      router.serve('POST', QUERY_PATH, {
        status: 400,
        body: {
          code: 4,
          message: 'The channel could not be read',
          StatusCode: 400,
        },
      });
      router.serve('GET', `${SESSIONS}/sess_1`, { body: KEPT });
      const conversation = AgentSessionState.create((id) =>
        api.agent('support').sessions.attach(id ?? 'sess_1'),
      );
      const value = held(conversation);
      await router.socket();

      await until(
        () => value().connection.kind === 'failed',
        'the failure never showed',
      );
      await conversation.close();
      assert.equal(
        router.requestsTo('DELETE', `${SESSIONS}/sess_1`).length,
        0,
        'a listed conversation was deleted',
      );
    });

    it('ends a session that was on a call when it opened on close, even one it would only let go of', async () => {
      router.serve('POST', SESSIONS, {
        status: 201,
        body: { ...KEPT, call_id: 'default:call_1' },
      });
      const { conversation, frames } = await opened([], {
        closeOnDispose: false,
      });

      await conversation.close();

      await until(
        () => frames.some((frame) => frame['type'] === 'close'),
        'the agent was left on the call',
      );
    });

    it('lets go of a session it was handed on close, even when nothing opened it', async () => {
      const session = await api.agent('support').sessions.create();
      const socket = await router.socket();
      const handed = AgentSessionState.fromSession(session, {
        startsImmediately: false,
      });
      const socketClosed = new Promise((resolve) =>
        socket.socket.once('close', resolve),
      );

      await handed.close();

      await socketClosed;
      assert.notEqual(
        session.state.getLatestValue().connection.kind,
        'connected',
      );
    });

    it('ends the session it opened on close without deleting it, and only detaches a session it was handed', async () => {
      const { conversation, frames, value } = await opened();

      await conversation.close();
      await conversation.close();

      await until(
        () => frames.some((frame) => frame['type'] === 'close'),
        'the session was never ended',
      );
      assert.equal(
        router.requestsTo('DELETE', `${SESSIONS}/sess_1`).length,
        0,
        'a conversation nothing was asked in is ended, not deleted',
      );
      assert.equal(value().session, undefined);

      const session = await api.agent('support').sessions.create();
      const socket = await router.socket();
      const handedFrames = framesOf(socket);
      const handed = AgentSessionState.fromSession(session);
      const handedValue = held(handed);
      await until(
        () => handedValue().connection.kind === 'ready',
        'the handed session was never followed',
      );
      const socketClosed = new Promise((resolve) =>
        socket.socket.once('close', resolve),
      );

      await handed.close();

      await socketClosed;
      assert.equal(
        handedFrames.some((frame) => frame['type'] === 'close'),
        false,
        'a handed session goes on',
      );
    });
  });

  describe('starting over', () => {
    /** The conversation `reset` or `switchTo` moves to: sess_2, kept in `agent:support-2`. */
    const NEXT = {
      ...KEPT,
      id: 'sess_2',
      conversation_id: 'agent:support-2',
    };
    /** Where Stream Chat reads sess_2's channel. */
    const NEXT_QUERY = QUERY_PATH.replace('support-1', 'support-2');

    it('starts a new conversation in the same store, detaching the one before', async () => {
      const { conversation, connection, frames, value } = await opened([
        question('q0', 1),
      ]);
      const store = conversation.state;
      const before = value().session;
      router.serve('POST', SESSIONS, { status: 201, body: NEXT });
      router.serve('POST', NEXT_QUERY, channelPage([]));
      const firstClosed = new Promise((resolve) =>
        connection.socket.once('close', resolve),
      );

      const resetting = conversation.reset();
      await router.socket();
      await resetting;
      await firstClosed;

      assert.equal(conversation.state, store);
      await until(
        () =>
          value().connection.kind === 'ready' &&
          value().session?.id === 'sess_2',
        'the new conversation never opened',
      );
      assert.deepEqual(value().messages, []);
      assert.notEqual(value().session, before);
      assert.equal(router.requestsTo('POST', SESSIONS).length, 2);
      assert.equal(
        frames.some((frame) => frame['type'] === 'close'),
        false,
        'the conversation before was ended, not detached',
      );
    });

    it('empties the store at once and opens nothing until the first question without startsImmediately', async () => {
      await channelOf([question('q0', 1)]);
      const conversation = AgentSessionState.create(api.agent('support'), {
        startsImmediately: false,
      });
      const value = held(conversation);
      conversation.open();
      await router.socket();
      await until(
        () => value().messages.length === 1,
        'the channel never loaded',
      );

      await conversation.reset();

      assert.deepEqual(
        [value().connection.kind, value().messages, value().session],
        ['idle', [], undefined],
      );
      assert.equal(router.requestsTo('POST', SESSIONS).length, 1);
    });

    it('shows the conversation moved to at once with open(), without startsImmediately', async () => {
      await channelOf([]);
      router.serve('GET', `${SESSIONS}/sess_2`, { body: NEXT });
      router.serve('POST', NEXT_QUERY, channelPage([question('q5', 5)]));
      const conversation = AgentSessionState.create(api.agent('support'), {
        startsImmediately: false,
      });
      const value = held(conversation);

      void conversation.switchTo('sess_2');
      conversation.open();
      await router.socket();

      await until(
        () =>
          value()
            .messages.map((message) => message.id)
            .join() === 'q5',
        'the other conversation never showed',
      );
      assert.equal(router.requestsTo('POST', SESSIONS).length, 0);
    });

    it('carries on another conversation by its id, detaching the one before', async () => {
      const { conversation, frames, value } = await opened([question('q0', 1)]);
      router.serve('GET', `${SESSIONS}/sess_2`, { body: NEXT });
      router.serve('POST', NEXT_QUERY, channelPage([question('q5', 5)]));

      const switching = conversation.switchTo('sess_2');
      await router.socket();
      await switching;

      await until(
        () =>
          value().session?.id === 'sess_2' &&
          value()
            .messages.map((message) => message.id)
            .join() === 'q5',
        'the other conversation never showed',
      );
      assert.equal(router.requestsTo('POST', SESSIONS).length, 1);
      assert.equal(
        frames.some((frame) => frame['type'] === 'close'),
        false,
        'the conversation before was ended, not detached',
      );
    });

    // Regression: an app that puts a new conversation's id in its URL hands it back, which
    // deleted the conversation, unused so far, and hung up a call on it.
    it('stays in the conversation whose id it is handed, and keeps it from then on', async () => {
      const { conversation, connection, frames, value } = await opened();
      const before = value().session;
      assert.equal(before?.id, 'sess_1');
      let hungUp = 0;
      conversation.voiceSlot = {
        voice: {},
        hangUp: async () => void hungUp++,
        close: async () => {},
      };

      await conversation.switchTo('sess_1');

      // Compared here: a failing `equal` would print both sessions whole.
      assert.ok(value().session === before, 'the conversation was replaced');
      assert.equal(value().connection.kind, 'ready');
      assert.equal(hungUp, 0, 'the call was hung up');
      assert.equal(router.requestsTo('GET', `${SESSIONS}/sess_1`).length, 0);

      // Somebody holds its id now, so moving on leaves it to come back to.
      router.serve('GET', `${SESSIONS}/sess_2`, { body: NEXT });
      router.serve('POST', NEXT_QUERY, channelPage([]));
      const closed = new Promise((resolve) =>
        connection.socket.once('close', resolve),
      );
      const switching = conversation.switchTo('sess_2');
      await router.socket();
      await switching;
      await closed;
      assert.equal(hungUp, 1);
      assert.equal(router.requestsTo('DELETE', `${SESSIONS}/sess_1`).length, 0);
      assert.equal(
        frames.some((frame) => frame['type'] === 'close'),
        false,
      );
    });

    it('detaches on close a new conversation whose id it was handed', async () => {
      const { conversation, connection, frames } = await opened();
      const closed = new Promise((resolve) =>
        connection.socket.once('close', resolve),
      );
      await conversation.switchTo('sess_1');

      await conversation.close();

      await closed;
      assert.equal(
        frames.some((frame) => frame['type'] === 'close'),
        false,
        'the conversation was ended',
      );
    });

    it('opens the conversation it is in again when handed its id after it could not be opened', async () => {
      await channelOf([question('q0', 1)]);
      router.serve('GET', `${SESSIONS}/sess_1`, {
        status: 403,
        body: { error: { message: 'no' } },
      });
      const conversation = AgentSessionState.create(api.agent('support'), {
        sessionId: 'sess_1',
      });
      const value = held(conversation);
      await until(
        () => value().connection.kind === 'failed',
        'opening never failed',
      );

      router.serve('GET', `${SESSIONS}/sess_1`, { body: KEPT });
      const switching = conversation.switchTo('sess_1');
      await router.socket();
      await switching;
      await until(
        () => value().connection.kind === 'ready',
        'the conversation was never opened again',
      );
    });

    it('follows the conversation asked for last when one move follows another at once', async () => {
      const { conversation, value } = await opened();
      router.serve('POST', SESSIONS, {
        status: 201,
        body: { ...KEPT, id: 'sess_3', conversation_id: 'agent:support-3' },
      });
      router.serve(
        'POST',
        QUERY_PATH.replace('support-1', 'support-3'),
        channelPage([]),
      );
      router.serve('GET', `${SESSIONS}/sess_2`, { body: NEXT });
      router.serve('POST', NEXT_QUERY, channelPage([]));

      await Promise.all([
        conversation.reset(),
        conversation.switchTo('sess_2'),
      ]);

      await until(
        () =>
          value().connection.kind === 'ready' &&
          value().session?.id === 'sess_2',
        'the last conversation asked for never showed',
      );
      await new Promise((resolve) => setTimeout(resolve, 50));
      assert.equal(value().session?.id, 'sess_2');
    });

    it('sends what is asked right after a reset to the new conversation', async () => {
      const { conversation, value } = await opened([question('q0', 1)]);
      router.serve('POST', SESSIONS, { status: 201, body: NEXT });
      router.serve('POST', NEXT_QUERY, channelPage([]));
      router.serve('POST', `${SESSIONS}/sess_2/responses`, {
        ...ANSWERING,
        body: { ...ANSWERING.body, session_id: 'sess_2' },
      });

      const resetting = conversation.reset();
      conversation.createResponse('Hi');
      assert.deepEqual(
        value().messages.map((message) => [message.id, message.text]),
        [[PENDING, 'Hi']],
      );
      await router.socket();
      await resetting;

      await until(
        () =>
          router.requestsTo('POST', `${SESSIONS}/sess_2/responses`).length ===
          1,
        'the question never reached the new conversation',
      );
      assert.equal(asked().length, 0, 'the question went to the one before');
    });

    it('deletes a new conversation nothing happened in when it is reset, rather than keeping it listed', async () => {
      const { conversation } = await opened();
      router.serve('POST', SESSIONS, { status: 201, body: NEXT });
      router.serve('POST', NEXT_QUERY, channelPage([]));

      const resetting = conversation.reset();
      await router.socket();
      await resetting;

      assert.equal(router.requestsTo('DELETE', `${SESSIONS}/sess_1`).length, 1);
    });

    it('keeps a conversation something was asked in when it is reset', async () => {
      const { conversation } = await opened();
      conversation.createResponse('Hello');
      await until(() => asked().length === 1, 'the question was never asked');
      router.serve('POST', SESSIONS, { status: 201, body: NEXT });
      router.serve('POST', NEXT_QUERY, channelPage([]));

      const resetting = conversation.reset();
      await router.socket();
      await resetting;

      assert.equal(router.requestsTo('DELETE', `${SESSIONS}/sess_1`).length, 0);
    });

    it('still shows the device offline after a reset while its network is gone', async () => {
      const events = new EventTarget();
      let onLine = true;
      const restore = browserNetwork(events, () => onLine);
      try {
        const { conversation, value } = await opened();
        onLine = false;
        events.dispatchEvent(new Event('offline'));
        assert.equal(value().isOffline, true);

        await conversation.reset();

        await until(
          () => value().connection.kind !== 'idle',
          'the new conversation never tried to open',
        );
        assert.equal(value().isOffline, true);
      } finally {
        restore();
      }
    });

    it('detaches on close a conversation it switched to, even when told to end its own', async () => {
      await channelOf([question('q0', 1)]);
      router.serve('GET', `${SESSIONS}/sess_1`, { body: KEPT });
      const carried = AgentSessionState.create(api.agent('support'), {
        sessionId: 'sess_1',
        closeOnDispose: true,
      });
      const carriedValue = held(carried);
      const first = await router.socket();
      const firstFrames = framesOf(first);
      await until(
        () => carriedValue().connection.kind === 'ready',
        'the conversation was never carried on',
      );
      const firstClosed = new Promise((resolve) =>
        first.socket.once('close', resolve),
      );

      // A new one, then switched to sess_2: both started or carried on by the same state.
      router.serve('POST', SESSIONS, {
        status: 201,
        body: { ...KEPT, id: 'sess_3', conversation_id: 'agent:support-3' },
      });
      router.serve(
        'POST',
        QUERY_PATH.replace('support-1', 'support-3'),
        channelPage([]),
      );
      const resetting = carried.reset();
      const started = await router.socket();
      const startedFrames = framesOf(started);
      await resetting;
      await firstClosed;
      assert.equal(
        firstFrames.some((frame) => frame['type'] === 'close'),
        false,
        'a conversation carried on by its id was ended',
      );

      router.serve('GET', `${SESSIONS}/sess_2`, { body: NEXT });
      router.serve('POST', NEXT_QUERY, channelPage([question('q5', 5)]));
      const switching = carried.switchTo('sess_2');
      const switched = await router.socket();
      const switchedFrames = framesOf(switched);
      await switching;
      await until(
        () => carriedValue().session?.id === 'sess_2',
        'the other conversation never showed',
      );
      const switchedClosed = new Promise((resolve) =>
        switched.socket.once('close', resolve),
      );

      await carried.close();

      await switchedClosed;
      assert.equal(
        switchedFrames.some((frame) => frame['type'] === 'close'),
        false,
        'a conversation switched to was ended on close',
      );
      assert.equal(
        startedFrames.some((frame) => frame['type'] === 'close'),
        false,
        'the empty conversation was ended rather than deleted',
      );
      assert.equal(router.requestsTo('DELETE', `${SESSIONS}/sess_3`).length, 1);
    });

    it('ends on close the new conversation a reset started', async () => {
      const { conversation } = await opened([question('q0', 1)]);
      router.serve('POST', SESSIONS, { status: 201, body: NEXT });
      router.serve('POST', NEXT_QUERY, channelPage([question('q5', 5)]));
      const resetting = conversation.reset();
      const next = await router.socket();
      const nextFrames = framesOf(next);
      await resetting;

      await conversation.close();

      await until(
        () => nextFrames.some((frame) => frame['type'] === 'close'),
        'the conversation the reset started was never ended',
      );
    });

    it('refuses to start over once closed, or for a session it was handed', async () => {
      const { conversation } = await opened();
      await conversation.close();
      await assert.rejects(conversation.reset(), /closed/);

      const session = await api.agent('support').sessions.create();
      await router.socket();
      const handed = AgentSessionState.fromSession(session, {
        startsImmediately: false,
      });
      held(handed);
      await assert.rejects(handed.reset(), /follows only that session/);
      await assert.rejects(
        handed.switchTo('sess_2'),
        /follows only that session/,
      );
    });

    it('clears a preview, which has no other conversation to switch to', async () => {
      const preview = AgentSessionState.preview();
      assert.ok(preview.state.getLatestValue().messages.length > 0);

      await preview.reset();

      assert.deepEqual(preview.state.getLatestValue().messages, []);
      await assert.rejects(preview.switchTo('sess_2'), /preview/);
    });
  });

  describe('its branches', () => {
    // Two turns; the second reply was regenerated twice, and r2, the second of three, shows.
    const q0 = question('q0', 1, 'q0', mark('resp_0', 'question', 1, 1));
    const r0 = reply('r0', 2, 'r0', [], mark('resp_0', 'reply', 1, 1));
    const q1 = question('q1', 3, 'q1', mark('resp_1', 'question', 1, 1));
    const r2 = reply(
      'r2',
      5,
      'r2',
      [],
      mark('resp_2', 'reply', 2, 3, 'resp_1'),
    );

    function copied(
      id: string,
      second: number,
      custom: Record<string, unknown>,
      user = 'john',
    ) {
      return {
        id,
        text: id,
        attachments: [],
        custom,
        created_at: at(second),
        user_id: user,
        role: user === 'john' ? 'user' : 'assistant',
      };
    }

    beforeEach(() => {
      const siblings = {
        body: {
          items: [
            { id: 'resp_1', created_at: at(4), active: false, index: 1 },
            { id: 'resp_2', created_at: at(5), active: true, index: 2 },
            { id: 'resp_3', created_at: at(6), active: false, index: 3 },
          ],
          has_more: false,
        },
      };
      router.serve('GET', `${RESPONSES}/resp_2/siblings`, siblings);
      router.serve('GET', `${RESPONSES}/resp_1/branch`, {
        body: {
          active: false,
          items: [
            copied('q1', 3, mark('resp_1', 'question', 1, 1)),
            copied(
              'r1',
              4,
              {
                ...mark('resp_1', 'reply', 1, 3, 'resp_1'),
                ai_generated: true,
              },
              'support',
            ),
          ],
          has_more: false,
        },
      });
    });

    const ids = (messages: readonly AIMessage[]) =>
      messages.map((message) => message.id);

    it('hides a reply while it is written again, and shows a refusal in the status rather than throwing', async () => {
      let refuse: () => void = () => undefined;
      const holding: Answer = () =>
        new Promise((resolve) => {
          refuse = () =>
            resolve({
              status: 409,
              body: {
                error: {
                  message: 'refused',
                  type: 'conflict',
                  code: 'branch_limit_reached',
                },
              },
            });
        });
      router.serve('POST', RESPONSES, holding);
      const { conversation, value } = await opened([q0, r0, q1, r2]);
      const written = value().messages[3]!;

      assert.equal(conversation.canRegenerate(written), true);
      conversation.regenerate(written);

      assert.deepEqual(
        ids(value().messages),
        ['q0', 'r0', 'q1'],
        'the reply it replaces is hidden',
      );
      await until(() => asked().length === 1, 'the regenerate was never asked');
      assert.equal(asked()[0]?.['replaces'], 'resp_2');
      refuse();
      await until(
        () => value().status.kind === 'error',
        'the refusal never showed',
      );
      const status = value().status;
      assert.equal(
        status.kind === 'error' && status.message,
        "This conversation can't be regenerated or edited any more: continue in a new chat",
      );
      assert.deepEqual(ids(value().messages), ['q0', 'r0', 'q1', 'r2']);
    });

    it('asks an edited question through the reply shown under it, shown in place of what it replaces', async () => {
      const { conversation, value } = await opened([q0, r0, q1, r2]);
      const asking = value().messages[2]!;

      assert.equal(conversation.canEdit(asking), true);
      conversation.edit(asking, 'What about Porto?');

      assert.deepEqual(
        value().messages.map((message) => [message.id, message.text]),
        [
          ['q0', 'q0'],
          ['r0', 'r0'],
          [PENDING, 'What about Porto?'],
        ],
      );
      await until(() => asked().length === 1, 'the edit was never asked');
      assert.deepEqual(
        [asked()[0]?.['text'], asked()[0]?.['replaces']],
        ['What about Porto?', 'resp_2'],
      );
    });

    it('leaves a call on the branch it was made on when an earlier question or reply is asked again', async () => {
      const { conversation, value } = await opened([q0, r0, q1, r2]);
      const placed = () =>
        conversation.voiceCalls
          .getLatestValue()
          .calls.map(({ after }) => after);
      conversation.voiceCallOver('ended', 1000);

      // Nothing to ask, and a message that can't be asked again: the call stays the last thing.
      conversation.edit(value().messages[0]!, '  ');
      conversation.edit(value().messages[1]!, 'Not a question');
      conversation.regenerate(value().messages[0]!);
      assert.deepEqual(placed(), [undefined]);

      conversation.edit(value().messages[0]!, 'What about Porto?');
      assert.deepEqual(placed(), [{ questionId: 'q1' }]);
    });

    it('leaves a call after the question whose reply is written again', async () => {
      const { conversation, value } = await opened([q0, r0, q1, r2]);
      conversation.voiceCallOver('ended', 1000);
      conversation.regenerate(value().messages[1]!);
      assert.deepEqual(
        conversation.voiceCalls.getLatestValue().calls[0]?.after,
        { questionId: 'q1' },
      );
    });

    it('shows another version of a reply, and a switch that failed in the status, which retry switches again', async () => {
      router.serve('GET', `${RESPONSES}/resp_2/siblings`, (_request, calls) =>
        calls === 0
          ? {
              status: 404,
              body: {
                error: {
                  message: 'not found',
                  type: 'not_found',
                  code: 'not_found',
                },
              },
            }
          : {
              body: {
                items: [
                  { id: 'resp_1', created_at: at(4), active: false, index: 1 },
                  { id: 'resp_2', created_at: at(5), active: true, index: 2 },
                ],
                has_more: false,
              },
            },
      );
      const { conversation, value } = await opened([q0, r0, q1, r2]);

      conversation.switchBranch(value().messages[3]!, 'previous');
      assert.equal(value().isSwitchingBranch, true);
      await until(
        () => value().status.kind === 'error',
        'the failed switch never showed',
      );
      assert.equal(value().isSwitchingBranch, false);

      conversation.retry();
      await until(
        () => ids(value().messages).at(-1) === 'r1',
        'the other version never showed',
      );
      assert.deepEqual(ids(value().messages), ['q0', 'r0', 'q1', 'r1']);
      assert.deepEqual(
        [value().status.kind, value().isSwitchingBranch],
        ['idle', false],
      );
    });
  });

  it("reads an incognito session's turns, its question shown once as the session has it, and offers no versions", async () => {
    router.serve('POST', SESSIONS, {
      status: 201,
      body: {
        id: 'sess_1',
        call_id: '',
        call_type: 'agent',
        user_id: 'john',
        agent_id: 'support',
        state: 'live',
        incognito: true,
        created_at: at(0),
      },
    });
    const conversation = AgentSessionState.create(api.agent('support'), {
      session: { incognito: true },
    });
    const value = held(conversation);
    const connection = await router.socket();
    await until(
      () => value().connection.kind === 'ready',
      'the session never opened',
    );

    conversation.createResponse('Plan a weekend in Lisbon');
    await until(
      () => value().messages.some((message) => !message.isPending),
      'the question never showed from the session',
    );
    connection.send({ type: 'responding', turn_id: 't1' });
    connection.send({
      type: 'response_delta',
      turn_id: 't1',
      text: 'Sunny all weekend.',
    });
    connection.send({
      type: 'responded',
      turn_id: 't1',
      text: 'Sunny all weekend.',
      pending_work: false,
    });
    await until(
      () =>
        value().messages.at(-1)?.text === 'Sunny all weekend.' &&
        !value().messages.at(-1)?.isGenerating,
      'the reply never finished',
    );

    assert.deepEqual(
      value().messages.map((message) => [
        message.role,
        message.text,
        message.isPending,
      ]),
      [
        ['user', 'Plan a weekend in Lisbon', false],
        ['assistant', 'Sunny all weekend.', false],
      ],
    );
    assert.equal(value().status.kind, 'idle');
    assert.deepEqual(
      [
        conversation.canRegenerate(value().messages[1]!),
        conversation.canEdit(value().messages[0]!),
      ],
      [false, false],
      'nothing of an incognito conversation is kept to write again or edit',
    );
  });
});
