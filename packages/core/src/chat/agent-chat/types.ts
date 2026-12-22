import type {
  AudioSource,
  FileSource,
  ImageSource,
  UIAction,
} from '../../session/responses/types.js';
import type { Session } from '../../session/session.js';

/**
 * Opens a conversation's session: carries on `sessionId`, or starts a new conversation without
 * one. Usually `sessions.attach(id, { tools })` or `sessions.create({ tools, … })`.
 */
export type OpenAgentSession = (
  sessionId: string | undefined,
) => Promise<Session>;

/**
 * What the agent is doing besides what its reply shows, from the session's socket:
 *
 * - `thinking`: the model is answering.
 * - `working`: skills are running, named in `skills`.
 * - `failed`: the agent couldn't write its reply. `context` is the part of the agent that failed,
 *   as the router names it (`llm`, or empty when it named none). It lasts until the agent answers
 *   again.
 */
export type AgentActivity =
  | { readonly kind: 'thinking' }
  | { readonly kind: 'working'; readonly skills: readonly string[] }
  | { readonly kind: 'failed'; readonly context: string };

/** A Stream Chat message, as this package's own chat client or stream-chat 9 or 10 hands it over. */
export interface AgentChatMessage {
  readonly id: string;
}

export interface AgentChatOptions {
  /** The conversation to carry on, or undefined for a new one. */
  sessionId?: string | undefined;
  /** Opens the session, the first time something needs it. */
  open: OpenAgentSession;
  /** How many messages are read at a time. */
  pageSize?: number;
  /**
   * @internal Lets go of a session in place of the chat's own choice between deleting, detaching
   * and ending it: `done` once the chat is done with it, on `close` or when it closed while the
   * session opened, and otherwise because its channel could not be read, to be opened again.
   * `created` says the opening created it, as a new conversation. With it, the chat never
   * deletes a session: whoever opens it decides what becomes of it. A session this client put on
   * a call is still ended on `close`, whatever it says, so the agent isn't left on the line.
   */
  release?: (
    session: Session,
    done: boolean,
    created: boolean,
  ) => Promise<void>;
}

/** What `send` takes besides the text. */
export interface AgentChatSendOptions {
  images?: ImageSource[];
  /** A voice note to answer, which the text may then leave empty. */
  audio?: AudioSource;
  /** A PDF or a Word document to read. One per question, and none beside `audio`. */
  files?: FileSource[];
  reasoningEffort?: string;
  /** What the person did in a reply's generated UI, which the text says in their words. */
  uiAction?: UIAction;
  /** The id the router answers the question once under, and stores the person's message under. */
  requestId?: string;
}
