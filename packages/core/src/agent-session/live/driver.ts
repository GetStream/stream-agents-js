import type { StateStore } from '@stream-io/state-store';

import { AgentChat } from '../../chat/agent-chat/agent-chat.js';
import { AGENT_ACTIVITY_STATES } from '../../chat/transport/activity.js';
import { agentChatTransport } from '../../chat/transport/transport.js';
import type {
  AgentTransport,
  AgentTransportActivity,
} from '../../chat/transport/types.js';
import { aiMessageOf, PENDING_MESSAGE_ID } from '../../chat/messages/read.js';
import { activeToolCalls } from '../../chat/messages/active-calls.js';
import {
  isAnswering,
  isFinished,
  waitsForPerson,
} from '../../chat/messages/status.js';
import { signInPageOf } from '../../chat/messages/sign-in.js';
import {
  type ConsentConfirmation,
  isConsentOf,
} from '../../session/consent.js';
import type {
  AgentSessionResponseOptions,
  AgentSessionStateOptions,
  AgentSessionStateValue,
  AIMessage,
  AIToolCall,
  AIToolCallStatus,
  Driver,
  MessagePart,
  SessionConnectionState,
  ThinkingStatus,
} from '../types.js';
import { ConfigurationError, RouterError } from '../../errors/index.js';
import { publishChanged, sameItems } from '../../internal/state.js';
import { followNetwork } from '../../socket/network.js';
import type { ImageSource } from '../../session/responses/types.js';
import { randomUUID } from '../../internal/ids.js';
import type { Session } from '../../session/session.js';
import { isLive } from '../../session/fold/is-live.js';
import { text } from '../../socket/fields.js';
import type { ToolCall } from '../../session/state-types.js';
import { isAbortError } from '../../internal/abort.js';
import { MAX_TIMER_MS } from '../../internal/time.js';
import {
  CHECKING_SOURCES,
  CONNECTING,
  COULD_NOT_ANSWER,
  EMPTY,
  IDLE,
  NO_CALLS,
  OFFLINE_MESSAGE,
  READY,
  REPLY_TIMEOUT_MS,
  STREAMING,
  SWITCH_TIMEOUT_MS,
} from './constants.js';
import {
  type Decision,
  DECISION_FAILED,
  failed,
  type Failure,
  failureOf,
  SENDING,
  SIGN_IN_DISMISSED,
} from './decisions.js';
import { Exchange } from './exchange.js';
import { keptConsents } from './kept-consents.js';
import {
  effortOf,
  followed,
  hasEmptyContent,
  reachedNothing,
  sameStatus,
  started,
  thinking,
} from './helpers.js';
import type { LiveSource, Request } from './types.js';

/**
 * @internal An `AgentSessionState` following a session, one conversation after another: `reset`
 * lets go of the one it follows, detached so it can be carried on later, and starts following
 * another in the same store, so whatever watches the state keeps watching it.
 */
export class LiveDriver implements Driver {
  private current: LiveConversation;
  private closed = false;
  /** The conversations `reset` let go of, until they are detached, which `close()` waits for. */
  private readonly lettingGo = new Set<Promise<void>>();

  constructor(
    private readonly state: StateStore<AgentSessionStateValue>,
    private readonly source: LiveSource,
    private readonly options: AgentSessionStateOptions,
  ) {
    this.current = new LiveConversation(state, source, options);
  }

  /**
   * Follows the conversation `sessionId` names, or a new one without, in place of the one followed
   * now, which is detached. The store starts over empty and fills in from the next one, which opens
   * at once unless `startsImmediately` is false. Resolves once the one before is detached. The
   * one followed already is not replaced, which would delete it with nothing said in it yet.
   */
  async reset(sessionId?: string): Promise<void> {
    if (this.closed) {
      throw new ConfigurationError(
        'this conversation was closed, so it cannot start another',
      );
    }
    if (this.source.keepsSession) {
      throw new ConfigurationError(
        'a conversation made from a session follows only that session: make it with AgentSessionState.create(agent) to start or switch conversations',
      );
    }
    if (sessionId !== undefined && this.current.sessionId === sessionId) {
      this.current.carryOn();
      return;
    }
    // The next one takes over at once, so what the person asks from here on goes to it, and the
    // one before stops showing before it lets go of its session.
    const previous = this.current;
    const lettingGo = previous.close(true);
    this.lettingGo.add(lettingGo);
    this.state.next(EMPTY);
    // One carried on by its id is somebody's to come back to, so `close()` lets go of it whatever
    // the state was made with; a new one ends as a new conversation would.
    const closeOnDispose =
      sessionId === undefined ? (this.options.closeOnDispose ?? true) : false;
    this.current = new LiveConversation(
      this.state,
      { ...this.source, sessionId, closeOnDispose },
      this.options,
      previous.isNetworkGone,
    );
    try {
      await lettingGo;
    } finally {
      this.lettingGo.delete(lettingGo);
    }
  }

  get conversation(): object {
    return this.current;
  }

  send(question: string, options: AgentSessionResponseOptions): void {
    this.current.send(question, options);
  }

  open(): void {
    this.current.open();
  }

  interrupt(): void {
    this.current.interrupt();
  }

  retry(): void {
    this.current.retry();
  }

  clearError(): void {
    this.current.clearError();
  }

  loadOlderMessages(): Promise<boolean> {
    return this.current.loadOlderMessages();
  }

  decideTool(toolCallId: string, allowed: boolean): void {
    this.current.decideTool(toolCallId, allowed);
  }

  connectTool(toolCallId: string): void {
    this.current.connectTool(toolCallId);
  }

  declineToolAuthorization(toolCallId: string): void {
    this.current.declineToolAuthorization(toolCallId);
  }

  canRegenerate(reply: AIMessage): boolean {
    return this.current.canRegenerate(reply);
  }

  canEdit(message: AIMessage): boolean {
    return this.current.canEdit(message);
  }

