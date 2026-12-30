import { StateStore } from '@stream-io/state-store';

import { EMPTY } from './live/constants.js';
import { LiveDriver } from './live/driver.js';
import { type LiveSource } from './live/types.js';
import type { AgentHandle } from '../resources/handle.js';
import type { AttachOptions } from '../session/types.js';
import type { Session } from '../session/session.js';
import { PREVIEW_MESSAGES, PreviewDriver, previewReply } from './preview.js';
import { IDLE, READY } from './statuses.js';
import type {
  AgentSessionPreviewOptions,
  AgentSessionResponseOptions,
  AgentSessionStateOptions,
  AgentSessionStateValue,
  AIMessage,
  AIToolCall,
  CreateAgentSession,
  Driver,
  MessageRating,
  VoiceCallOutcome,
  VoiceCallRecord,
  VoiceCallsValue,
} from './types.js';

const NO_VOICE_CALLS: VoiceCallsValue = Object.freeze({
  calls: Object.freeze([]),
  isLive: false,
});

/**
 * A conversation with an agent as a screen shows it: its messages, what the agent is doing,
 * whether the session is open and the device online, and the tool calls of the answer under way.
 * It opens the session itself and follows it: the Stream Chat channel the conversation is kept
 * in, or, for an incognito session, its socket. Import `@stream-io/stream-agents/chat` once.
 *
 * ```ts
 * const conversation = AgentSessionState.create(client.agent("support"), { tools });
 * const { messages, status } = conversation.state.getLatestValue();
 * conversation.createResponse("Where is my order?");
 * await conversation.close();
 * ```
 *
 * What the person asks shows at once, as a message of theirs (`isPending`), until the
 * conversation shows it. Every action answers at once and reports a failure through `status`,
 * `connection` or the tool call's card, never by throwing.
 */
export class AgentSessionState {
  /** Everything it shows, as one value. */
  readonly state: StateStore<AgentSessionStateValue>;
  /**
   * The voice calls made from this device in the conversation, once they are over: a line for each
   * in its messages, such as "Voice chat · 04:32". The router keeps no record of a call, so they
   * go as the conversation closes or moves to another.
   */
  readonly voiceCalls = new StateStore<VoiceCallsValue>(NO_VOICE_CALLS);
  private readonly driver: Driver;
  /**
   * @internal The voice that carries this conversation on over a call: hung up when it moves to
   * another conversation, and closed with it.
   */
  voiceSlot:
    | {
        readonly voice: object;
        readonly hangUp: () => Promise<void>;
        readonly close: () => Promise<void>;
      }
    | undefined;

  private constructor(
    state: StateStore<AgentSessionStateValue>,
    driver: (state: StateStore<AgentSessionStateValue>) => Driver,
  ) {
    this.state = state;
    this.driver = driver(state);
  }

  /**
   * Opens a session and follows its conversation: one `agent` creates, or attaches to
   * `options.sessionId`, or the session `createSession` makes, which `retry()` calls again when
   * it could not be opened or its socket stopped.
   */
  static create(
    agent: AgentHandle | CreateAgentSession,
    options: AgentSessionStateOptions = {},
  ): AgentSessionState {
    // A resumed session may be open on another screen or device. Cleaning up
    // this view (including a Strict Mode remount) must leave that session alive.
    const closeOnDispose =
      options.closeOnDispose ??
      (typeof agent === 'function' || !options.sessionId);
    if (typeof agent === 'function') {
      return AgentSessionState.live(
        { open: (id) => agent(id), sessionId: undefined, closeOnDispose },
        options,
      );
    }
    const tools = options.tools ? { tools: options.tools } : {};
    return AgentSessionState.live(
      {
        // As `useAgentConversation` opens it: carried on by its id, which a session that dropped
        // is carried on by too, or created.
        open: (id) =>
          id
            ? agent.sessions.attach(id, {
                ...attachOptionsOf(options.session),
                ...tools,
              })
            : agent.sessions.create({ ...options.session, ...tools }),
        sessionId: options.sessionId,
        closeOnDispose,
        createsSession: true,
      },
      options,
    );
  }

