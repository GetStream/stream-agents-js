import { VERSION, type StreamUser, type WebSocketLike } from './backend.js';
import type { ChatEvent } from './chat-connection.js';
import { agentsLoggerSystem, described } from './logger.js';
import {
  deviceNetwork,
  reconnectDelay,
  RECONNECT_DEFAULTS,
  Watchdog,
} from './reconnect.js';
import { randomUUID } from './responses.js';

const PING_MS = 25_000;
const SILENCE_MS = 35_000;
const logger = agentsLoggerSystem.getLogger('agents:stream');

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

interface Options {
  baseURL: string;
  apiKey: string;
  user: StreamUser;
  open(url: string): WebSocketLike;
  token(): Promise<string>;
  expire(token: string, error: ChatRequestError): boolean;
  event(event: ChatEvent): void;
  recovered(): void;
}

interface Attempt {
  raw?: WebSocketLike;
  acceptedAt?: number;
  deadline?: ReturnType<typeof setTimeout>;
}

/** All watchers waiting through an outage share this promise until a hello or terminal failure. */
function pendingId() {
  let resolve!: (id: string) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<string>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  void promise.catch(() => undefined);
  return { promise, resolve, reject };
}

/** One user's Chat v2 WebSocket. Requests and channel state belong to the owner. */
export class ChatSocket {
  private readonly url: string;
  private readonly clientId: string;
  private ready = pendingId();
  private attempt: Attempt | undefined;
  private everConnected = false;
  private retriedAuth = false;
  private stopped = false;
  private failures = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private ping: ReturnType<typeof setInterval> | undefined;
  private stopNetwork: (() => void) | undefined;
  private readonly watchdog = new Watchdog(() => {
    if (this.attempt)
      this.fail(this.attempt, new Error('the chat socket went quiet'));
  }, SILENCE_MS);

  constructor(private readonly options: Options) {
    const url = new URL(
      options.baseURL.replace(/^http/, 'ws') + '/api/v2/connect',
    );
    url.searchParams.set('api_key', options.apiKey);
    url.searchParams.set('stream-auth-type', 'jwt');
    url.searchParams.set('X-Stream-Client', `stream-agents-js-v${VERSION}`);
    this.url = url.toString();
    this.clientId = `${options.user.id}--${randomUUID()}`;
  }

  connect(): Promise<string> {
    this.start();
    this.stopNetwork = deviceNetwork.watch(() => this.wake());
    return this.connectionId();
  }

  connectionId(): Promise<string> {
    return this.ready.promise;
  }

  close(error: Error): void {
    if (this.stopped) return;
    this.stopped = true;
    this.stopNetwork?.();
    clearTimeout(this.retry);
    this.release();
    this.ready.reject(error);
  }

  private start(): void {
    if (this.stopped || this.attempt) return;
    clearTimeout(this.retry);
    this.retry = undefined;
    const attempt: Attempt = {};
    this.attempt = attempt;
    attempt.deadline = setTimeout(() => {
      this.fail(
        attempt,
        new Error('the chat socket timed out waiting for authentication'),
      );
    }, RECONNECT_DEFAULTS.dialTimeoutMs);
    void this.open(attempt).catch((error: unknown) =>
      this.fail(attempt, error),
    );
  }

  private async open(attempt: Attempt): Promise<void> {
    const token = await this.options.token();
    if (this.attempt !== attempt) return;
    const raw = this.options.open(this.url);
    attempt.raw = raw;
    raw.addEventListener(
      'open',
      () => {
        if (this.attempt !== attempt) return;
        try {
          raw.send(
            JSON.stringify({
              token,
              user_details: this.options.user,
              products: ['chat'],
            }),
          );
        } catch (error) {
          this.fail(attempt, error);
        }
      },
      { once: true },
    );
    raw.addEventListener('message', ({ data }: MessageEvent) => {
      if (this.attempt !== attempt || typeof data !== 'string') return;
      let event: ChatEvent;
      try {
        event = JSON.parse(data) as ChatEvent;
      } catch {
        return;
      }
      if (!event || typeof event !== 'object') return;
      const refusal = event['error'] as
        { code?: number; StatusCode?: number; message?: string } | undefined;
      if (
        refusal &&
        (attempt.acceptedAt === undefined || event.type === 'connection.error')
      ) {
        const error = new ChatRequestError(
          refusal.StatusCode ?? 0,
          refusal.code,
          refusal.message ?? 'Stream Chat refused the connection',
        );
        const refresh = !this.retriedAuth && this.options.expire(token, error);
        if (refresh) this.retriedAuth = true;
        this.fail(attempt, error, refresh);
        return;
      }
      if (attempt.acceptedAt === undefined) {
        const id = event['connection_id'];
        if (event.type !== 'connection.ok' || typeof id !== 'string' || !id) {
          this.fail(
            attempt,
            new Error('expected a chat connection.ok with a connection id'),
          );
          return;
        }
        clearTimeout(attempt.deadline);
        attempt.acceptedAt = Date.now();
        this.retriedAuth = false;
        this.watchdog.heard(PING_MS);
        this.ready.resolve(id);
        this.ping = setInterval(() => {
          if (this.attempt !== attempt) return;
          try {
            raw.send(
              JSON.stringify([
                { type: 'health.check', client_id: this.clientId },
              ]),
            );
          } catch (error) {
            this.fail(attempt, error);
          }
        }, PING_MS);
        (this.ping as { unref?: () => void }).unref?.();
        if (this.everConnected) this.options.recovered();
        this.everConnected = true;
        return;
      }
      this.watchdog.heard();
      this.options.event(event);
    });
    raw.addEventListener('error', () =>
      this.fail(attempt, new Error('the chat socket failed')),
    );
    raw.addEventListener('close', ({ code, reason }: CloseEvent) => {
      this.fail(
        attempt,
        new Error(`the chat socket closed (${code}: ${reason})`),
      );
    });
  }

  private fail(attempt: Attempt, cause: unknown, refresh = false): void {
    if (this.attempt !== attempt) return;
    const error = cause instanceof Error ? cause : new Error(String(cause));
    this.release();
    const terminal =
      error instanceof ChatRequestError &&
      error.status !== 429 &&
      error.status < 500;
    if (!refresh && (!this.everConnected || terminal)) {
      this.close(error);
      return;
    }
    logger.debug(`the chat socket will reconnect (${described(error)})`);
    if (!this.everConnected) {
      this.start();
      return;
    }
    if (!deviceNetwork.offline()) {
      this.retry = setTimeout(
        () => this.wake(),
        reconnectDelay(++this.failures, 500, 15_000),
      );
    }
  }

  private wake(): void {
    if (this.stopped || deviceNetwork.offline()) return;
    if (this.attempt) this.watchdog.wake();
    else this.start();
  }

  private release(): void {
    const attempt = this.attempt;
    this.attempt = undefined;
    if (!attempt) return;
    if (attempt.acceptedAt !== undefined) {
      if (Date.now() - attempt.acceptedAt >= RECONNECT_DEFAULTS.steadyMs)
        this.failures = 0;
      this.ready = pendingId();
    }
    clearTimeout(attempt.deadline);
    clearInterval(this.ping);
    this.watchdog.stop();
    try {
      attempt.raw?.close(1000);
    } catch {
      // Some runtimes throw when the upgrade already failed.
    }
  }
}