  regenerate(
    reply: AIMessage,
    options: Pick<AgentSessionResponseOptions, 'reasoningEffort'>,
  ): void {
    this.current.regenerate(reply, options);
  }

  edit(
    message: AIMessage,
    question: string,
    options: Pick<AgentSessionResponseOptions, 'reasoningEffort'>,
  ): void {
    this.current.edit(message, question, options);
  }

  switchBranch(message: AIMessage, to: 'previous' | 'next'): void {
    this.current.switchBranch(message, to);
  }

  sessionOnCall(): Promise<Session> {
    return this.current.sessionOnCall();
  }

  callLeft(): Promise<void> {
    return this.current.callLeft();
  }

  async close(): Promise<void> {
    this.closed = true;
    await Promise.all([this.current.close(), ...this.lettingGo]);
  }
}

/**
 * One conversation an `AgentSessionState` follows: its session through a private `AgentChat` and
 * the transport Stream's AI components read (`agentChatTransport`), the question on its way and
 * what the agent is doing as the kit's `AIConversationController` keeps them, and the connection,
 * the network and the answers to tool calls as Swift's `LiveChat` does.
 */
class LiveConversation {
  private readonly chat: AgentChat;
  private readonly transport: Required<AgentTransport<AIMessage>>;
  private readonly signIn: AgentSessionStateOptions['signIn'];
  private readonly replyTimeoutMs: number | null;
  private readonly stops: (() => void)[] = [];
  /** The session the chat was last given, which reading its messages takes who is who from. */
  private opened: Session | undefined;
  private closed = false;
  /** Whether `reset` let go of it for another: detached, and leaving the store to the next one. */
  private replaced = false;
  /** Whether the app handed its id back (`carryOn`), so it is somebody's to come back to. */
  private carriedOn = false;
  private closing: Promise<void> | undefined;
  /** Lets go of a session handed over (`fromSession`) that `close()` finds never opened. */
  private releaseUnopened: (() => Promise<void>) | undefined;

  // What the transport last fed.
  private received: readonly AIMessage[] = [];
  private hasOlderMessages = false;
  private activity: AgentTransportActivity | undefined;
  /** Whether what the agent is doing is ignored, from the person stopping it until it is quiet. */
  private ignoresActivity = false;
  /**
   * Whether the chat's change is still being fed, by the transport, which publishes once it is
   * all in: one value for the messages, what the agent is doing and whether there are older.
   */
  private batching = false;

  // The latest question, as the kit's controller keeps it.
  private exchange: Exchange | undefined;
  private generation = 0;
  /** The replies the person stopped, which no longer count as being written. */
  private stopped = new Set<string>();
  /** The latest reply written during a call. */
  private replyOnCall: string | undefined;
  private error: Failure | undefined;
  private stopping: Promise<void> | undefined;
  private replyTimer: ReturnType<typeof setTimeout> | undefined;
  private switching:
    | { readonly controller: AbortController; readonly message: AIMessage }
    | undefined;
  private failedSwitch:
    | {
        readonly failure: Failure;
        readonly message: AIMessage;
        readonly to: 'previous' | 'next';
      }
    | undefined;
  private failedLoad: Failure | undefined;
  /** The load of older messages under way, which another ask waits for. */
  private loadingOlder: Promise<boolean> | undefined;

  /** The answers to tool calls on their way, or that failed, by the call's id. */
  private decisions = new Map<string, Decision>();
  /**
   * The in-flight decision attempt per call: while one is running, `chat.decide` owns the
   * router's verdict (including retrying with the call's ids), and a stale attempt cannot
   * overwrite a newer one.
   */
  private readonly answering = new Map<string, object>();
  /** The calls whose expired or failed sign-in the person dismissed, kept on this device. */
  private readonly dismissedSignIns = new Set<string>();

  private connection: SessionConnectionState = Object.freeze({ kind: 'idle' });
  /** The chat's opening that `connecting` follows. */
  private chatOpening: Promise<Session> | undefined;
  /** The opening the connection shows: the chat's, then the session's socket, when it was handed over unstarted. */
  private connecting: Promise<Session> | undefined;
  /** Whether the device's network went, as only a change to none says. */
  private networkGone: boolean;
  /** Whether the agent was put on the session's call from here, which makes it a used conversation. */
  private spoken = false;

  /** When each tool call began, on this device's clock, by its id. */
  private readonly startedAt = new Map<string, number>();
  /** Each tool call under way as last made, so one that did not change is the same object. */
  private readonly made = new Map<
    string,
    { readonly from: ToolCall; readonly call: AIToolCall }
  >();
  /** Each message as last shown with its answers or its stop laid over it. */
  private readonly overlaid = new WeakMap<
    AIMessage,
    { readonly key: string; readonly message: AIMessage }
  >();
  /** The question on its way as last shown, kept while it is the same question. */
  private pendingShown:
    { readonly exchange: Exchange; readonly message: AIMessage } | undefined;

