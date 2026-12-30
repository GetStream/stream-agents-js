import type {
  AudioSource,
  FileSource,
  ImageSource,
  UIAction,
} from '../session/responses/types.js';
import type { ConsentConfirmation } from '../session/consent.js';
import type { Session } from '../session/session.js';
import type { CreateSessionOptions } from '../resources/sessions/types.js';
import type { Tools } from '../tools/tools.js';

/**
 * A conversation with an agent as a screen shows it, the counterpart of `AgentSessionState` in
 * Swift's `StreamAgentsCore` and Kotlin's `stream-agents-android-ui`: what Stream Agents' React
 * components (`@stream-io/stream-agents-react`) read, and what an app's own views read too.
 *
 * The names follow Swift's, but for the tool call's: `ToolCall`, `ToolCallStatus` and
 * `ToolApproval` are already this package's (a session's socket state, and a tool's own
 * question), so a reply's tool call is an `AIToolCall`, as its message is an `AIMessage`.
 */

/** Who wrote an `AIMessage`. */
export type MessageRole = 'user' | 'assistant';

/** What a message carries besides its text: a photo, an audio note, a video or a file. */
export type MessageAttachment = {
  readonly kind: 'image' | 'audio' | 'video' | 'file';
  /** Where it is: a web URL, or a data or object URL of something the device holds. */
  readonly url: string | undefined;
  readonly name: string | undefined;
  /** Its size, in bytes. */
  readonly size: number | undefined;
  /** Its media type, such as `application/pdf`. */
  readonly mimeType: string | undefined;
  /** What else Stream Chat keeps for it. */
  readonly extraData: Readonly<Record<string, unknown>>;
  /**
   * A photo's or a video's width and height, in pixels, when they are known, so a view can give
   * it its place before it loads.
   */
  readonly width?: number | undefined;
  readonly height?: number | undefined;
  /** A video's or a sound's length, in seconds, when it is known. */
  readonly duration?: number | undefined;
  /** A picture of a video to show until it plays, when there is one. */
  readonly thumbnailUrl?: string | undefined;
};

/**
 * Where a tool call is, as a reply shows it. A status the router added after this SDK shipped
 * is kept as it came and counts as still running, so a `switch` on it needs a `default`. A call
 * waiting for its device to run it (`awaiting_client`) is, for the person, `running`.
 */
export type AIToolCallStatus =
  | 'running'
  | 'awaiting_approval'
  | 'awaiting_authorization'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | (string & {});

/**
 * A tool's question to the person before its call runs, for an approval card. `isSending` is
 * true while their answer is on its way, and `failed` once it could not be sent, so they can
 * answer again. Only on the agent's own reply, and only for the person the step waits for.
 */
export type AIToolApproval = {
  /** The call's id, which `decideTool` answers. */
  readonly id: string;
  readonly title: string;
  readonly message: string;
  /** The model's own words for why it wants the call. */
  readonly reason: string | undefined;
  /** The router's label for the button that allows it, or undefined for the view's own. */
  readonly allowTitle: string | undefined;
  /** The router's label for the button that declines it, or undefined for the view's own. */
  readonly declineTitle: string | undefined;
  /**
   * What the call will send, as the agent wrote it, so nothing is allowed blind: `toolArgumentsText`
   * shows it to a person. The router shows arguments of up to 512 bytes; longer ones it sums up in
   * `message` instead, and a call it shows none for leaves this undefined.
   */
  readonly arguments?: unknown;
  /** How the person answered, once the reply says they did. An open set. */
  readonly decision: 'allowed' | 'declined' | (string & {}) | undefined;
  readonly isSending: boolean;
  readonly failed: boolean;
};

/**
 * A sign-in a connector's call waits for, for a card that offers it. Only on the agent's own
 * reply, and only for the person the step waits for: `connectTool` opens the page that reply
 * names, never one a card hands it.
 */
export type AIToolAuthorization = {
  /** The call's id, which `connectTool` and `declineToolAuthorization` answer. */
  readonly id: string;
  readonly title: string;
  /** The connector's name for people, such as `GitHub`, else its id, such as `github`, when the router gives either. */
  readonly providerName: string | undefined;
  readonly message: string;
  /** The page to sign in at, or undefined while the reply shows none. */
  readonly url: string | undefined;
  /** The router's label for the connect button, or undefined for the view's own. */
  readonly connectTitle: string | undefined;
  /** The router's label for the decline button, or undefined for the view's own. */
  readonly declineTitle: string | undefined;
  /** How the sign-in ended, once it did: `connected`, `declined`, `expired` or `failed`. An open set. */
  readonly status: string | undefined;
  readonly isSending: boolean;
  readonly failed: boolean;
  /** Whether a sign-in that expired or failed can be started again: `retryToolAuthorization`. */
  readonly canRetry: boolean;
};