  /** Follows `session`, already open. `close()` detaches it unless `closeOnDispose` says otherwise. */
  static fromSession(
    session: Session,
    options: Omit<
      AgentSessionStateOptions,
      'sessionId' | 'tools' | 'session'
    > = {},
  ): AgentSessionState {
    return AgentSessionState.live(
      // The same session each time, as on Swift: it is the app's, opened already.
      {
        open: () => Promise.resolve(session),
        sessionId: session.id,
        closeOnDispose: options.closeOnDispose ?? false,
        keepsSession: true,
      },
      options,
    );
  }

  /** A state following the session `source` opens. */
  private static live(
    source: LiveSource,
    options: AgentSessionStateOptions,
  ): AgentSessionState {
    const store = new StateStore<AgentSessionStateValue>(EMPTY);
    return new AgentSessionState(
      store,
      (state) => new LiveDriver(state, source, options),
    );
  }

  /**
   * A state with no session behind it, for a component's story, a test or a design review: what
   * the person asks shows, and `reply` answers it a word at a time.
   */
  static preview(options: AgentSessionPreviewOptions = {}): AgentSessionState {
    const messages = options.messages ?? PREVIEW_MESSAGES;
    const connection = options.connection ?? READY;
    const store = new StateStore<AgentSessionStateValue>(
      Object.freeze({
        connection,
        messages,
        hasMessages: messages.length > 0,
        status: options.status ?? IDLE,
        hasOlderMessages: false,
        isOffline:
          options.isOffline ??
          (connection.kind === 'failed' && connection.isOffline),
        activeToolCalls: options.activeToolCalls ?? [],
        session: undefined,
        isSwitchingBranch: false,
        ratings: {},
      }),
    );
    const reply = options.reply === undefined ? previewReply : options.reply;
    return new AgentSessionState(
      store,
      (state) => new PreviewDriver(state, reply),
    );
  }

  /**
   * Asks the agent `text`, with what `options` adds. A question with no text and nothing attached
   * is not asked. A session not opened yet, or that could not be, is opened first.
   */
  createResponse(
    text: string,
    options: AgentSessionResponseOptions = {},
  ): void {
    const trimmed = text.trim();
    if (
      !trimmed &&
      !options.images?.length &&
      !options.audio &&
      !options.files?.length
    ) {
      return;
    }
    this.placeVoiceCalls();
    this.driver.send(trimmed, options);
  }

  /** Opens the session of a state made with `startsImmediately` false, before a question needs it. */
  open(): void {
    this.driver.open();
  }

  /** Stops the answer under way. What was written so far stays. */
  interrupt(): void {
    this.driver.interrupt();
  }

  /**
   * Opens the session again when it could not be opened or its socket stopped. Otherwise, after an
   * error, asks the question again, or dismisses an error asking again cannot help. Without an
   * error it does nothing.
   */
  retry(): void {
    this.placeVoiceCalls();
    this.driver.retry();
  }

  /** Dismisses the error. A question that could not be sent is taken back with it. */
  clearError(): void {
    this.driver.clearError();
  }

  /**
   * Loads the channel's messages before the oldest one loaded. Settles once the load is over:
   * `true` when it loaded or there was nothing to load, `false` when it failed, which `status`
   * says. It never rejects, so it needs no `catch` when nothing waits for it.
   */
  loadOlderMessages(): Promise<boolean> {
    return this.driver.loadOlderMessages();
  }

  /** Allows or declines the tool call `toolCallId`, which waits for the person. */
  decideTool(toolCallId: string, allowed: boolean): void {
    this.driver.decideTool(toolCallId, allowed);
  }

  /**
   * Signs the person in for the connector call `toolCallId` waits on, at the page the agent's own
   * reply names, with the `signIn` the state was made with.
   */
  connectTool(toolCallId: string): void {
    this.driver.connectTool(toolCallId);
  }

  /** Declines the sign-in the connector call `toolCallId` waits on. */
  declineToolAuthorization(toolCallId: string): void {
    this.driver.declineToolAuthorization(toolCallId);
  }