  /**
   * @param networkGone Whether the network was known to be gone, as the conversation this one
   * takes over from knew: following the network reports only a change.
   */
  constructor(
    private readonly state: StateStore<AgentSessionStateValue>,
    source: LiveSource,
    private readonly options: AgentSessionStateOptions,
    networkGone = false,
  ) {
    this.networkGone = networkGone;
    this.signIn = options.signIn;
    this.replyTimeoutMs =
      options.replyTimeoutMs === undefined
        ? REPLY_TIMEOUT_MS
        : options.replyTimeoutMs;
    const release = async (
      session: Session,
      done: boolean,
      created: boolean,
    ) => {
      if (done && this.replaced) {
        // Let go of for another conversation: kept to come back to, unless nothing happened in it.
        await (created &&
        source.createsSession &&
        !this.carriedOn &&
        this.isUnused
          ? session.delete()
          : session.detach());
      } else if (done) {
        await (source.closeOnDispose && !this.carriedOn
          ? session.close()
          : session.detach());
      } else if (!source.keepsSession) {
        // A new conversation whose channel could not be read is deleted, so opening again
        // doesn't leave an empty one listed for each try.
        await (created && source.createsSession
          ? session.delete()
          : session.detach());
      }
    };
    if (source.keepsSession) {
      // The session handed over is let go of on `close()` even when nothing opened it here.
      this.releaseUnopened = async () =>
        release(await source.open(undefined), true, false);
    }
    this.chat = new AgentChat({
      sessionId: source.sessionId,
      open: async (id) => {
        const session = await source.open(id);
        // Before its channel is followed, so its messages read with who is who in it.
        this.opened = session;
        return session;
      },
      release,
      ...(options.pageSize === undefined ? {} : { pageSize: options.pageSize }),
    });
    this.transport = agentChatTransport(this.chat, {
      adapt: (message, reasoningText) => {
        const session = this.opened;
        const described = session?.state.getLatestValue().session;
        return aiMessageOf(message, {
          agentId: described?.agent_id ?? '',
          voiceAgentId: described?.user_id ?? '',
          person: session?.openedAs || described?.owner_user_id || '',
          isTurn: session !== undefined && !session.conversationId,
          reasoningText,
          began: (id, status, durationMs) => this.began(id, status, durationMs),
        });
      },
      // A question's photos travel as its attachments, already as the model takes them.
      images: (attachments) => Promise.resolve(attachments as ImageSource[]),
      reasoningEffort: (option) => option?.id,
    });
    // Fed in the middle of the chat's change: published once the transport has fed all of it.
    this.stops.push(
      this.chat.state.subscribe(() => {
        this.batching = true;
      }),
    );
    const closed = () => this.closed;
    this.stops.push(
      this.transport.connect({
        get isConnected() {
          return !closed();
        },
        updateMessages: (messages) => this.receiveMessages(messages),
        updateHasOlderMessages: (hasOlderMessages) => {
          this.hasOlderMessages = hasOlderMessages;
          this.refresh();
        },
        updateActivity: (activity) => this.receiveActivity(activity),
      }),
    );
    this.stops.push(
      this.chat.state.subscribe(() => {
        this.batching = false;
        this.refresh();
      }),
    );
    // What the agent is doing on the session's socket, for the calls of the answer under way.
    this.stops.push(
      this.chat.subscribeToSession(followed, () => this.refresh()),
    );
    let unheard: (() => void) | undefined;
    this.stops.push(
      this.chat.state.subscribeWithSelector(
        ({ session }) => ({ session }),
        ({ session }) => {
          unheard?.();
          // The router took no answer for the call, as for one it no longer waits on, so its
          // card offers to answer again. While `chat.decide` is still awaiting the router's
          // verdict (such as retrying once the call arrives), `answer()` owns the outcome.
          unheard = session?.on('tool_approval_ignored', (event) => {
            const id = text(event.frame, 'tool_call_id');
            if (!this.answering.has(id)) {
              this.forget(id);
            }
          });
        },
      ),
      () => unheard?.(),
    );
    this.stops.push(
      followNetwork((gone) => {
        this.networkGone = gone;
        if (!gone) {
          this.resume();
        }
        this.refresh();
      }),
    );
    this.stops.push(keptConsents.follow(() => this.confirmKept()));
    this.openAtOnce();
  }

  /** Its session's id, undefined for a new conversation until its session is open. */
  get sessionId(): string | undefined {
    return this.chat.id;
  }

  /**
   * Goes on as a conversation carried on by its id: detached from now on, never ended or deleted,
   * and opened again when it could not be.
   */
  carryOn(): void {
    this.carriedOn = true;
    this.openAtOnce();
  }

  private openAtOnce(): void {
    if (this.options.startsImmediately ?? true) {
      this.open();
    }
  }

  send(question: string, options: AgentSessionResponseOptions): void {
    if (this.closed) {
      return;
    }
    const custom = {
      ...(options.uiAction ? { uiAction: options.uiAction } : {}),
      ...(options.audio ? { audio: options.audio } : {}),
      ...(options.files?.length ? { files: options.files } : {}),
    };
    this.start({
      kind: 'message',
      messageId: randomUUID(),
      text: question,
      attachments: options.images ?? [],
      ...effortOf(options.reasoningEffort),
      ...(Object.keys(custom).length > 0 ? { custom } : {}),
    });
  }

  open(): void {
    if (!this.closed) {
      this.connect().catch(() => undefined);
    }
  }

  /** Stops the reply under way, as the kit's `stop` does. What was written so far stays. */
  interrupt(): void {
    if (this.closed || !isAnswering(this.state.getLatestValue().status)) {
      return;
    }
    const id = ++this.generation;
    this.activity = undefined;
    this.ignoresActivity = true;
    if (this.exchange?.state === 'waiting') {
      this.exchange.state = 'stopped';
    }
    const writing = this.writingReply;
    if (writing) {
      this.stopped.add(writing);
    }
    this.refresh();
    this.stopping = (async () => {
      try {
        await this.transport.stop();
      } catch (error) {
        this.stopFailed(id, writing, error);
      }
    })();
  }

  retry(): void {
    if (this.closed) {
      return;
    }
    const { failedSwitch, exchange } = this;
    if (failedSwitch) {
      this.failedSwitch = undefined;
      this.switchBranch(failedSwitch.message, failedSwitch.to);
      return;
    }
    if (this.failedLoad) {
      this.failedLoad = undefined;
      this.refresh();
      this.loadOlderMessages();
      return;
    }
    if (exchange?.hasFailed) {
      // Sent again under its id after it could not be, under a new one once the agent had it
      // and could not answer; the session is opened again first when it has to be.
      this.start(exchange.retryRequest(this.received));
      return;
    }
    const session = this.chat.state.getLatestValue().session;
    if (
      this.connection.kind === 'failed' ||
      (session && !isLive(session.state.getLatestValue()))
    ) {
      this.open();
      return;
    }
    // An error asking again cannot help, as with no question to ask, is dismissed.
    if (this.error) {
      this.error = undefined;
      this.refresh();
    }
  }