/**
 * A tool call, as a reply's part or while the agent works on an answer
 * (`AgentSessionStateValue.activeToolCalls`).
 */
export type AIToolCall = {
  readonly id: string;
  /** The tool's name. */
  readonly name: string;
  /** What to call it for a person: the title its tool was declared with, or its name in words. */
  readonly title: string;
  readonly status: AIToolCallStatus;
  /** More about it, such as how it is going. */
  readonly detail: string | undefined;
  /** When it began, as this device saw it, in milliseconds since the epoch. */
  readonly startedAt: number | undefined;
  /** How long it took once it ended, or how long it had run when last reported. */
  readonly durationMs: number | undefined;
  /** Who runs it: the agent's backend (`server`) or a device (`client`). An open set. */
  readonly executor: 'server' | 'client' | (string & {});
  readonly approval: AIToolApproval | undefined;
  readonly authorization: AIToolAuthorization | undefined;
};

/** A round of the model's thinking on a reply. */
export type ReasoningPart = {
  readonly type: 'reasoning';
  /** `r1`, `r2` and on, numbered across the reply. */
  readonly id: string;
  /** The thinking: whole once the live updates brought it, else the reply's own excerpt. */
  readonly text: string;
  /** A one-line summary, once the round is done. */
  readonly summary: string | undefined;
  readonly isStreaming: boolean;
  /** How long the model thought, once it is done. */
  readonly durationMs: number | undefined;
};

/** A tool call the reply made, in the order it made it. */
export type ToolPart = { readonly type: 'tool'; readonly call: AIToolCall };

/** The reply's text, in Markdown. */
export type TextPart = { readonly type: 'text'; readonly text: string };

/** The interactive UI the agent wrote for the reply. */
export type UIPart = {
  readonly type: 'ui';
  /** `openui` or `a2ui`. An open set. */
  readonly format: string;
  /** A program's text as it is, or JSON as JSON text. */
  readonly content: string;
  /** Whether the agent is still writing it. */
  readonly isStreaming: boolean;
  readonly version: string | undefined;
};

/** A page the reply cites, such as a search result: only an `http` or `https` one. */
export type SourcePart = {
  readonly type: 'source';
  readonly id: string;
  readonly title: string;
  readonly url: string;
  /** What the reply took from it. */
  readonly citation: string | undefined;
};

/**
 * A step of the reply this SDK does not read, such as an attachment kind `ai_*` added after it
 * shipped: kept with its fields, for a view of the app's own.
 */
export type OtherPart = {
  readonly type: 'other';
  readonly id: string;
  /** The attachment's type, such as `ai_citation`. */
  readonly kind: string;
  readonly payload: Readonly<Record<string, unknown>>;
};

/**
 * One part of an `AIMessage`, in the order the reply has them: its rounds of thinking, tool
 * calls and other steps, then its text, its UI and the sources it cites. A union that can grow,
 * so a `switch` on `type` needs a `default`.
 */
export type MessagePart =
  ReasoningPart | ToolPart | TextPart | UIPart | SourcePart | OtherPart;

/**
 * Which version of a message shows, when the reply was written again (`reply`) or the person's
 * question edited (`question`). `index` runs from 1 to `count`; `switchBranch` shows another.
 */
export type MessageBranch = {
  readonly index: number;
  readonly count: number;
  readonly of: 'reply' | 'question';
};

/** How the person rated a reply. */
export type MessageRating = 'positive' | 'negative';

/** One message of an `AgentSessionState`'s conversation. */
export type AIMessage = {
  /** What a list keys the message by. */
  readonly id: string;
  readonly role: MessageRole;
  readonly text: string;
  /** Whether the agent is still writing it. */
  readonly isGenerating: boolean;
  /**
   * Whether it is the person's question on its way, shown until its channel has it. Every
   * question shows under the same id while it is on its way.
   */
  readonly isPending: boolean;
  readonly parts: readonly MessagePart[];
  readonly attachments: readonly MessageAttachment[];
  /** The agent response it belongs to, which branches go through. */
  readonly responseId: string | undefined;
  /** Which of its versions it is, when it has several. */
  readonly branch: MessageBranch | undefined;
  /**
   * The agent's turns a reply was written in, such as the one a voice call's `waitingInChat`
   * names. Undefined for what the person wrote, and for a reply that names none.
   */
  readonly turnIds?: readonly string[] | undefined;
  /** The id of the message it copies, when the router sent it again bringing a version back. */
  readonly resentFrom: string | undefined;
  readonly createdAt: Date | undefined;
};

