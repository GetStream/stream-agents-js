import {
  CoordinatorSocket,
  CoordinatorSocketError,
  type CoordinatorSocketState,
  TokenManager,
} from '@stream-io/ws';
import { StateStore } from '@stream-io/state-store';

import { VERSION, type StreamUser } from './backend.js';
import { millisecondsOf } from './branches.js';
import { agentsLoggerSystem, described } from './logger.js';
import { network } from './reconnect.js';

const logger = agentsLoggerSystem.getLogger('agents:stream');

/** Stream Chat's API, over HTTPS and its socket. */
export const CHAT_URL = 'https://chat.stream-io-api.com';

/** Stream Chat's error code for an expired token. */
const TOKEN_EXPIRED = 40;
const CONNECT_TIMEOUT_MS = 10_000;
const REQUEST_TIMEOUT_MS = 30_000;
/** The events after which a channel is no longer the user's to read. */
const LEAVES_CHANNEL = new Set([
  'channel.deleted',
  'notification.channel_deleted',
  'notification.removed_from_channel',
]);
/** The socket's own events, which say nothing about a channel. */
const OF_THE_SOCKET = new Set(['connection.ok', 'connection.error']);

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

interface Subscription {
  unsubscribe(): void;
}

type Listener = (event: ChatEvent) => void;

const IDLE: ChatConnectionState = Object.freeze({ kind: 'idle' });

/** A request Stream Chat refused. */
export class ChatRequestError extends Error {
  readonly status: number;
  readonly code: number | undefined;

  constructor(status: number, code: number | undefined, message: string) {
    super(message);
    this.name = 'ChatRequestError';
    this.status = status;
    this.code = code;
  }
}

/**
 * A connection to Stream Chat, as one user: its socket and the channels read through it.
 *
 * Holds only what a conversation with an agent needs: each channel's latest messages and the
 * pages before them, kept current by the socket's events. The socket is a `CoordinatorSocket`,
 * which pings it, dials it again when it drops or goes quiet, and gets a new token when the old
 * one expired. Every channel on screen is read again once the socket is back, for what it missed.
 */
export class ChatConnection {
  /** Where the socket is. `idle` until somebody signs in. */
  readonly state = new StateStore<ChatConnectionState>(IDLE);

  private readonly apiKey: string;
  private readonly request: ChatConnectionOptions['request'];
  private readonly baseURL: string;
  private readonly connectTimeoutMs: number;
  private readonly requestTimeoutMs: number;
  private readonly listeners = new Map<string, Set<Listener>>();
  private readonly channels = new Map<string, ChatChannel>();

  private user: StreamUser | undefined;
  private tokens: TokenManager | undefined;
  private socket: CoordinatorSocket<ChatEvent> | undefined;
  private stopSocket: (() => void) | undefined;
  private closed = false;
  /** Bumped by each sign-in and sign-out, so what a request brings after either is dropped. */
  private session = 0;

  constructor(apiKey: string, options: ChatConnectionOptions) {
    this.apiKey = apiKey;
    this.request = options.request;
    this.baseURL = (options.baseURL ?? CHAT_URL).replace(/\/+$/, '');
    this.connectTimeoutMs = options.connectTimeoutMs ?? CONNECT_TIMEOUT_MS;
    this.requestTimeoutMs = options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS;
  }

  /** Who the connection is as. */
  get userId(): string | undefined {
    return this.user?.id;
  }