  clearError(): void {
    if (this.failedSwitch) {
      this.failedSwitch = undefined;
    } else if (this.failedLoad) {
      this.failedLoad = undefined;
    } else {
      this.error = undefined;
      // A question that could not be sent is taken back with its error.
      if (this.exchange?.hasFailed) {
        this.exchange = undefined;
      }
    }
    this.refresh();
  }

  loadOlderMessages(): Promise<boolean> {
    if (this.loadingOlder) {
      return this.loadingOlder;
    }
    if (this.closed || !this.hasOlderMessages) {
      return Promise.resolve(true);
    }
    this.loadingOlder = this.transport
      .loadOlderMessages()
      .then(
        () => {
          // A load that worked, as one asked again after a failure, ends that failure.
          this.failedLoad = undefined;
          return true;
        },
        (error: unknown) => {
          if (!this.closed) {
            this.failedLoad = failureOf(error);
          }
          return false;
        },
      )
      .finally(() => {
        this.loadingOlder = undefined;
        this.refresh();
      });
    return this.loadingOlder;
  }

  decideTool(toolCallId: string, allowed: boolean): void {
    if (
      this.closed ||
      !this.offered(toolCallId, 'awaiting_approval') ||
      !this.deciding(toolCallId)
    ) {
      return;
    }
    this.answer(toolCallId, async () => {
      await this.connect();
      await this.chat.decide(toolCallId, { allowed });
      return true;
    });
  }

  connectTool(toolCallId: string): void {
    if (this.closed || this.decisions.get(toolCallId)?.isSending) {
      return;
    }
    // Only the page the agent's own reply names: a card is the app's to hand over, and anybody in
    // the channel can post a step with a page of their own under a real call's id.
    const page = signInPageOf(this.received, toolCallId);
    const signIn = this.signIn;
    if (!signIn || !page) {
      this.decisions.set(toolCallId, DECISION_FAILED);
      this.refresh();
      return;
    }
    this.deciding(toolCallId);
    this.answer(toolCallId, async () => {
      // One that came back already is confirmed instead: its page opens once only.
      const outcome = keptConsents.take(page) ?? (await signIn(page));
      if (!outcome || outcome === true) {
        return outcome;
      }
      return (
        isConsentOf(page, outcome.authorizationId) &&
        this.confirmConsent(toolCallId, page, outcome)
      );
    });
  }

  /**
   * Confirms the sign-in at `page` that call `toolCallId` waits for, and says whether it connected
   * the account. The confirmation is kept while it may still be good, for the next try.
   */
  private async confirmConsent(
    toolCallId: string,
    page: string,
    confirmation: ConsentConfirmation,
  ): Promise<boolean> {
    let isSpent = false;
    try {
      if (this.closed) {
        return false;
      }
      const session = await this.connect();
      if (this.closed) {
        return false;
      }
      // Only while the call still waits for that sign-in, whatever else of its page changed
      // meanwhile.
      const waitsAt = signInPageOf(this.received, toolCallId);
      if (!waitsAt || !isConsentOf(waitsAt, confirmation.authorizationId)) {
        isSpent = true;
        return false;
      }
      const status = await session.confirmConsent(page, confirmation);
      isSpent = true;
      return status === 'connected';
    } catch (error) {
      // The router has no such sign-in to confirm. Any other failure says nothing of the code.
      isSpent =
        error instanceof RouterError && error.type === 'invalid_request';
      throw error;
    } finally {
      if (!isSpent) {
        keptConsents.keep(confirmation, this.closed);
      }
    }
  }

  /** Confirms the sign-ins its calls wait for that came back while it was not open. */
  private confirmKept(): void {
    if (this.closed) {
      return;
    }
    for (const message of this.received) {
      for (const part of message.parts) {
        if (part.type !== 'tool' || this.decisions.has(part.call.id)) {
          continue;
        }
        const { id } = part.call;
        const page = signInPageOf(this.received, id);
        const kept = page && keptConsents.take(page);
        if (kept) {
          this.deciding(id);
          this.answer(id, () => this.confirmConsent(id, page, kept));
        }
      }
    }
  }

  declineToolAuthorization(toolCallId: string): void {
    if (!this.closed && this.offersRetry(toolCallId)) {
      this.dismissedSignIns.add(toolCallId);
      this.refresh();
      return;
    }
    if (
      this.closed ||
      !this.offered(toolCallId, 'awaiting_authorization') ||
      !this.deciding(toolCallId)
    ) {
      return;
    }
    this.answer(toolCallId, async () => {
      const session = await this.connect();
      session.declineLogin(toolCallId);
      return true;
    });
  }

  /**
   * Whether `reply` can be written again, as the kit offers it: a finished reply while the agent
   * is not answering, the latest one or any with a version mark.
   */
  canRegenerate(reply: AIMessage): boolean {
    const source = this.find(reply);
    if (
      !source ||
      source.role !== 'assistant' ||
      source.isGenerating ||
      !this.canAnswerAgain(source)
    ) {
      return false;
    }
    return (
      source.responseId !== undefined ||
      this.received.findLast((message) => message.role === 'assistant') ===
        source
    );
  }

  /** Whether the person's `message` can be asked again, as the kit offers it: their latest, or any with a version mark. */
  canEdit(message: AIMessage): boolean {
    const source = this.find(message);
    if (!source || source.role !== 'user' || !this.canAnswerAgain(source)) {
      return false;
    }
    return (
      source.responseId !== undefined ||
      this.received.findLast((one) => one.role === 'user') === source
    );
  }