  /**
   * Retries a connector sign-in that expired or failed: opens it again while the call still waits
   * on it, and otherwise asks the agent to start a fresh one for the connector.
   */
  retryToolAuthorization(call: AIToolCall): void {
    const authorization = call.authorization;
    if (call.status === 'awaiting_authorization' && authorization?.url) {
      this.connectTool(call.id);
      return;
    }
    if (!authorization?.canRetry) {
      return;
    }
    this.createResponse(`Please try connecting ${retryTarget(call)} again.`);
  }

  /** Whether `reply` can be written again: `regenerate`. */
  canRegenerate(reply: AIMessage): boolean {
    return this.driver.canRegenerate(reply);
  }

  /** Whether the person's `message` can be asked differently: `edit`. */
  canEdit(message: AIMessage): boolean {
    return this.driver.canEdit(message);
  }

  /** Asks for a new reply in place of `reply`, beside the earlier version. */
  regenerate(
    reply: AIMessage,
    options: Pick<AgentSessionResponseOptions, 'reasoningEffort'> = {},
  ): void {
    if (this.canRegenerate(reply)) {
      this.placeVoiceCalls();
    }
    this.driver.regenerate(reply, options);
  }

  /** Asks the person's `message` again as `text`, answered beside the earlier version. */
  edit(
    message: AIMessage,
    text: string,
    options: Pick<AgentSessionResponseOptions, 'reasoningEffort'> = {},
  ): void {
    const trimmed = text.trim();
    if (!trimmed) {
      return;
    }
    if (this.canEdit(message)) {
      this.placeVoiceCalls();
    }
    this.driver.edit(message, trimmed, options);
  }

  /** @internal A voice call started here is over: `voiceCalls` has it from now on. */
  voiceCallOver(
    outcome: VoiceCallOutcome,
    durationMs: number | undefined,
  ): void {
    this.placeVoiceCalls();
    const { calls, isLive } = this.voiceCalls.getLatestValue();
    const endedAt = new Date();
    this.voiceCalls.next({
      calls: Object.freeze([
        ...calls,
        Object.freeze({
          id: `voice-call-${calls.length}-${endedAt.getTime()}`,
          outcome,
          durationMs,
          endedAt,
          after: undefined,
        }),
      ]),
      isLive,
    });
  }

  /** @internal A voice call started here is up, or no longer is: `voiceCalls` says so. */
  voiceCallActive(isLive: boolean): void {
    const { calls, isLive: wasLive } = this.voiceCalls.getLatestValue();
    if (isLive !== wasLive) {
      this.voiceCalls.next({ calls, isLive });
    }
  }

  /**
   * Settles where the last call shows, before something new is said after it: `isCalling` for
   * another call, whose agent can speak first.
   */
  private placeVoiceCalls(isCalling = false): void {
    const { calls, isLive } = this.voiceCalls.getLatestValue();
    if (calls.every((call) => call.after)) {
      return;
    }
    const { messages } = this.state.getLatestValue();
    const questions = messages.filter(
      ({ isPending, role }) => role === 'user' && !isPending,
    );
    const after = Object.freeze({
      questionId: questions[questions.length - 1]?.id,
      ...(isCalling ? { messageId: messages[messages.length - 1]?.id } : {}),
    });
    this.voiceCalls.next({
      calls: Object.freeze(
        calls.map((call): VoiceCallRecord =>
          call.after ? call : Object.freeze({ ...call, after }),
        ),
      ),
      isLive,
    });
  }

  /** Shows the previous or next version of `message`'s branch. */
  switchBranch(message: AIMessage, to: 'previous' | 'next'): void {
    this.driver.switchBranch(message, to);
  }

  /** Rates `reply`, or takes the rating back with null. Kept on this device. */
  rate(reply: AIMessage, rating: MessageRating | null): void {
    const { ratings } = this.state.getLatestValue();
    if ((ratings[reply.id] ?? null) === rating) {
      return;
    }
    const next: Record<string, MessageRating> = { ...ratings };
    if (rating) {
      next[reply.id] = rating;
    } else {
      delete next[reply.id];
    }
    this.state.next(
      Object.freeze({
        ...this.state.getLatestValue(),
        ratings: Object.freeze(next),
      }),
    );
  }