/**
 * What the agent is doing about the latest question, for an indicator. A union that can grow,
 * so a `switch` on `kind` needs a `default`.
 *
 * - `thinking`: the agent works on the answer before any of it shows; `label` says on what,
 *   such as "Working on web search".
 * - `streaming`: the reply is being written.
 * - `error`: the question did not get through, or the agent could not answer it. `canRetry`
 *   says whether asking again can help: a question that failed to send is sent again as it was,
 *   and one the agent could not answer, or did not start answering in time, is asked again as
 *   a new question. An error with nothing to ask again is only dismissed.
 */
export type ThinkingStatus =
  | { readonly kind: 'idle' }
  | { readonly kind: 'thinking'; readonly label: string | undefined }
  | { readonly kind: 'streaming' }
  | {
      readonly kind: 'error';
      readonly message: string;
      readonly cause: Error | undefined;
      readonly canRetry: boolean;
    };

/**
 * Where an `AgentSessionState` is with its session. A union that can grow, so a `switch` on
 * `kind` needs a `default`.
 *
 * - `idle`: nothing is open yet; the first question, `open()` or voice opens the session.
 * - `failed`: the session could not be opened. `message` is for a person, `isOffline` says the
 *   device could not reach the network, and `retry()` tries again.
 */
export type SessionConnectionState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'connecting' }
  | { readonly kind: 'ready' }
  | {
      readonly kind: 'failed';
      readonly message: string;
      readonly cause: Error | undefined;
      readonly isOffline: boolean;
    };

/**
 * How a voice call ended: `ended` once it was joined, `cancelled` when the person hung up before
 * that, and `failed` when it could not be joined. A set that can grow.
 */
export type VoiceCallOutcome = 'ended' | 'cancelled' | 'failed';

/** A voice call made from this device in the conversation, once it is over. */
export type VoiceCallRecord = {
  readonly id: string;
  readonly outcome: VoiceCallOutcome;
  /** How long it lasted, in milliseconds: undefined for one that was never joined. */
  readonly durationMs: number | undefined;
  readonly endedAt: Date;
  /**
   * Where it shows, set as something is asked or another call starts: after the turn of the
   * person's question `questionId`, which is undefined where nothing had been asked before, and
   * right after the message `messageId` where a call followed. Until then it shows after the latest
   * message, so the last words of the call, which can arrive after it, stay above it.
   */
  readonly after:
    | {
        readonly questionId: string | undefined;
        readonly messageId?: string | undefined;
      }
    | undefined;
};

/** The voice calls of an `AgentSessionState`: `state.voiceCalls`. */
export type VoiceCallsValue = {
  /** Oldest first. Kept on this device, while the conversation is open. */
  readonly calls: readonly VoiceCallRecord[];
  /** Whether a call is up on this device: from when it is started until it is over. */
  readonly isLive: boolean;
};

/** What an `AgentSessionState` shows: `state.state`. */
export type AgentSessionStateValue = {
  readonly connection: SessionConnectionState;
  /**
   * The conversation, oldest first: the question being sent last (`isPending`), and each tool
   * call's answer on its way, or failed, on its card. While a reply is written again, or an
   * edited question answered again, what it replaces is left out until the new reply starts.
   */
  readonly messages: readonly AIMessage[];
  /** Whether the conversation has any message. */
  readonly hasMessages: boolean;
  readonly status: ThinkingStatus;
  /** Whether the channel holds messages before the oldest one loaded: `loadOlderMessages()`. */
  readonly hasOlderMessages: boolean;
  /** Whether the device lost the network, or the session failed for want of it. */
  readonly isOffline: boolean;
  /**
   * The tool calls of the answer the agent is working on, every one since the person last
   * spoke, before they show on its reply: all of them until the agent starts to talk; then only
   * those running, waiting on the person, or failed; none once the answer is done.
   */
  readonly activeToolCalls: readonly AIToolCall[];
  /** The session, once it is open. */
  readonly session: Session | undefined;
  /** Whether another version of a message is on its way (`switchBranch`). */
  readonly isSwitchingBranch: boolean;
  /** How the person rated replies on this device, by the reply's id. */
  readonly ratings: Readonly<Record<string, MessageRating>>;
};

/**
 * Opens the session an `AgentSessionState` follows, and opens it again when it could not be or
 * its socket stopped for good. `sessionId` is the conversation to carry on, once there is one:
 * attach to it (`agent.sessions.attach`) rather than creating another, or the conversation shown
 * starts over.
 */
export type CreateAgentSession = (
  sessionId: string | undefined,
) => Promise<Session>;