  /**
   * Connects as `user`. `tokenProvider` is asked for a token first, and again each time Stream
   * Chat says the one it has expired. Rejects when Stream Chat refuses the user, or when no
   * socket was accepted within `connectTimeoutMs`.
   */
  async connectUser(
    user: StreamUser,
    tokenProvider: () => string | Promise<string>,
  ): Promise<void> {
    // Taken before anything is waited for: a sign-out or a sign-in that comes while the last
    // socket closes owns the connection from then on, and this one gives way to it.
    const session = ++this.session;
    this.closed = false;
    await this.release();
    if (session !== this.session) {
      throw new Error('the chat connection was closed');
    }
    this.user = user;
    const tokens = new TokenManager(tokenProvider, { userId: user.id });
    const socket = new CoordinatorSocket<ChatEvent>({
      baseUrl: this.baseURL,
      apiKey: this.apiKey,
      userAgent: `stream-agents-js-v${VERSION}`,
      products: ['chat'],
      user,
      tokens,
      network,
      logger,
      timing: { handshakeTimeoutMs: this.connectTimeoutMs },
      // Refused for good on the dial after a drop, it is closed rather than dialled for ever:
      // whoever holds it then asks for another.
      refusedRedial: 'stop',
    });
    this.tokens = tokens;
    this.socket = socket;

    const stopEvents = socket.on('*', (event) => {
      if (this.socket === socket) {
        this.dispatch(event);
      }
    });
    const stopState = socket.state.subscribe((state) => {
      // Its last state is still said while it is let go of, unless another socket took over.
      if (this.socket !== socket && this.socket !== undefined) {
        return;
      }
      this.state.next(state);
      // A socket that is new watches nothing, and the old one may have missed messages.
      if (state.kind === 'connected' && state.resumed) {
        for (const channel of this.channels.values()) {
          channel.recover();
        }
      }
    });
    this.stopSocket = () => {
      stopEvents();
      stopState();
    };

    try {
      // A sign-in whose token cannot be had fails at once, with why the provider failed.
      await socket.connect(this.connectTimeoutMs).catch((error: unknown) => {
        throw error instanceof CoordinatorSocketError &&
          error.kind === 'token-provider' &&
          error.cause instanceof Error
          ? error.cause
          : error;
      });
    } catch (cause) {
      // A sign-out or another sign-in meanwhile owns the connection now.
      if (session === this.session) {
        await this.disconnectUser();
      }
      throw cause;
    }
  }

  /** Closes the socket for good. Requests still waiting for one reject. */
  async disconnectUser(): Promise<void> {
    this.closed = true;
    this.session += 1;
    await this.release();
  }

