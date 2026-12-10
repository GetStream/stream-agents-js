import { StateStore } from '@stream-io/state-store';

import { VERSION, type StreamUser, type WebSocketLike } from './backend.js';
import { millisecondsOf } from './branches.js';
import { agentsLoggerSystem, described } from './logger.js';
import { ChatSocket, ChatRequestError } from './chat-socket.js';

export { ChatRequestError } from './chat-socket.js';

const logger = agentsLoggerSystem.getLogger('agents:stream');

/** Stream Chat's API, over HTTPS and its socket. */
export const CHAT_URL = 'https://chat.stream-io-api.com';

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
}

interface Subscription {
  unsubscribe(): void;
}

type Listener = (event: ChatEvent) => void;

/**
 * A connection to Stream Chat, as one user: its socket and the channels read through it.
 *
 * Holds only what a conversation with an agent needs: each channel's latest messages and the
 * pages before them, kept current by the socket's events. The socket is pinged, dialled again
 * when it drops or goes quiet, with a new token when the old one expired, and every channel on
 * screen is read again once it is back, for what it missed.
 */
export class ChatConnection {
  private readonly apiKey: string;
  private readonly transport: ChatTransport;
  private readonly baseURL: string;
  private readonly listeners = new Map<string, Set<Listener>>();
  private readonly channels = new Map<string, ChatChannel>();

  private socket: ChatSocket | undefined;
  private auth: ChatCredentials | undefined;
  private lifetime = new AbortController();
  private user: StreamUser | undefined;

  constructor(
    apiKey: string,
    transport: ChatTransport,
    options: ChatConnectionOptions = {},
  ) {
    this.apiKey = apiKey;
    this.transport = transport;
    this.baseURL = (options.baseURL ?? CHAT_URL).replace(/\/+$/, '');
  }

  /** Who the connection is as. */
  get userId(): string | undefined {
    return this.user?.id;
  }

  /**
   * Connects as `user`. `tokens` is asked for a token first, and again each time Stream Chat
   * says the one it has expired. Rejects when the first socket could not be opened.
   */
  async connectUser(
    user: StreamUser,
    tokens: string | (() => Promise<string>),
  ): Promise<void> {
    if (this.socket) throw new Error('the chat client is already connected');
    if (this.lifetime.signal.aborted) {
      this.channels.clear();
      this.lifetime = new AbortController();
    }
    const auth = new ChatCredentials(tokens, this.lifetime.signal);
    const socket = new ChatSocket({
      open: (url) => this.transport.openSocket(url),
      baseURL: this.baseURL,
      apiKey: this.apiKey,
      user,
      token: () => auth.get(),
      expire: (token, error) => auth.expire(token, error),
      event: (event) => this.dispatch(event),
      recovered: () => {
        for (const channel of this.channels.values()) channel.recover();
      },
    });
    this.user = user;
    this.auth = auth;
    this.socket = socket;
    try {
      await socket.connect();
    } catch (cause) {
      if (this.socket === socket) this.close();
      throw cause;
    }
  }

  async disconnectUser(): Promise<void> {
    this.close();
  }

  /** Also cancels an opening or refreshing client synchronously on sign-out. */
  close(reason = new Error('the chat connection was closed')): void {
    this.socket?.close(reason);
    this.lifetime.abort(reason);
    this.auth = undefined;
    this.socket = undefined;
    this.user = undefined;
    this.channels.clear();
    this.listeners.clear();
  }

  /** The channel `type:id`, one object per channel however often it is asked for. */
  channel(type: string, id: string): ChatChannel {
    const cid = `${type}:${id}`;
    let channel = this.channels.get(cid);
    if (!channel) {
      channel = new ChatChannel(this, type, id, this.lifetime.signal);
      this.channels.set(cid, channel);
    }
    return channel;
  }

  /** Calls `handler` with each event of `type` the socket delivers, before the channel's own. */
  on(type: string, handler: Listener): Subscription {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(handler);
    return { unsubscribe: () => set.delete(handler) };
  }

