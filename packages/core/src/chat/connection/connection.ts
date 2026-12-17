import { VERSION } from '../../backend/client-info.js';
import { type StreamUser, type WebSocketLike } from '../../backend/options.js';
import { agentsLoggerSystem, described } from '../../logger.js';
import { deviceNetwork } from '../../socket/network.js';
import { reconnectDelay } from '../../socket/reconnect.js';
import { Watchdog } from '../../socket/watchdog.js';
import { deferred } from '../../internal/deferred.js';
import { isRecord } from '../../internal/guards.js';
import { ChatChannel } from './channel.js';
import { ChatRequestError, refusedForGood, TOKEN_EXPIRED } from './errors.js';
import type {
  ChatConnectionOptions,
  ChatEvent,
  ChatTransport,
  Listener,
  Subscription,
} from './types.js';

const logger = agentsLoggerSystem.getLogger('agents:stream');

/** Stream Chat's API, over HTTPS and its socket. */
export const CHAT_URL = 'https://chat.stream-io-api.com';

/** How often the socket is pinged. Stream Chat drops a socket it heard nothing from for longer. */
const PING_INTERVAL_MS = 25_000;

const RETRY_BASE_MS = 500;

const RETRY_MAX_MS = 15_000;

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
    if (this.user) this.reset();
    this.user = user;
    this.tokens = typeof tokens === 'string' ? async () => tokens : tokens;
    this.closed = false;
    this.refusal = undefined;
    const session = ++this.session;
    try {
      await this.refreshToken(session);
      this.stillOpen(session);
      try {
        await this.dial();
      } catch (cause) {
        this.stillOpen(session);
        if (!this.tokenExpired) {
          throw cause;
        }
        this.tokenExpired = false;
        await this.refreshToken(session);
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
    this.stillOpen(session);
    this.stopNetwork = deviceNetwork.watch(() => this.wake());
  }

  /** Closes the socket for good. Requests still waiting for one reject. */
  async disconnectUser(): Promise<void> {
    this.reset();
  }

  private reset(): void {
    this.closed = true;
    this.token = undefined;
    this.tokenExpired = false;
    this.user = undefined;
    this.tokens = undefined;
    this.channels.clear();
    this.listeners.clear();
    this.dialing = false;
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
      const token = this.token ?? (await this.refreshToken(session));
      this.stillOpen(session);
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

  private async refreshToken(session: number): Promise<string> {
    this.stillOpen(session);
    if (!this.tokens) {
      throw new Error('the chat connection has no user');
    }
    const token = await this.tokens();
    this.stillOpen(session);
    this.token = token;
    return token;
  }

  /** Opens a socket and waits for Stream Chat to accept it. */
  private dial(): Promise<void> {
    const session = this.session;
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
        if (session === this.session) this.dialing = false;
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
        if (session !== this.session || socket !== this.socket) {
          fail(new Error('the chat connection was closed'));
          return;
        }
        socket.send(
          JSON.stringify({
            token: this.token,
            user_details: this.user,
            products: ['chat'],
          }),
        );
      });
      socket.addEventListener('message', (event: MessageEvent) => {
        if (
          session !== this.session ||
          socket !== this.socket ||
          typeof event.data !== 'string'
        ) {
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
        await this.refreshToken(session);
      }
      if (session !== this.session) return;
      await this.dial();
    } catch (cause) {
      if (session !== this.session) return;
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
    if (session !== this.session) return;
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
