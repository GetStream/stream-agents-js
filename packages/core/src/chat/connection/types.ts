import type { WebSocketLike } from '../../backend/options.js';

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

/** How the connection reaches Stream Chat: the backend's fetch and WebSocket. */
export interface ChatTransport {
  request(url: string, init: RequestInit): Promise<Response>;
  openSocket(url: string): WebSocketLike;
}

export interface ChatConnectionOptions {
  /** Stream Chat's base URL, for a test or a proxy. */
  baseURL?: string;
  /** How long Stream Chat has to accept a socket before it is given up on, in milliseconds. */
  connectTimeoutMs?: number;
  /** How long Stream Chat has to answer a request before it fails, in milliseconds. */
  requestTimeoutMs?: number;
}

export interface Subscription {
  unsubscribe(): void;
}

export type Listener = (event: ChatEvent) => void;
