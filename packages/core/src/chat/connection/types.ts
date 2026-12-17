import type { CoordinatorSocketState } from '@stream-io/ws';

/** One message, as Stream Chat's API sends it: the app's own fields under `custom`. */
export type ChatMessage = Readonly<Record<string, unknown>> & {
  readonly id: string;
};

/** One event from Stream Chat's socket. */
export interface ChatEvent {
  readonly type: string;
  readonly cid?: string;
  readonly message?: ChatMessage;
  readonly [field: string]: unknown;
}

/** What a channel holds: its top-level messages, oldest first. */
export type ChatChannelState = {
  readonly messages: readonly ChatMessage[];
  /** Whether the channel has messages before the oldest one held. */
  readonly hasOlder: boolean;
  /** Whether a page of the channel has been read. */
  readonly initialized: boolean;
};

/**
 * Where the socket to Stream Chat is: `idle` before a sign-in, then `connecting`,
 * `authenticating`, `connected`, `reconnecting`, `offline` or `closed`, as
 * `@stream-io/ws` says them.
 */
export type ChatConnectionState = CoordinatorSocketState;

export interface ChatConnectionOptions {
  /** Sends a request to Stream Chat: the backend's fetch. */
  request: (url: string, init: RequestInit) => Promise<Response>;
  /** Stream Chat's base URL, for a test or a proxy. */
  baseURL?: string;
  /**
   * How long Stream Chat has to accept a socket, and how long `connectUser` waits for the first
   * one, in milliseconds.
   */
  connectTimeoutMs?: number;
  /** How long Stream Chat has to answer a request before it fails, in milliseconds. */
  requestTimeoutMs?: number;
}

export interface Subscription {
  unsubscribe(): void;
}

export type Listener = (event: ChatEvent) => void;