  regenerate(
    reply: AIMessage,
    options: Pick<AgentSessionResponseOptions, 'reasoningEffort'>,
  ): void {
    const index = this.received.findIndex((message) => message.id === reply.id);
    if (this.closed || index < 0 || !this.canRegenerate(reply)) {
      return;
    }
    const prompt = this.received
      .slice(0, index)
      .reverse()
      .find((message) => message.role === 'user');
    this.start({
      kind: 'regenerate',
      message: this.received[index],
      messageId: randomUUID(),
      text: prompt?.text ?? '',
      attachments: [],
      ...effortOf(options.reasoningEffort),
    });
  }

  edit(
    message: AIMessage,
    question: string,
    options: Pick<AgentSessionResponseOptions, 'reasoningEffort'>,
  ): void {
    const source = this.find(message);
    if (this.closed || !source || !this.canEdit(source)) {
      return;
    }
    this.start({
      kind: 'edit',
      message: source,
      messageId: randomUUID(),
      text: question,
      attachments: [],
      ...effortOf(options.reasoningEffort),
    });
  }

  /**
   * Shows the previous or next version of `message`'s branch, as the kit's `switchBranch` does:
   * not while the agent answers or another switch is on its way, and shown as failed when it
   * fails or takes longer than half a minute.
   */
  switchBranch(message: AIMessage, to: 'previous' | 'next'): void {
    const source = this.find(message);
    const branch = source?.branch;
    if (
      this.closed ||
      !source ||
      !branch ||
      this.switching ||
      isAnswering(this.state.getLatestValue().status) ||
      (to === 'previous' && branch.index <= 1)
    ) {
      return;
    }
    const switching = { controller: new AbortController(), message: source };
    this.switching = switching;
    this.failedSwitch = undefined;
    this.refresh();
    const timer = setTimeout(() => {
      if (this.closed || this.switching !== switching) {
        return;
      }
      this.switching = undefined;
      switching.controller.abort();
      this.failedSwitch = {
        failure: {
          message: "The other version didn't load in time",
          cause: undefined,
        },
        message: source,
        to,
      };
      this.refresh();
    }, SWITCH_TIMEOUT_MS);
    void (async () => {
      try {
        await this.connect();
        await this.transport.switchBranch(
          source,
          to,
          switching.controller.signal,
        );
      } catch (error) {
        if (
          this.closed ||
          this.switching !== switching ||
          isAbortError(error)
        ) {
          return;
        }
        this.failedSwitch = {
          failure: this.failureOf(error),
          message: source,
          to,
        };
      } finally {
        clearTimeout(timer);
        if (this.switching === switching) {
          this.switching = undefined;
          this.refresh();
        }
      }
    })();
  }

  /**
   * Stops following the session and closes it, or detaches it as `closeOnDispose` false says. One
   * `replaced` by another is detached, and leaves the store, which the next one fills, alone.
   */
  close(replaced = false): Promise<void> {
    if (this.closing) {
      return this.closing;
    }
    this.closed = true;
    this.replaced = replaced;
    this.clearReplyTimer();
    this.switching?.controller.abort();
    this.switching = undefined;
    this.closing = (async () => {
      for (const stop of this.stops.splice(0)) {
        stop();
      }
      if (replaced) {
        // Off the call first, so the session is let go of as a conversation, not ended as a call.
        await this.callLeft().catch(() => undefined);
      }
      // A session whose channel could not be read was handed to the chat but never opened by
      // it, so the chat's close lets go of nothing.
      const chatOpened = this.chat.state.getLatestValue().session !== undefined;
      // Ends the session, or detaches it, as `closeOnDispose` says (`release`).
      await this.chat.close();
      if (!chatOpened) {
        await this.releaseUnopened?.().catch(() => undefined);
      }
      if (this.replaced) {
        return;
      }
      publishChanged(this.state, {
        ...this.state.getLatestValue(),
        session: undefined,
        isSwitchingBranch: false,
      });
    })();
    return this.closing;
  }

  async sessionOnCall(): Promise<Session> {
    if (this.closed) {
      throw new ConfigurationError(
        'this conversation was closed, so there is no session to put on a call',
      );
    }
    const session = await this.connect();
    this.spoken = true;
    if (!session.state.getLatestValue().isOnCall) {
      await session.voice.start();
    }
    return session;
  }

  /** Whether the network was known to be gone, which a conversation taking over from it starts from. */
  get isNetworkGone(): boolean {
    return this.networkGone;
  }

  /** Whether nothing happened in the conversation: nothing asked or said from here, and nothing in its channel. */
  private get isUnused(): boolean {
    return (
      !this.spoken &&
      !this.chat.state.getLatestValue().isUsed &&
      this.received.length === 0
    );
  }

  async callLeft(): Promise<void> {
    const session = this.opened;
    if (!session?.state.getLatestValue().isOnCall) {
      return;
    }
    // A session that ended meanwhile has no call to stop.
    await session.voice.stop().catch(() => undefined);
  }

  /**
   * Opens the session through the chat, unless it is open with its socket going, and shows how
   * that goes in `connection`: a socket that dropped keeps it ready, as on Swift, until something
   * needs the session and opens it again. A session handed over unstarted (`attach` with
   * `start: false`) has its channel shown while its socket starts, and is ready once it has:
   * a question waits for it, so it is asked with the tools the start declares.
   */
  private connect(): Promise<Session> {
    const chatOpening = this.chat.session();
    if (chatOpening === this.chatOpening && this.connecting) {
      return this.connecting;
    }
    this.chatOpening = chatOpening;
    const opening = chatOpening.then(started);
    this.connecting = opening;
    this.connection = CONNECTING;
    this.refresh();
    opening.then(
      () => {
        if (this.connecting === opening && !this.closed) {
          this.connection = READY;
          this.refresh();
        }
      },
      (error: unknown) => {
        if (this.connecting === opening && !this.closed) {
          // Opened again by the next `connect`: a socket that would not start is started again.
          this.connecting = undefined;
          const failure = failureOf(error);
          const offline = this.networkGone || reachedNothing(error);
          this.connection = Object.freeze({
            kind: 'failed',
            message: offline ? OFFLINE_MESSAGE : failure.message,
            cause: failure.cause,
            isOffline: offline,
          });
          this.refresh();
        }
      },
    );
    return opening;
  }