  /**
   * Starts a new conversation in place of this one, as a "New chat" button does. The one before
   * is detached, not ended, so `switchTo` can carry it on later, and a call on it is hung up.
   * `state` starts over empty and is the same store, so whatever watches it keeps watching, and
   * the session opens at once unless the state was made with `startsImmediately` false, when the
   * next question opens it. Resolves once the one before is detached.
   *
   * Rejects for a state made with `fromSession`, which follows only the session it was handed.
   * A preview starts over with no messages.
   */
  reset(): Promise<void> {
    return this.follow(undefined);
  }

  /**
   * Carries on the conversation `sessionId` names in place of this one, as picking one from a
   * history list does. The one before is detached, not ended, and a call on it is hung up.
   * `state` starts over empty, is the same store, and fills in from the session once it opens,
   * which is at once unless the state was made with `startsImmediately` false. Resolves once the
   * one before is detached.
   *
   * The id of the conversation it is in already, as an app that keeps it in its URL hands back,
   * replaces nothing: the conversation goes on, a call on it too, and is opened again if it could
   * not be. From then on it is kept as one carried on by its id is, even with nothing said in it.
   *
   * Rejects for a state made with `fromSession` and for a preview, which have no other
   * conversation to carry on.
   */
  switchTo(sessionId: string): Promise<void> {
    return this.follow(sessionId);
  }

  /**
   * Stops following the conversation. By default this ends a new session and detaches from an
   * existing one. Use `closeOnDispose` to override this; one `switchTo` carried on is always
   * detached. Calls started here still end.
   */
  close(): Promise<void> {
    const voice = this.voiceSlot;
    return voice
      ? voice
          .close()
          .catch(() => undefined)
          .then(() => this.driver.close())
      : this.driver.close();
  }

  /**
   * Follows `sessionId`'s conversation, or a new one, from now on: what is asked next goes to it.
   * The call on the one before is hung up meanwhile, and the agent taken off it as it is let go of.
   */
  private async follow(sessionId: string | undefined): Promise<void> {
    const before = this.conversation;
    const following = this.driver.reset(sessionId);
    if (this.conversation === before) {
      await following;
      return;
    }
    const hungUp = this.voiceSlot?.hangUp().catch(() => undefined);
    // The calls of the one before, and the one just hung up, are not this conversation's.
    this.voiceCalls.next(NO_VOICE_CALLS);
    await Promise.all([hungUp, following]);
  }

  /**
   * @internal The conversation it follows: another object once `reset` or `switchTo` moved it to
   * another one, so what was made ready for the one before isn't asked in the next.
   */
  get conversation(): object {
    return this.driver.conversation;
  }

  /**
   * @internal The session, open and with the agent on its call: opened first when it is not
   * yet, and voice started on it when it is in writing.
   */
  sessionOnCall(): Promise<Session> {
    this.placeVoiceCalls(true);
    return this.driver.sessionOnCall();
  }

  /** @internal Whether this state is a `preview`, with no session behind it. */
  get isPreview(): boolean {
    return this.driver instanceof PreviewDriver;
  }

  /** @internal The call was hung up: the agent goes back to writing. */
  callLeft(): Promise<void> {
    return this.driver.callLeft();
  }
}

/** Who a sign-in that expired or failed is for, in words: the connector, else its card's title. */
function retryTarget(call: AIToolCall): string {
  const provider = call.authorization?.providerName?.trim();
  if (provider) {
    return provider;
  }
  const title = call.authorization?.title.trim();
  if (title) {
    const stripped = title.toLowerCase().startsWith('connect ')
      ? title.slice('connect '.length).trim()
      : '';
    return stripped || title;
  }
  return call.title;
}

/** What of `session` attaching to a conversation takes too: how its socket is followed, and its tool timeout. */
function attachOptionsOf(
  session: AgentSessionStateOptions['session'],
): AttachOptions {
  if (!session) {
    return {};
  }
  const { interim, decisions, watch, reconnect, tool_timeout_ms } = session;
  return {
    ...(interim === undefined ? {} : { interim }),
    ...(decisions === undefined ? {} : { decisions }),
    ...(watch === undefined ? {} : { watch }),
    ...(reconnect === undefined ? {} : { reconnect }),
    ...(tool_timeout_ms === undefined ? {} : { tool_timeout_ms }),
  };
}