  /** The channel `type:id`, one object per channel however often it is asked for. */
  channel(type: string, id: string): ChatChannel {
    const cid = `${type}:${id}`;
    let channel = this.channels.get(cid);
    if (!channel) {
      channel = new ChatChannel(this, type, id);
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
    const session = this.session;
    for (let attempt = 0; ; attempt++) {
      const { socket, tokens } = this;
      if (this.closed || session !== this.session || !socket || !tokens) {
        throw new Error('the chat connection was closed');
      }
      const params = new URLSearchParams({
        api_key: this.apiKey,
        user_id: this.userId ?? '',
      });
      if (options.watch) {
        params.set('connection_id', await socket.connectionId());
      }
      const token = await tokens.getToken();
      // Asked again: a sign-out while the socket or the token was waited for sends nothing.
      if (this.closed || session !== this.session) {
        throw new Error('the chat connection was closed');
      }
      const { response, answer } = await this.answer(
        `${this.baseURL}${path}?${params.toString()}`,
        {
          method: 'POST',
          headers: {
            Authorization: token,
            'Content-Type': 'application/json',
            'stream-auth-type': 'jwt',
            'X-Stream-Client': `stream-agents-js-v${VERSION}`,
          },
          body: JSON.stringify(body),
        },
      );
      if (session !== this.session) {
        throw new Error('the chat connection was closed');
      }
      if (response.ok) {
        return answer;
      }
      const code =
        typeof answer['code'] === 'number' ? answer['code'] : undefined;
      if (code === TOKEN_EXPIRED && attempt === 0) {
        // The socket's next dial then uses the same new token.
        await tokens.refresh(token);
        continue;
      }
      const message =
        typeof answer['message'] === 'string'
          ? answer['message']
          : `Stream Chat answered ${response.status}`;
      throw new ChatRequestError(response.status, code, message);
    }
  }

  /**
   * Sends one request and reads its answer, failing once Stream Chat took longer than
   * `requestTimeoutMs` for both, whether or not the transport heeds the abort.
   */
  private async answer(
    url: string,
    init: RequestInit,
  ): Promise<{ response: Response; answer: Record<string, unknown> }> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(
          new Error(
            `Stream Chat did not answer within ${this.requestTimeoutMs} ms`,
          ),
        );
      }, this.requestTimeoutMs);
    });
    try {
      const response = await Promise.race([
        this.request(url, { ...init, signal: controller.signal }),
        deadline,
      ]);
      const answer: unknown = await Promise.race([
        response.json().catch(() => undefined),
        deadline,
      ]);
      if (isRecord(answer)) {
        return { response, answer };
      }
      if (response.ok) {
        // Taken as an empty answer, it would read as a channel with no messages.
        throw new ChatRequestError(
          response.status,
          undefined,
          'Stream Chat sent an answer that could not be read',
        );
      }
      return { response, answer: {} };
    } finally {
      clearTimeout(timer);
    }
  }

  /** Lets go of the socket, if there is one, and of whoever was signed in on it. */
  private async release(): Promise<void> {
    const socket = this.socket;
    // Taken now: by the time the socket has closed, a sign-in may have put its own here.
    const stopSocket = this.stopSocket;
    this.socket = undefined;
    this.tokens = undefined;
    this.stopSocket = undefined;
    if (!socket) {
      return;
    }
    // Its last state is said before it is let go of: `closed`, or why it was refused.
    await socket.disconnect();
    stopSocket?.();
    socket.dispose();
  }

  private dispatch(event: ChatEvent): void {
    if (OF_THE_SOCKET.has(event.type)) {
      return;
    }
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
      const channel = this.channels.get(event.cid);
      channel?.received(event);
      if (channel && LEAVES_CHANNEL.has(event.type)) {
        // Gone, or no longer the user's: never read again, and a later ask gets a new one.
        channel.dispose();
        this.channels.delete(event.cid);
      }
    } else if (event.type === 'user.messages.deleted') {
      // Without a channel, the user's messages went from every one.
      for (const channel of [...this.channels.values()]) {
        channel.received(event);
      }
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
  private disposed = false;
  private readonly failedListeners = new Set<(error: Error) => void>();

  constructor(connection: ChatConnection, type: string, id: string) {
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
    if (generation !== this.generation || !messages || this.disposed) {
      return;
    }
    // Published once, with what arrived meanwhile taken in, so nothing shows the page without it.
    this.state.next(
      messages.missed.reduce(taken, {
        messages: messages.page,
        hasOlder: messages.fetched >= limit,
        initialized: true,
      }),
    );
  }

  /** Reads the page before the oldest message held. */
  async loadOlder(limit: number = this.pageSize): Promise<void> {
    const oldest = this.state.getLatestValue().messages[0]?.id;
    if (!oldest) {
      return this.watch(limit);
    }
    const generation = this.generation;
    const messages = await this.read({ limit, id_lt: oldest }, false);
    if (generation !== this.generation || !messages || this.disposed) {
      return;
    }
    const state = this.state.getLatestValue();
    const ids = new Set(state.messages.map(({ id }) => id));
    this.state.next(
      messages.missed.reduce(taken, {
        ...state,
        messages: [
          ...messages.page.filter(({ id }) => !ids.has(id)),
          ...state.messages,
        ],
        hasOlder: messages.fetched >= limit,
      }),
    );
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

  /** @internal Lets go of the channel: it takes in nothing more, and is never read again. */
  dispose(): void {
    this.disposed = true;
    this.generation += 1;
  }

  /** @internal Reads the channel again after the socket came back, if it is on screen. */
  recover(): void {
    if (this.active === 0 || this.disposed) {
      return;
    }
    this.watch().catch((cause: unknown) => {
      const error = cause instanceof Error ? cause : new Error(String(cause));
      for (const failed of [...this.failedListeners]) {
        failed(error);
      }
    });
  }

  /** @internal One event of this channel from the socket. */
  received(event: ChatEvent): void {
    if (this.disposed) {
      return;
    }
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
    const missed: ChatEvent[] = [];
    this.reads.add(missed);
    try {
      const answer = await this.connection.post(
        `/api/v2/chat/channels/${encodeURIComponent(this.type)}/${encodeURIComponent(this.id)}/query`,
        { state: true, watch, presence: false, messages },
        { watch },
      );
      if (!Array.isArray(answer['messages'])) {
        throw new ChatRequestError(
          200,
          undefined,
          'Stream Chat sent a channel without its messages',
        );
      }
      const fetched = (answer['messages'] as unknown[]).filter(isMessage);
      return {
        page: sorted(fetched.filter(shownInChannel)),
        fetched: fetched.length,
        missed,
      };
    } finally {
      this.reads.delete(missed);
    }
  }

  /** Takes `event` in, publishing what it changed. */
  private apply(event: ChatEvent): void {
    const state = this.state.getLatestValue();
    const next = taken(state, event);
    if (next !== state) {
      this.state.next(next);
    }
  }
}

/** `state` with `event` taken in: the same object when it changed nothing. */
function taken(state: ChatChannelState, event: ChatEvent): ChatChannelState {
  if (!state.initialized) {
    return state;
  }
  const withMessages = (messages: readonly ChatMessage[]) =>
    messages === state.messages ? state : { ...state, messages };
  const message = event.message;
  switch (event.type) {
    case 'message.new':
    case 'message.updated':
    case 'message.undeleted':
      return message && isMessage(message) && shownInChannel(message)
        ? withMessages(
            placed(
              state.messages,
              message,
              event.type === 'message.new' ||
                // A restored message that is no longer held comes back if it falls among them.
                (event.type === 'message.undeleted' &&
                  fallsWithin(state, message)),
            ),
          )
        : state;
    case 'message.deleted':
      if (!message || !isMessage(message)) {
        return state;
      }
      return withMessages(
        event['hard_delete'] === true
          ? state.messages.some(({ id }) => id === message.id)
            ? state.messages.filter(({ id }) => id !== message.id)
            : state.messages
          : placed(state.messages, message, false),
      );
    case 'user.messages.deleted':
      return withMessages(
        withoutUserMessages(
          state.messages,
          event['user'],
          event['hard_delete'] === true,
          event['created_at'],
        ),
      );
    case 'channel.truncated': {
      // Only what was written before its cutoff goes, or everything when it has none.
      const cutoff = millisecondsOf(
        (event['channel'] as { truncated_at?: unknown } | undefined)
          ?.truncated_at,
      );
      const kept = Number.isFinite(cutoff)
        ? state.messages.filter(
            (held) => !(millisecondsOf(held['created_at']) < cutoff),
          )
        : [];
      return {
        ...state,
        // The system message that says so.
        messages:
          message && isMessage(message) && shownInChannel(message)
            ? placed(kept, message, true)
            : kept,
        hasOlder:
          kept.length === state.messages.length ? state.hasOlder : false,
      };
    }
    default:
      return state;
  }
}

/** Whether `message` falls among the messages `state` holds: after the oldest, or all are held. */
function fallsWithin(state: ChatChannelState, message: ChatMessage): boolean {
  const oldest = state.messages[0];
  return (
    !state.hasOlder ||
    (oldest !== undefined &&
      millisecondsOf(message['created_at']) >=
        millisecondsOf(oldest['created_at']))
  );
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

/**
 * `messages` without those `user` wrote: gone when `hard`, else shown as deleted at `deletedAt`,
 * as are the quotes of them.
 */
function withoutUserMessages(
  messages: readonly ChatMessage[],
  user: unknown,
  hard: boolean,
  deletedAt: unknown,
): readonly ChatMessage[] {
  const userId = (user as { id?: unknown } | undefined)?.id;
  if (typeof userId !== 'string') {
    return messages;
  }
  const theirs = (message: unknown) =>
    (message as { user?: { id?: unknown } } | undefined)?.user?.id === userId;
  const deleted = (message: ChatMessage): ChatMessage =>
    message['type'] === 'deleted'
      ? message
      : {
          ...message,
          attachments: [],
          type: 'deleted',
          deleted_at: deletedAt ?? new Date().toISOString(),
        };
  let changed = false;
  const next: ChatMessage[] = [];
  for (const message of messages) {
    if (theirs(message)) {
      changed = true;
      if (!hard) {
        next.push(deleted(message));
      }
      continue;
    }
    const quoted = message['quoted_message'];
    if (isMessage(quoted) && theirs(quoted)) {
      changed = true;
      next.push({ ...message, quoted_message: deleted(quoted) });
      continue;
    }
    next.push(message);
  }
  return changed ? next : messages;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isMessage(value: unknown): value is ChatMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { id?: unknown }).id === 'string'
  );
}