/** What an `AgentSessionState` is made with. */
export type AgentSessionStateOptions = {
  /**
   * The conversation to carry on, by its session's id, when made from an agent: the session is
   * attached rather than created. Undefined starts a new one.
   */
  sessionId?: string | undefined;
  /** The app's tools, which a session made from an agent is opened with. */
  tools?: Tools | undefined;
  /** What a session made from an agent is created with beside `tools`, such as `{ incognito: true }`. */
  session?: Omit<CreateSessionOptions, 'tools'> | undefined;
  /**
   * Whether `close()` ends the session. False detaches it instead, for a conversation the person
   * comes back to. Defaults to false for an attached `sessionId` or `fromSession`, true for
   * newly created sessions and custom openers. A conversation `switchTo` carries on is always
   * detached. Calls started here still end.
   */
  closeOnDispose?: boolean | undefined;
  /**
   * Whether the session opens at once. False leaves `connection` `idle` until the first
   * question, `open()`, or voice opens it. True by default.
   */
  startsImmediately?: boolean | undefined;
  /**
   * Opens a connector's sign-in page and says whether the person signed in, such as a popup
   * that comes back to the session's `returnUrl`. Without it, a sign-in fails on its card. The
   * page carries its handoff token in its fragment (`#handoff_token=`), which no server sees: a
   * native app's web authentication session opens it as it is, and a page's popup hands the
   * token to the launch page once that asks for it. False takes the answer back, so the card
   * offers it again.
   *
   * A sign-in the router holds until the app confirms it (the app policy's
   * `require_consent_confirmation`) comes back with the status `awaiting_confirmation`: resolve
   * with what confirms it, as `popupSignIn` and `authSessionSignIn` do and
   * `readConnectorSignInResult` reads it, and the state confirms it on the session.
   */
  signIn?:
    ((url: string) => Promise<boolean | ConsentConfirmation>) | undefined;
  /** How many of the channel's messages are read at a time. */
  pageSize?: number | undefined;
  /**
   * How long, once the agent has a question, it may take to start its reply or say what it is
   * doing before the question shows as failed, in milliseconds. Five minutes by default; null
   * waits as long as it takes.
   */
  replyTimeoutMs?: number | null | undefined;
};

/** What a question is asked with beside its text. */
export type AgentSessionResponseOptions = {
  /** Photos for the model, such as data URIs of shrunk pictures. */
  images?: readonly ImageSource[] | undefined;
  /** A voice note for the model to answer, such as a data URI of a recording: the text may then be empty. */
  audio?: AudioSource | undefined;
  /**
   * A file for the agent to read, a PDF or a Word document: the text may then be empty. One per
   * question, and none beside `audio`.
   */
  files?: readonly FileSource[] | undefined;
  /** How long the model may think first, one of the efforts the session's model accepts. */
  reasoningEffort?: string | undefined;
  /** What the person did in the UI an earlier reply showed, which the text says in their words. */
  uiAction?: UIAction | undefined;
};

/** What a preview shows and how it answers: `AgentSessionState.preview`. */
export type AgentSessionPreviewOptions = {
  messages?: readonly AIMessage[] | undefined;
  status?: ThinkingStatus | undefined;
  activeToolCalls?: readonly AIToolCall[] | undefined;
  connection?: SessionConnectionState | undefined;
  isOffline?: boolean | undefined;
  /**
   * How the agent answers a question: its reply is written a word at a time after a moment's
   * thinking, and `interrupt()` stops it. Null answers nothing.
   */
  reply?: ((question: string) => Promise<string>) | null | undefined;
};

/** @internal What answers an `AgentSessionState`'s actions: a session, or for a preview, a script. */
export interface Driver {
  /** The conversation it follows: another object once `reset` moved it to another one. */
  readonly conversation: object;
  send(text: string, options: AgentSessionResponseOptions): void;
  open(): void;
  interrupt(): void;
  retry(): void;
  clearError(): void;
  loadOlderMessages(): Promise<boolean>;
  decideTool(toolCallId: string, allowed: boolean): void;
  connectTool(toolCallId: string): void;
  declineToolAuthorization(toolCallId: string): void;
  canRegenerate(reply: AIMessage): boolean;
  canEdit(message: AIMessage): boolean;
  regenerate(
    reply: AIMessage,
    options: Pick<AgentSessionResponseOptions, 'reasoningEffort'>,
  ): void;
  edit(
    message: AIMessage,
    text: string,
    options: Pick<AgentSessionResponseOptions, 'reasoningEffort'>,
  ): void;
  switchBranch(message: AIMessage, to: 'previous' | 'next'): void;
  sessionOnCall(): Promise<Session>;
  callLeft(): Promise<void>;
  /**
   * Follows the conversation `sessionId` names, or a new one, in place of this one. The one it
   * follows already it stays in.
   */
  reset(sessionId?: string): Promise<void>;
  close(): Promise<void>;
}
