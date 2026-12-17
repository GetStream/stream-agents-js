import {
  CoordinatorSocket,
  CoordinatorSocketError,
  TokenManager,
} from '@stream-io/ws';
import { StateStore } from '@stream-io/state-store';

import { VERSION } from '../../backend/client-info.js';
import { type StreamUser } from '../../backend/options.js';
import { agentsLoggerSystem, described } from '../../logger.js';
import { network } from '../../socket/network.js';
import { isRecord } from '../../internal/guards.js';
import { ChatChannel } from './channel.js';
import { ChatRequestError, TOKEN_EXPIRED } from './errors.js';
import type {
  ChatConnectionOptions,
  ChatConnectionState,
  ChatEvent,
  Listener,
  Subscription,
} from './types.js';

const logger = agentsLoggerSystem.getLogger('agents:stream');

/** Stream Chat's API, over HTTPS and its socket. */
export const CHAT_URL = 'https://chat.stream-io-api.com';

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

const IDLE: ChatConnectionState = Object.freeze({ kind: 'idle' });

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
    if (this.user) {
      this.user = undefined;
      for (const channel of this.channels.values()) channel.dispose();
      this.channels.clear();
      this.listeners.clear();
    }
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