  /**
   * Goes on where the network was missing, now that it is back: sends the question that failed for
   * it, under its id, which the router answers once, or opens the session that could not open.
   */
  private resume(): void {
    const { connection, exchange } = this;
    if (exchange?.state === 'failed' && exchange.isOffline) {
      this.start(exchange.retryRequest(this.received));
    } else if (connection.kind === 'failed' && connection.isOffline) {
      this.open();
    }
  }

  /** Asks what `request` asks, as the kit's controller starts an exchange. */
  private start(request: Request): void {
    const id = ++this.generation;
    this.switching?.controller.abort();
    this.switching = undefined;
    this.failedSwitch = undefined;
    this.failedLoad = undefined;
    this.error = undefined;
    this.activity = undefined;
    this.ignoresActivity = false;
    this.stopped = new Set();
    this.clearReplyTimer();
    const exchange = new Exchange(id, request, this.received);
    this.exchange = exchange;
    // Opened at once when it is not, as the question shows, while a stop still under way lands.
    this.connect().catch(() => undefined);
    this.refresh();
    const previousStop = this.stopping;
    void (async () => {
      await previousStop;
      if (this.closed) {
        return;
      }
      try {
        await this.connect();
        if (exchange.state === 'stopped') {
          // Stopped while the session opened: the question was never sent, so there is no reply
          // to stop, and none is waited for.
          if (this.exchange === exchange) {
            this.exchange = undefined;
            this.refresh();
          }
          return;
        }
        exchange.isOut = true;
        await this.transport.send(request);
        this.requestSent(id);
      } catch (error) {
        this.requestFailed(id, error);
      }
    })();
  }

  private receiveMessages(messages: readonly AIMessage[]): void {
    this.received = messages;
    const { exchange } = this;
    // What shows before the question goes out, such as a listed conversation's history arriving
    // after it was asked, answers none of it.
    if (exchange && (this.switching || !exchange.isOut)) {
      for (const message of messages) {
        exchange.known.add(message.id);
      }
    }
    const reply = exchange?.reply(messages);
    if (exchange && reply) {
      this.receiveReply(reply, exchange);
    }
    // An answer shows on its way until the call it answers no longer waits for the person.
    if (this.decisions.size > 0) {
      const waiting = new Set<string>();
      for (const message of messages) {
        for (const part of message.parts) {
          if (part.type === 'tool' && waitsForPerson(part.call.status)) {
            waiting.add(part.call.id);
          }
        }
      }
      for (const id of [...this.decisions.keys()]) {
        if (!waiting.has(id)) {
          this.decisions.delete(id);
        }
      }
    }
    this.confirmKept();
    this.refresh();
  }

  private receiveActivity(activity: AgentTransportActivity | undefined): void {
    if (!activity) {
      this.ignoresActivity = false;
      this.activity = undefined;
      if (this.exchange?.state === 'waiting') {
        this.waitForReply(this.exchange.id);
      }
      this.refresh();
      return;
    }
    if (this.ignoresActivity) {
      return;
    }
    this.activity = activity;
    if (activity.state === AGENT_ACTIVITY_STATES.error) {
      this.agentCouldNotAnswer();
    } else {
      this.clearReplyTimer();
    }
    this.refresh();
  }

  private receiveReply(reply: AIMessage, exchange: Exchange): void {
    if (exchange.state === 'stopped') {
      if (reply.isGenerating) {
        this.stopped.add(reply.id);
      }
      this.exchange = undefined;
    } else if (!hasEmptyContent(reply) || !reply.isGenerating) {
      this.exchange = undefined;
      this.clearReplyTimer();
      if (exchange.hasFailed) {
        this.error = undefined;
        this.stopped.delete(reply.id);
      }
    }
  }

  private requestSent(id: number): void {
    const { exchange } = this;
    if (
      this.closed ||
      exchange?.id !== id ||
      exchange.state !== 'waiting' ||
      this.activity
    ) {
      return;
    }
    this.waitForReply(id);
  }

  private requestFailed(id: number, error: unknown): void {
    const { exchange } = this;
    if (this.closed || exchange?.id !== id || exchange.hasFailed) {
      return;
    }
    if (isAbortError(error)) {
      this.exchange = undefined;
    } else {
      exchange.state = 'failed';
      exchange.isOffline = this.networkGone || reachedNothing(error);
      this.error = this.failureOf(error);
    }
    this.refresh();
  }

  private stopFailed(
    id: number,
    writing: string | undefined,
    error: unknown,
  ): void {
    if (this.closed || id !== this.generation || isAbortError(error)) {
      return;
    }
    if (writing) {
      this.stopped.delete(writing);
    }
    const { exchange } = this;
    if (exchange?.state === 'stopped') {
      exchange.state = 'waiting';
      this.waitForReply(exchange.id);
    }
    this.ignoresActivity = false;
    this.refresh();
  }

  /**
   * The agent could not write its reply, or did not start it in time: the question is
   * unanswered, and asking again asks it as a new question, under a new request id.
   */
  private agentCouldNotAnswer(): void {
    const writing = this.writingReply;
    if (writing) {
      this.stopped.add(writing);
    }
    const request = this.exchange ? undefined : this.answerAgainRequest();
    if (request) {
      this.exchange = new Exchange(++this.generation, request, this.received);
    }
    if (this.exchange) {
      this.exchange.state = 'unanswered';
    }
    this.clearReplyTimer();
    this.error = { message: COULD_NOT_ANSWER, cause: undefined };
  }