  /** @internal Sends one request to Stream Chat, with a fresh token if the one it had expired. */
  async post(
    path: string,
    body: Record<string, unknown>,
    options: { watch?: boolean } = {},
  ): Promise<Record<string, unknown>> {
    const { auth, socket, user } = this;
    const { signal } = this.lifetime;
    if (!auth || !socket || !user)
      throw new Error('the chat connection was closed');
    let retriedToken = false;
    for (;;) {
      const params = new URLSearchParams({
        api_key: this.apiKey,
        user_id: user.id,
      });
      const ready = options.watch ? socket.connectionId() : undefined;
      if (ready) params.set('connection_id', await ready);
      const token = await auth.get();
      // A refresh can outlive the socket whose ID we just obtained.
      if (ready && ready !== socket.connectionId()) continue;
      signal.throwIfAborted();
      const response = await this.transport.request(
        `${this.baseURL}${path}?${params.toString()}`,
        {
          method: 'POST',
          signal,
          headers: {
            Authorization: token,
            'Content-Type': 'application/json',
            'stream-auth-type': 'jwt',
            'X-Stream-Client': `stream-agents-js-v${VERSION}`,
          },
          body: JSON.stringify(body),
        },
      );
      const answer = (await (response.ok
        ? response.json()
        : response.json().catch(() => ({})))) as Record<string, unknown>;
      signal.throwIfAborted();
      if (response.ok) {
        return answer;
      }
      const code =
        typeof answer['code'] === 'number' ? answer['code'] : undefined;
      const message =
        typeof answer['message'] === 'string'
          ? answer['message']
          : `Stream Chat answered ${response.status}`;
      const error = new ChatRequestError(response.status, code, message);
      if (!retriedToken && auth.expire(token, error)) {
        retriedToken = true;
        continue;
      }
      throw error;
    }
  }

  private dispatch(event: ChatEvent): void {
    for (const type of [event.type, '*']) {
      for (const listener of [...(this.listeners.get(type) ?? [])]) {
        try {
          listener(event);
        } catch (cause) {
          logger.warn(`a chat listener threw (${described(cause)})`);
        }
      }
    }
    if (event.cid) {
      this.channels.get(event.cid)?.received(event);
    }
  }
}

/**
 * One channel of a `ChatConnection`: its messages in `state`, read with `watch` and
 * `loadOlder`, and kept current by the socket while the channel is watched.
 */
export class ChatChannel {
  readonly type: string;
  readonly id: string;
  readonly cid: string;
  readonly state = new StateStore<ChatChannelState>({
    messages: [],
    hasOlder: false,
    initialized: false,
  });

  private readonly connection: ChatConnection;
  private readonly handlers = new Map<string, Set<Listener>>();
  /** Events that arrived while a read was on its way, played again over what it brings. */
  private readonly reads = new Set<ChatEvent[]>();
  /** Bumped by each read of the latest page, so an older one that lands after it is dropped. */
  private generation = 0;
  private pageSize = 30;
  private active = 0;
  private readonly failedListeners = new Set<(error: Error) => void>();

  constructor(
    connection: ChatConnection,
    type: string,
    id: string,
    private readonly lifetime?: AbortSignal,
  ) {
    this.connection = connection;
    this.type = type;
    this.id = id;
    this.cid = `${type}:${id}`;
  }

  /** Whether a page of the channel has been read. */
  get initialized(): boolean {
    return this.state.getLatestValue().initialized;
  }

  /**
   * Calls `handler` with each event of `type` of this channel, just before `state` takes it in,
   * so whoever reads both hears of a change before it is published.
   */
  on(type: string, handler: Listener): Subscription {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(handler);
    return { unsubscribe: () => set.delete(handler) };
  }

