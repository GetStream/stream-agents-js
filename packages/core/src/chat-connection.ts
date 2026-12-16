import { StateStore } from '@stream-io/state-store';

import { VERSION, type StreamUser, type WebSocketLike } from './backend.js';
import { millisecondsOf } from './internal/time.js';
import { agentsLoggerSystem, described } from './logger.js';
import { deviceNetwork, reconnectDelay, Watchdog } from './reconnect.js';

const logger = agentsLoggerSystem.getLogger('agents:stream');

/** Stream Chat's API, over HTTPS and its socket. */
export const CHAT_URL = 'https://chat.stream-io-api.com';

/** How often the socket is pinged. Stream Chat drops a socket it heard nothing from for longer. */
const PING_INTERVAL_MS = 25_000;
const RETRY_BASE_MS = 500;
const RETRY_MAX_MS = 15_000;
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
/** The close code of a socket closed on purpose. */
const CLOSED_NORMALLY = 1000;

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

interface Subscription {
  unsubscribe(): void;
}

type Listener = (event: ChatEvent) => void;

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
 * pages before them, kept current by the socket's events. The socket is pinged, dialled again
 * when it drops or goes quiet, with a new token when the old one expired, and every channel on
 * screen is read again once it is back, for what it missed.
 */
export class ChatConnection {
  private readonly apiKey: string;
  private readonly transport: ChatTransport;
  private readonly baseURL: string;
  private readonly connectTimeoutMs: number;
  private readonly requestTimeoutMs: number;
  private readonly listeners = new Map<string, Set<Listener>>();
  private readonly channels = new Map<string, ChatChannel>();

  private user: StreamUser | undefined;
  private tokens: (() => Promise<string>) | undefined;
  private token: string | undefined;
  private tokenExpired = false;

  private socket: WebSocketLike | undefined;
  private connectionId: string | undefined;
  /** Settled each time a socket is up, for a request that has to wait for one. */
  private connected = deferred<string>();
  private dialing = false;
  private closed = false;
  /** Bumped by each sign-in and sign-out, so what a request brings after either is dropped. */
  private session = 0;
  /** Why Stream Chat refused the user for good: nothing is dialled until they sign in again. */
  private refusal: Error | undefined;
  private attempts = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  private stopNetwork: (() => void) | undefined;
  private readonly watchdog = new Watchdog((quietMs) =>
    this.dropped(new Error(`the chat socket went quiet for ${quietMs} ms`)),
  );

  constructor(
    apiKey: string,
    transport: ChatTransport,
    options: ChatConnectionOptions = {},
  ) {
    this.apiKey = apiKey;
    this.transport = transport;
    this.baseURL = (options.baseURL ?? CHAT_URL).replace(/\/+$/, '');
    this.connectTimeoutMs = options.connectTimeoutMs ?? CONNECT_TIMEOUT_MS;
    this.requestTimeoutMs = options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS;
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
    this.user = user;
    this.tokens = typeof tokens === 'string' ? async () => tokens : tokens;
    this.closed = false;
    this.refusal = undefined;
    const session = ++this.session;
    try {
      this.token = await this.tokens();
      this.stillOpen(session);
      try {
        await this.dial();
      } catch (cause) {
        if (!this.tokenExpired) {
          throw cause;
        }
        this.tokenExpired = false;
        await this.refreshToken();
        this.stillOpen(session);
        await this.dial();
      }
    } catch (cause) {
      // A sign-out or another sign-in meanwhile owns the connection now.
      if (session === this.session) {
        await this.disconnectUser();
      }
      throw cause;
    }
    this.stopNetwork = deviceNetwork.watch(() => this.wake());
  }