  /** What asks the agent again for the latest reply, or the latest question, when no question of this device's failed. */
  private answerAgainRequest(): Request | undefined {
    const last = this.received.at(-1);
    if (!last) {
      return undefined;
    }
    if (last.role !== 'user') {
      const index = this.received.length - 1;
      const prompt = this.received
        .slice(0, index)
        .reverse()
        .find((message) => message.role === 'user');
      return {
        kind: 'regenerate',
        message: last,
        messageId: randomUUID(),
        text: prompt?.text ?? '',
        attachments: [],
      };
    }
    return {
      kind: 'regenerate',
      messageId: randomUUID(),
      text: last.text,
      attachments: [],
    };
  }

  private waitForReply(id: number): void {
    this.clearReplyTimer();
    const timeout = this.replyTimeoutMs;
    if (
      timeout === null ||
      !Number.isFinite(timeout) ||
      timeout > MAX_TIMER_MS
    ) {
      return;
    }
    this.replyTimer = setTimeout(
      () => {
        this.replyTimer = undefined;
        const { exchange } = this;
        if (
          this.closed ||
          exchange?.id !== id ||
          exchange.state !== 'waiting'
        ) {
          return;
        }
        this.agentCouldNotAnswer();
        this.refresh();
      },
      Math.max(timeout, 0),
    );
  }

  private clearReplyTimer(): void {
    if (this.replyTimer !== undefined) {
      clearTimeout(this.replyTimer);
    }
    this.replyTimer = undefined;
  }

  /** The reply being written, as the channel last showed it. */
  private get writingReply(): string | undefined {
    const last = this.received.at(-1);
    return last && last.role !== 'user' && last.isGenerating
      ? last.id
      : undefined;
  }

  /** The message the transport fed under the id of `message`, which may be one shown with answers laid over it. */
  private find(message: AIMessage): AIMessage | undefined {
    return this.received.find((one) => one.id === message.id);
  }

  /**
   * Whether `message` can be answered again: the agent is not answering, nor switching it, and the
   * conversation is kept, as an incognito session's is not, so it has versions to go through.
   */
  private canAnswerAgain(message: AIMessage): boolean {
    const keeps =
      this.opened === undefined || this.opened.conversationId !== '';
    return (
      keeps &&
      !this.closed &&
      !isAnswering(this.state.getLatestValue().status) &&
      this.switching?.message.id !== message.id
    );
  }

  /**
   * Whether the agent's own reply asks the person to answer call `id`, as `status` says: only a
   * card that offers the answer, which `asksPerson` decided, can be answered. A step somebody
   * else posted under the call's id offers nothing, and is passed over.
   */
  private offered(
    id: string,
    status: 'awaiting_approval' | 'awaiting_authorization',
  ): boolean {
    return this.received.some((message) =>
      message.parts.some(
        (part) =>
          part.type === 'tool' &&
          part.call.id === id &&
          part.call.status === status &&
          (status === 'awaiting_approval'
            ? part.call.approval
            : part.call.authorization) !== undefined,
      ),
    );
  }

  /** Whether the sign-in of call `id` expired or failed and can be started again. */
  private offersRetry(id: string): boolean {
    return this.received.some((message) =>
      message.parts.some(
        (part) =>
          part.type === 'tool' &&
          part.call.id === id &&
          part.call.authorization?.canRetry,
      ),
    );
  }

  /** Starts sending an answer to call `id`, unless one is on its way already. */
  private deciding(id: string): boolean {
    if (this.decisions.get(id)?.isSending) {
      return false;
    }
    this.decisions.set(id, SENDING);
    this.refresh();
    return true;
  }

  /** Forgets the answer to call `id`: the router ignored it, or the person backed out. */
  private forget(id: string): void {
    if (this.decisions.delete(id)) {
      this.refresh();
    }
  }

  /**
   * Sends the person's answer to call `id` with `work`, which says whether it went: one that did
   * not, such as a sign-in the person backed out of, is forgotten, so they can answer again. One
   * that went shows on its way until the conversation shows the call carried on.
   */
  private answer(id: string, work: () => Promise<boolean>): void {
    const token = {};
    this.answering.set(id, token);
    void (async () => {
      try {
        const kept = await work();
        if (this.answering.get(id) === token) {
          this.answering.delete(id);
          if (!kept) {
            this.forget(id);
          }
        }
      } catch {
        if (this.answering.get(id) === token) {
          this.answering.delete(id);
          if (!this.closed && this.decisions.has(id)) {
            this.decisions.set(id, DECISION_FAILED);
            this.refresh();
          }
        }
      }
    })();
  }

  /** When call `id` began: when it was first seen, less how long it had run by then. */
  private began(
    id: string,
    status: AIToolCallStatus,
    durationMs: number | undefined,
  ): number | undefined {
    const known = this.startedAt.get(id);
    if (known !== undefined) {
      return known;
    }
    if (isFinished(status)) {
      return undefined;
    }
    const start = Date.now() - (durationMs ?? 0);
    this.startedAt.set(id, start);
    return start;
  }

  /** Why something failed, for a person: the connection's words when the session could not open. */
  private failureOf(error: unknown): Failure {
    const failure = failureOf(error);
    const { connection } = this;
    if (connection.kind === 'failed' && connection.cause === failure.cause) {
      return { message: connection.message, cause: failure.cause };
    }
    return reachedNothing(error)
      ? { message: OFFLINE_MESSAGE, cause: failure.cause }
      : failure;
  }