  /**
   * Marks the channel as on screen until the returned function is called: it is read again each
   * time the socket comes back. `failed` hears of such a read that failed.
   */
  activate(failed?: (error: Error) => void): () => void {
    this.active += 1;
    if (failed) {
      this.failedListeners.add(failed);
    }
    let done = false;
    return () => {
      if (done) {
        return;
      }
      done = true;
      this.active -= 1;
      if (failed) {
        this.failedListeners.delete(failed);
      }
    };
  }

  /** Reads the latest page and follows the channel's events from now on. */
  async watch(limit: number = this.pageSize): Promise<void> {
    this.pageSize = limit;
    const generation = ++this.generation;
    const messages = await this.read({ limit }, true);
    if (generation !== this.generation || !messages) {
      return;
    }
    this.state.next({
      messages: messages.page,
      hasOlder: messages.fetched >= limit,
      initialized: true,
    });
    this.replay(messages.missed);
  }

  /** Reads the page before the oldest message held. */
  async loadOlder(limit: number = this.pageSize): Promise<void> {
    const oldest = this.state.getLatestValue().messages[0]?.id;
    if (!oldest) {
      return this.watch(limit);
    }
    const generation = this.generation;
    const messages = await this.read({ limit, id_lt: oldest }, false);
    if (generation !== this.generation || !messages) {
      return;
    }
    const { messages: held } = this.state.getLatestValue();
    const ids = new Set(held.map(({ id }) => id));
    this.state.partialNext({
      messages: [...messages.page.filter(({ id }) => !ids.has(id)), ...held],
      hasOlder: messages.fetched >= limit,
    });
    this.replay(messages.missed);
  }

  /** Drops the messages `ids` from what is held, as a rewind hides them. */
  removeMessages(ids: Iterable<string>): void {
    const dropped = new Set(ids);
    const { messages } = this.state.getLatestValue();
    const kept = messages.filter(({ id }) => !dropped.has(id));
    if (kept.length !== messages.length) {
      this.state.partialNext({ messages: kept });
    }
  }

  /** @internal Reads the channel again after the socket came back, if it is on screen. */
  recover(): void {
    if (this.active === 0) {
      return;
    }
    const reading = this.watch();
    const generation = this.generation;
    reading.catch((cause: unknown) => {
      if (generation !== this.generation || this.lifetime?.aborted) return;
      const error = cause instanceof Error ? cause : new Error(String(cause));
      for (const failed of [...this.failedListeners]) {
        failed(error);
      }
    });
  }

  /** @internal One event of this channel from the socket. */
  received(event: ChatEvent): void {
    for (const read of this.reads) {
      read.push(event);
    }
    for (const type of [event.type, '*']) {
      for (const listener of [...(this.handlers.get(type) ?? [])]) {
        try {
          listener(event);
        } catch (cause) {
          logger.warn(`a chat channel listener threw (${described(cause)})`);
        }
      }
    }
    this.apply(event);
  }

  private async read(
    messages: { limit: number; id_lt?: string },
    watch: boolean,
  ): Promise<
    | { page: ChatMessage[]; fetched: number; missed: readonly ChatEvent[] }
    | undefined
  > {
    this.lifetime?.throwIfAborted();
    const missed: ChatEvent[] = [];
    this.reads.add(missed);
    try {
      const answer = await this.connection.post(
        `/api/v2/chat/channels/${encodeURIComponent(this.type)}/${encodeURIComponent(this.id)}/query`,
        { state: true, watch, presence: false, messages },
        { watch },
      );
      const fetched = Array.isArray(answer['messages'])
        ? (answer['messages'] as unknown[]).filter(isMessage)
        : [];
      return {
        page: sorted(fetched.filter(shownInChannel)),
        fetched: fetched.length,
        missed,
      };
    } finally {
      this.reads.delete(missed);
    }
  }

  private replaceMessages(messages: readonly ChatMessage[]): void {
    if (messages !== this.state.getLatestValue().messages) {
      this.state.partialNext({ messages });
    }
  }

