import type { AgentChatMessage } from '../agent-chat/types.js';
import type { ImageSource } from '../../session/responses/types.js';

/**
 * The shapes Stream's AI components take for a conversation's transport: `AIConversationController`
 * in `stream-chat-react-native` and `stream-chat-react`. Declared here rather than imported, so
 * this package depends on neither: a value of these shapes is one of theirs.
 */

/** What the agent says it is doing, with the state names of Stream Chat's AI indicator. */
export interface AgentTransportActivity {
  state: string;
  text?: string;
}

/** Where the transport tells the conversation what it holds. */
export interface AgentTransportFeed<Message> {
  /**
   * The controller's own. The transport feeds it from `connect` until what `connect` returned is
   * called, rather than by this, which a controller may only set once `connect` has returned.
   */
  readonly isConnected: boolean;
  updateMessages(messages: readonly Message[]): void;
  updateHasOlderMessages(hasOlderMessages: boolean): void;
  updateActivity(activity: AgentTransportActivity | undefined): void;
}

/** What the person asks of the agent. */
export interface AgentTransportRequest<Message = unknown> {
  /** `message`, `regenerate` or `edit`, or a kind of the app's own, sent like a message. */
  kind: string;
  /**
   * For a `regenerate`, the reply to answer again; for an `edit`, the person's message to ask
   * differently. A `regenerate` without one retries a question the agent couldn't answer.
   */
  message?: Message | undefined;
  /** An id for the person's message, which a retry keeps. */
  messageId: string;
  text: string;
  /** The files the person picked, on this device. */
  attachments: readonly unknown[];
  /** The option picked in the composer, such as thinking harder. */
  chatOption?: { id: string } | undefined;
  /**
   * What the composer held besides. A generated-UI action travels as `custom.uiAction`, a voice
   * note for the model as `custom.audio`, an `AudioSource`, and a file for it to read as
   * `custom.files`, a list of one `FileSource`.
   */
  custom?: Record<string, unknown> | undefined;
}

/** How the conversation reaches the agent. */
export interface AgentTransport<Message> {
  connect(feed: AgentTransportFeed<Message>): () => void;
  send(request: AgentTransportRequest<Message>): Promise<void>;
  stop(): Promise<void>;
  loadOlderMessages(): Promise<void>;
  /**
   * Shows the alternative before or after `message`, the ‹ i/n › of its `branch`. Present, it
   * has the controller offer regenerate on every reply and edit on every person's message.
   * Once `signal` aborts, it shows nothing of that version.
   */
  switchBranch?: (
    message: Message,
    to: 'previous' | 'next',
    signal?: AbortSignal,
  ) => Promise<void>;
}

export interface AgentChatTransportOptions<
  M extends AgentChatMessage,
  Message,
> {
  /**
   * Makes a Stream message the kit's message: `fromStreamMessage` in `stream-chat-react`,
   * `createFromStreamMessage()` in `stream-chat-react-native`. `reasoningText` is each reply's
   * whole thinking, from its live updates.
   */
  adapt(
    message: M,
    reasoningText: (messageId: string, stepId: string) => string | undefined,
  ): Message;
  /**
   * Reads the files the person picked as images for the model, such as data URIs of shrunk
   * photos. Without it, a request with attachments is refused.
   */
  images?(attachments: readonly unknown[]): Promise<ImageSource[]>;
  /** The reasoning effort a composer option asks for, such as `high` for thinking harder. */
  reasoningEffort?(chatOption: { id: string } | undefined): string | undefined;
  /** What the activity says while skills run. Defaults to "Working on trip planning" and the like. */
  workingText?(skills: readonly string[]): string | undefined;
  /**
   * What the conversation says when the agent couldn't write its reply, by the part that failed.
   * Undefined, the default, leaves the kit's own translated text: the router's own is a provider's
   * raw error, which isn't for people to read.
   */
  failedText?(context: string): string | undefined;
}