  /** Publishes what the conversation shows now, as one frozen value, unless nothing in it moved. */
  private refresh(): void {
    if (this.batching || this.closed) {
      return;
    }
    const current = this.state.getLatestValue();
    const exchange = this.exchange;
    const hidden =
      exchange?.state === 'waiting'
        ? exchange.hiddenIn(this.received)
        : undefined;
    const said = this.saidReply();
    const shown = this.received
      .filter(
        (message) =>
          !hidden?.has(message.id) &&
          !(this.stopped.has(message.id) && hasEmptyContent(message)),
      )
      .map((message) => this.overlay(message, message === said));
    const status = this.currentStatus(shown);
    const pending = this.pendingMessage();
    if (pending) {
      shown.push(pending);
    }
    const messages = sameItems(shown, current.messages)
      ? current.messages
      : Object.freeze(shown);
    const session = this.chat.state.getLatestValue().session;
    const sessionState = session?.state.getLatestValue();
    const calls = sessionState
      ? activeToolCalls(sessionState, this.startedAt, this.made, Date.now())
      : NO_CALLS;
    const isOffline =
      this.networkGone ||
      sessionState?.connection.kind === 'offline' ||
      (this.connection.kind === 'failed' && this.connection.isOffline);
    publishChanged(this.state, {
      connection: this.connection,
      messages,
      hasMessages: messages.length > 0,
      status: sameStatus(status, current.status) ? current.status : status,
      hasOlderMessages: this.hasOlderMessages,
      isOffline,
      activeToolCalls: sameItems(calls, current.activeToolCalls)
        ? current.activeToolCalls
        : Object.freeze(calls),
      session,
      isSwitchingBranch: this.switching !== undefined,
      ratings: current.ratings,
    });
  }

  /**
   * The latest reply once an agent on a call has written all of it, during the call and after. The
   * router keeps it open until the next one begins, as it does every reply the agent speaks.
   */
  private saidReply(): AIMessage | undefined {
    const session = this.chat.state.getLatestValue().session;
    const now = session?.state.getLatestValue();
    const last = this.received.at(-1);
    if (!last?.isGenerating || hasEmptyContent(last)) {
      return undefined;
    }
    if (now?.isOnCall) {
      this.replyOnCall = last.id;
    }
    return last.id === this.replyOnCall &&
      (now?.activity.kind ?? 'idle') === 'idle'
      ? last
      : undefined;
  }

  /** What the agent is doing about the latest question, as the kit's controller reads it. */
  private currentStatus(messages: readonly AIMessage[]): ThinkingStatus {
    const activity = this.activity;
    const label =
      activity?.state === AGENT_ACTIVITY_STATES.checkingExternalSources
        ? (activity.text ?? CHECKING_SOURCES)
        : undefined;
    if (this.exchange?.state === 'waiting') {
      return thinking(label);
    }
    const last = messages.at(-1);
    if (
      last &&
      last.role !== 'user' &&
      last.isGenerating &&
      !this.stopped.has(last.id)
    ) {
      return hasEmptyContent(last) ? thinking(label) : STREAMING;
    }
    if (
      activity &&
      activity.state !== AGENT_ACTIVITY_STATES.error &&
      (!last || last.role === 'user')
    ) {
      return thinking(label);
    }
    if (this.failedSwitch) {
      return failed(this.failedSwitch.failure, true);
    }
    if (this.failedLoad) {
      return failed(this.failedLoad, true);
    }
    if (this.error) {
      // Asking again helps a question that failed; an error with nothing to ask again is dismissed.
      return failed(this.error, this.exchange?.hasFailed === true);
    }
    return IDLE;
  }

  /** The question on its way, shown last under the same id until the conversation shows it. */
  private pendingMessage(): AIMessage | undefined {
    const exchange = this.exchange;
    const pending = exchange?.shownPending;
    if (!exchange || !pending || exchange.hasMessageArrived(this.received)) {
      return undefined;
    }
    if (this.pendingShown?.exchange === exchange) {
      return this.pendingShown.message;
    }
    const message: AIMessage = Object.freeze({
      id: PENDING_MESSAGE_ID,
      role: 'user',
      text: pending.text,
      isGenerating: false,
      isPending: true,
      parts: Object.freeze(
        pending.text
          ? [Object.freeze({ type: 'text', text: pending.text } as const)]
          : [],
      ),
      attachments: pending.attachments,
      responseId: undefined,
      branch: undefined,
      resentFrom: undefined,
      createdAt: new Date(exchange.at),
    });
    this.pendingShown = { exchange, message };
    return message;
  }

  /**
   * `message` with each answer on its way, or failed, on its call's card, and no longer being
   * written once the person stopped it or all of it `isSaid`.
   */
  private overlay(message: AIMessage, isSaid: boolean): AIMessage {
    const halted =
      message.isGenerating && (isSaid || this.stopped.has(message.id));
    let key = halted ? 'stopped' : '';
    for (const part of message.parts) {
      const decision =
        part.type === 'tool' ? this.decisions.get(part.call.id) : undefined;
      if (decision && part.type === 'tool') {
        key += `|${part.call.id}:${decision.isSending ? 'sending' : ''}${decision.failed ? 'failed' : ''}`;
      }
      if (part.type === 'tool' && this.dismissedSignIns.has(part.call.id)) {
        key += `|${part.call.id}:dismissed`;
      }
    }
    if (!key) {
      return message;
    }
    const known = this.overlaid.get(message);
    if (known?.key === key) {
      return known.message;
    }
    const parts = message.parts.map((part): MessagePart => {
      const decision =
        part.type === 'tool' ? this.decisions.get(part.call.id) : undefined;
      if (part.type !== 'tool') {
        return part;
      }
      const { call } = part;
      if (this.dismissedSignIns.has(call.id) && call.authorization?.canRetry) {
        return Object.freeze({
          type: 'tool',
          call: Object.freeze({
            ...call,
            authorization: Object.freeze({
              ...call.authorization,
              ...SIGN_IN_DISMISSED,
            }),
          }),
        });
      }
      if (!decision) {
        return part;
      }
      return Object.freeze({
        type: 'tool',
        call: Object.freeze({
          ...call,
          approval:
            call.approval && Object.freeze({ ...call.approval, ...decision }),
          authorization:
            call.authorization &&
            Object.freeze({ ...call.authorization, ...decision }),
        }),
      });
    });
    const made: AIMessage = Object.freeze({
      ...message,
      parts: Object.freeze(parts),
      ...(halted ? { isGenerating: false } : {}),
    });
    this.overlaid.set(message, { key, message: made });
    return made;
  }
}