  /** Plays the events that arrived during a read again, over what the read brought. */
  private replay(missed: readonly ChatEvent[]): void {
    for (const event of missed) {
      this.apply(event);
    }
  }

  private apply(event: ChatEvent): void {
    const state = this.state.getLatestValue();
    if (!state.initialized) {
      return;
    }
    const message = event.message;
    switch (event.type) {
      case 'message.new':
      case 'message.updated':
      case 'message.undeleted':
        if (message && isMessage(message) && shownInChannel(message)) {
          this.replaceMessages(
            placed(state.messages, message, event.type === 'message.new'),
          );
        }
        return;
      case 'message.deleted':
        if (!message || !isMessage(message)) {
          return;
        }
        if (event['hard_delete'] === true) {
          this.removeMessages([message.id]);
        } else {
          this.replaceMessages(placed(state.messages, message, false));
        }
        return;
      case 'channel.truncated':
        this.state.partialNext({ messages: [], hasOlder: false });
        return;
      default:
        return;
    }
  }
}

/**
 * `messages` with `message` in place of the one of its id, or, when `add` is set and none is held,
 * where its `created_at` puts it.
 */
function placed(
  messages: readonly ChatMessage[],
  message: ChatMessage,
  add: boolean,
): readonly ChatMessage[] {
  const index = messages.findIndex(({ id }) => id === message.id);
  if (index >= 0) {
    const next = [...messages];
    next[index] = message;
    return next;
  }
  if (!add) {
    return messages;
  }
  const at = millisecondsOf(message['created_at']);
  let insertAt = messages.length;
  while (
    insertAt > 0 &&
    millisecondsOf(messages[insertAt - 1]?.['created_at']) > at
  ) {
    insertAt -= 1;
  }
  return [...messages.slice(0, insertAt), message, ...messages.slice(insertAt)];
}

function sorted(messages: ChatMessage[]): ChatMessage[] {
  return messages
    .map((message, index) => ({
      message,
      index,
      at: millisecondsOf(message['created_at']),
    }))
    .sort((a, b) => a.at - b.at || a.index - b.index)
    .map(({ message }) => message);
}

/** Whether a message is the channel's own rather than only a thread's. */
function shownInChannel(message: ChatMessage): boolean {
  return !message['parent_id'] || message['show_in_channel'] === true;
}

function isMessage(value: unknown): value is ChatMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { id?: unknown }).id === 'string'
  );
}

/** Coalesces refreshes across HTTP and WebSocket requests for one user. */
class ChatCredentials {
  private pending: Promise<string> | undefined;
  private current: string | undefined;
  private refused: { token: string; error: ChatRequestError } | undefined;

  constructor(
    private readonly source: string | (() => Promise<string>),
    private readonly signal: AbortSignal,
  ) {}

  get(): Promise<string> {
    if (this.signal.aborted) return Promise.reject(this.signal.reason);
    if (this.current !== undefined) return Promise.resolve(this.current);
    this.pending ??= this.load().finally(() => {
      this.pending = undefined;
    });
    return this.pending;
  }

  private async load(): Promise<string> {
    let cancel!: () => void;
    const closed = new Promise<never>((_, reject) => {
      cancel = () => reject(this.signal.reason);
      this.signal.addEventListener('abort', cancel, { once: true });
    });
    try {
      const token = await Promise.race([
        closed,
        typeof this.source === 'string' ? this.source : this.source(),
      ]);
      this.signal.throwIfAborted();
      if (this.refused?.token === token) throw this.refused.error;
      this.current = token;
      this.refused = undefined;
      return token;
    } finally {
      this.signal.removeEventListener('abort', cancel);
    }
  }

  expire(token: string, error: ChatRequestError): boolean {
    if (error.code !== 40 || typeof this.source === 'string') return false;
    if (this.current === token) {
      this.refused = { token, error };
      this.current = undefined;
    }
    return true;
  }
}