  /** Closes the socket for good. Requests still waiting for one reject. */
  async disconnectUser(): Promise<void> {
    this.closed = true;
    this.session += 1;
    this.stopNetwork?.();
    this.stopNetwork = undefined;
    clearTimeout(this.retryTimer);
    this.stopSocket(this.socket);
    this.socket = undefined;
    this.connectionId = undefined;
    this.connected.reject(new Error('the chat connection was closed'));
    this.connected = deferred();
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
      if (this.closed || session !== this.session) {
        throw new Error('the chat connection was closed');
      }
      const params = new URLSearchParams({
        api_key: this.apiKey,
        user_id: this.userId ?? '',
      });
      if (options.watch) {
        params.set('connection_id', await this.whenConnected());
      }
      const token = this.token ?? (await this.refreshToken());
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
        this.token = undefined;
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
        this.transport.request(url, { ...init, signal: controller.signal }),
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

  /** Throws when the connection was closed, or signed in again, since `session` began. */
  private stillOpen(session: number): void {
    if (this.closed || session !== this.session) {
      throw new Error('the chat connection was closed');
    }
  }

  /** The id of the socket that is up, once one is. */
  private whenConnected(): Promise<string> {
    if (this.closed) {
      return Promise.reject(new Error('the chat connection was closed'));
    }
    if (this.refusal) {
      return Promise.reject(this.refusal);
    }
    return this.connectionId !== undefined
      ? Promise.resolve(this.connectionId)
      : this.connected.promise;
  }

  private async refreshToken(): Promise<string> {
    if (!this.tokens) {
      throw new Error('the chat connection has no user');
    }
    this.token = await this.tokens();
    return this.token;
  }

  /** Opens a socket and waits for Stream Chat to accept it. */
  private dial(): Promise<void> {
    this.dialing = true;
    const url = new URL(
      `${this.baseURL.replace(/^http/, 'ws')}/api/v2/connect`,
    );
    url.searchParams.set('api_key', this.apiKey);
    url.searchParams.set('stream-auth-type', 'jwt');
    url.searchParams.set('X-Stream-Client', `stream-agents-js-v${VERSION}`);
    const socket = this.transport.openSocket(url.toString());
    this.socket = socket;
    return new Promise<void>((resolve, reject) => {
      let accepted = false;
      let gaveUp = false;
      const fail = (error: Error) => {
        clearTimeout(deadline);
        if (accepted) {
          if (socket === this.socket) {
            this.dropped(error);
          }
          return;
        }
        // Once: the close of a socket given up on must not end a dial that came after it.
        if (gaveUp) {
          return;
        }
        gaveUp = true;
        this.dialing = false;
        this.stopSocket(socket);
        reject(error);
      };
      // From the socket's creation: one that never opens, or that Stream Chat never answers,
      // must not hold the connection for ever.
      const deadline = setTimeout(
        () =>
          fail(
            new Error(
              `Stream Chat did not accept the socket within ${this.connectTimeoutMs} ms`,
            ),
          ),
        this.connectTimeoutMs,
      );
      socket.addEventListener('open', () => {
        socket.send(
          JSON.stringify({
            token: this.token,
            user_details: this.user,
            products: ['chat'],
          }),
        );
      });
      socket.addEventListener('message', (event: MessageEvent) => {
        if (socket !== this.socket || typeof event.data !== 'string') {
          return;
        }
        let data: ChatEvent;
        try {
          data = JSON.parse(event.data) as ChatEvent;
        } catch {
          return;
        }
        this.watchdog.heard(PING_INTERVAL_MS);
        if (!accepted) {
          const refused = data['error'] as
            | { code?: number; message?: string; StatusCode?: number }
            | undefined;
          if (refused) {
            this.tokenExpired = refused.code === TOKEN_EXPIRED;
            fail(
              new ChatRequestError(
                refused.StatusCode ?? 0,
                refused.code,
                refused.message ?? 'Stream Chat refused the connection',
              ),
            );
            return;
          }
          accepted = true;
          clearTimeout(deadline);
          this.dialing = false;
          this.attempts = 0;
          this.connectionId = String(data['connection_id'] ?? '');
          this.connected.resolve(this.connectionId);
          this.startPings();
          resolve();
          return;
        }
        if (data.type === 'connection.error') {
          const error = data['error'] as { code?: number } | undefined;
          this.tokenExpired = error?.code === TOKEN_EXPIRED;
          return;
        }
        this.dispatch(data);
      });
      socket.addEventListener('close', (event: CloseEvent) => {
        fail(
          new Error(
            `the chat socket closed (${event.code}${event.reason ? `: ${event.reason}` : ''})`,
          ),
        );
      });
      socket.addEventListener('error', () => {
        fail(new Error('the chat socket failed'));
      });
    });
  }

  private startPings(): void {
    clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => {
      try {
        this.socket?.send(
          JSON.stringify([
            { type: 'health.check', client_id: this.connectionId },
          ]),
        );
      } catch {
        // A socket that cannot be written to is noticed by the watchdog.
      }
    }, PING_INTERVAL_MS);
    (this.pingTimer as { unref?: () => void }).unref?.();
  }

  private stopSocket(socket: WebSocketLike | undefined): void {
    if (socket === this.socket) {
      clearInterval(this.pingTimer);
      this.pingTimer = undefined;
      this.watchdog.stop();
    }
    if (!socket) {
      return;
    }
    try {
      socket.close(CLOSED_NORMALLY);
    } catch {
      // Already closed.
    }
  }

  /** The socket that was up is gone: dial again, after a while. */
  private dropped(cause: Error): void {
    if (this.closed) {
      return;
    }
    logger.debug(`the chat socket dropped (${described(cause)})`);
    const socket = this.socket;
    this.stopSocket(socket);
    this.socket = undefined;
    this.connectionId = undefined;
    this.connected = deferred();
    this.scheduleRetry();
  }

  private scheduleRetry(): void {
    if (
      this.closed ||
      this.refusal ||
      this.dialing ||
      this.retryTimer !== undefined
    ) {
      return;
    }
    if (deviceNetwork.offline()) {
      // Dialled when the network is back, which wakes it.
      return;
    }
    this.attempts += 1;
    this.retryTimer = setTimeout(
      () => {
        this.retryTimer = undefined;
        void this.redial();
      },
      reconnectDelay(this.attempts, RETRY_BASE_MS, RETRY_MAX_MS),
    );
  }

  /** The network came back, or the page was shown again: dial now if the socket is not up. */
  private wake(): void {
    if (this.closed || this.refusal || this.dialing) {
      return;
    }
    if (this.socket && this.watchdog.quiet()) {
      this.dropped(
        new Error('the chat socket was quiet when the page came back'),
      );
    }
    if (this.socket) {
      return;
    }
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    this.attempts = 0;
    void this.redial();
  }

  private async redial(): Promise<void> {
    if (this.closed || this.socket || this.dialing) {
      return;
    }
    const session = this.session;
    // Taken for the whole attempt, token included, so a wake or a retry meanwhile dials nothing.
    this.dialing = true;
    try {
      if (this.tokenExpired) {
        this.tokenExpired = false;
        await this.refreshToken();
      }
      if (this.closed || session !== this.session) {
        this.dialing = false;
        return;
      }
      await this.dial();
    } catch (cause) {
      this.dialing = false;
      this.socket = undefined;
      if (refusedForGood(cause)) {
        this.refuse(cause);
        return;
      }
      logger.debug(`the chat socket could not be opened (${described(cause)})`);
      this.scheduleRetry();
      return;
    }
    // A socket that is new watches nothing, and the old one may have missed messages.
    for (const channel of this.channels.values()) {
      channel.recover();
    }
  }

  /** Stream Chat refused the user for good: stop dialling, and fail what waits for a socket. */
  private refuse(error: Error): void {
    logger.warn(`Stream Chat refused the chat socket (${described(error)})`);
    this.refusal = error;
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    this.connected.reject(error);
    this.connected = deferred();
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

/**
 * Whether Stream Chat refused a socket in a way dialling again can't change: a client error
 * other than an expired token, which a new one fixes, or too many requests, which waiting does.
 */
function refusedForGood(cause: unknown): cause is ChatRequestError {
  return (
    cause instanceof ChatRequestError &&
    cause.code !== TOKEN_EXPIRED &&
    cause.status >= 400 &&
    cause.status < 500 &&
    cause.status !== 429
  );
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

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(error: Error): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  // Nobody may be waiting when it is rejected.
  promise.catch(() => undefined);
  return { promise, resolve, reject };
}
