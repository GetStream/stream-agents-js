import {
  type FailureContext,
  type FailureVerdict,
  ManagedSocket,
  NetworkMonitor,
  type RetryStrategy,
  type SocketError,
  type SocketProtocol,
} from '@stream-io/ws';

import type { Backend } from '../backend/backend.js';
import type { WebSocketLike } from '../backend/options.js';
import { SocketClosedError, SocketSilentError } from '../errors/index.js';
import { throwIfAborted } from '../internal/abort.js';
import { agentsLoggerSystem } from '../logger.js';
import { HEALTHCHECKS_MISSED } from './healthcheck.js';
import { deviceNetwork, type Network } from './network.js';
import {
  RECONNECT_DEFAULTS,
  type ReconnectOptions,
  retryStrategyOf,
} from './reconnect.js';
import type { Frame, Message } from './socket.js';

/** How long a dial waits for the owner to read out the connection that dropped before it. */
const READ_OUT_MS = 1_000;

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    (timer as { unref?: () => void }).unref?.();
  });

/**
 * What the core says of the socket: that it connected, each failure and that it was closed.
 * Under a name of its own, so its lines are told from the chat socket's and from the session's.
 */
const routerLogger = agentsLoggerSystem.getLogger('agents:router');

const BUFFERED_MESSAGES = 1024;
const BUFFERED_BYTES = 8 * 1024 * 1024;

/** Where a kept socket is dialled, with what, and how it is dialled again once it drops. */
export interface RouterDialling {
  path: string;
  /** What the first dial asks with. A dial after it asks with the owner's `resumeQuery()`. */
  query: Record<string, string>;
  /** Undefined for a socket that is not dialled again: it ends with its first connection. */
  redialing: Required<ReconnectOptions> | undefined;
  /** What its log lines are tagged with: the session's id. */
  tag?: string;
}

/** What a kept socket waits in, between a connection that dropped and the next. */
export type RouterWaiting =
  | {
      readonly kind: 'reconnecting';
      readonly attempt: number;
      readonly retryAt: number;
      readonly since: number;
      readonly cause: Error;
    }
  | { readonly kind: 'offline'; readonly since: number; readonly cause: Error };

/** Why a kept socket will not come back. */
export type RouterEnd =
  /** This side closed it. */
  | { readonly reason: 'user' }
  /** The router closed it on purpose, or it dropped in a way that is not dialled again. */
  | { readonly reason: 'ended'; readonly cause?: Error }
  /** No dial got through for as long as it was allowed to try. */
  | { readonly reason: 'gave_up'; readonly cause: Error }
  /** The owner's look-up said the conversation is gone. */
  | {
      readonly reason: 'gone';
      readonly gone: 'ended' | 'refused';
      readonly cause: Error;
    };

/** What whoever owns a kept socket decides for it. The socket does the rest. */
export interface RouterSocketOwner {
  /** Whether `connection`, which just dropped with `connection.closedBy`, is dialled again. */
  redials(connection: RouterConnection): boolean;
  /** What a dial after the first asks with: where reading stopped. */
  resumeQuery(): Record<string, string>;
  /**
   * Asked before a dial after the first, within the time a dial gets: whether the conversation
   * is gone, in which case nothing is dialled. Undefined to dial.
   */
  goneBeforeDial?(): Promise<'ended' | 'refused' | undefined>;
  /** Told where the socket waits: for the next dial, or for the network. */
  waiting?(state: RouterWaiting): void;
  /** Told of a dial after the first that failed, and is tried again. */
  dialFailed?(cause: Error, attempt: number): void;
}

interface Dial {
  url: string;
  headers: Record<string, string> | undefined;
  protocols: string[];
}

interface Arrived {
  readonly message: Message;
  readonly bytes: number;
}

type Managed = ManagedSocket<Arrived, Message, void, Dial>;
type Protocol = SocketProtocol<Arrived, Message, void, Dial>;

/**
 * One connection of a kept socket: what `Socket` is to a socket dialled once. It carries frames
 * until it drops, and `closedBy` then says why. The socket that kept it may be dialled again, and
 * hands out the next connection.
 */
export class RouterConnection {
  private readonly arrived: Arrived[] = [];
  private readonly waiting: ((next: IteratorResult<Message>) => void)[] = [];
  private ended = false;
  private failure: SocketClosedError | undefined;
  private bufferedBytes = 0;
  /** The router's healthcheck interval, once it named one on this connection. */
  private interval: number | undefined;
  /** How many messages the reader was handed and has not come back from. */
  private handed = 0;
  private readOut: () => void = () => undefined;
  /** @internal Settles once the reader has taken everything this connection carried. */
  readonly read = new Promise<void>((resolve) => {
    this.readOut = resolve;
  });

  /** @internal */
  constructor(readonly link: RouterSocket) {}

  /**
   * @internal Whether something arrived that the reader is not done with: still kept here, or
   * handed over and not yet come back for the next.
   */
  get unread(): boolean {
    return this.arrived.length > 0 || this.handed > 0;
  }

  /**
   * Why the connection stopped, when it did not end normally. Undefined while it is open, after
   * `close()`, and after a normal close.
   */
  get closedBy(): SocketClosedError | undefined {
    return this.failure;
  }

  /** Whether the connection can still carry a message. */
  get open(): boolean {
    return !this.ended && this.link.carries(this);
  }

  /** Writes one JSON frame. */
  send(frame: Frame): void {
    if (!this.open || !this.link.write(frame)) {
      throw new SocketClosedError();
    }
  }

  /** Yields what arrives until the connection drops. There is one reader. */
  async *messages(): AsyncGenerator<Message> {
    try {
      while (true) {
        const next = this.arrived.shift();
        if (next !== undefined) {
          this.bufferedBytes -= next.bytes;
          this.handed += 1;
          yield next.message;
          this.handed -= 1;
          continue;
        }
        if (this.ended) {
          return;
        }
        const waited = await new Promise<IteratorResult<Message>>((resolve) => {
          this.waiting.push(resolve);
        });
        if (waited.done) {
          return;
        }
        yield waited.value;
        this.handed -= 1;
      }
    } finally {
      this.handed = 0;
      this.readOut();
    }
  }

  /** Closes the socket for good: this connection and any dial after it. Safe to call twice. */
  close(): void {
    this.link.close();
  }

  /**
   * The router named its healthcheck interval: from now on a connection that carries nothing
   * for `HEALTHCHECKS_MISSED` of them is taken for dropped.
   */
  healthchecked(intervalMs: number): void {
    this.interval = intervalMs;
    this.link.watchSilence(this, intervalMs * HEALTHCHECKS_MISSED);
  }

  /**
   * Whether nothing arrived for a whole healthcheck interval, so the connection may be gone
   * though it has not been taken for dropped yet. False until the router named its interval.
   */
  quiet(): boolean {
    return (
      this.interval !== undefined &&
      !this.ended &&
      this.link.silentFor(this) > this.interval
    );
  }

  /** @internal */
  deliver(arrived: Arrived): void {
    if (this.ended) {
      return;
    }
    const resolve = this.waiting.shift();
    if (resolve) {
      this.handed += 1;
      resolve({ done: false, value: arrived.message });
      return;
    }
    if (
      this.arrived.length >= BUFFERED_MESSAGES ||
      this.bufferedBytes + arrived.bytes > BUFFERED_BYTES
    ) {
      this.arrived.length = 0;
      this.bufferedBytes = 0;
      this.link.overflowed(
        this,
        new SocketClosedError(
          'the socket reader fell behind its receive buffer',
          4009,
        ),
      );
      return;
    }
    this.bufferedBytes += arrived.bytes;
    this.arrived.push(arrived);
  }

  /** @internal The connection is over. `failure` is why, unless it ended normally. */
  end(failure?: SocketClosedError): void {
    if (this.ended) {
      return;
    }
    this.ended = true;
    this.failure ??= failure;
    for (const resolve of this.waiting.splice(0)) {
      resolve({ done: true, value: undefined });
    }
  }
}

/**
 * A socket to the router that is kept up: dialled again with a backoff when it drops, held while
 * the device has no network, and taken for dropped when it goes quiet past the router's
 * healthchecks. The keeping up is `ManagedSocket`'s, from `@stream-io/ws`. What is the router's
 * is here: where the credentials go, what a dial after the first asks with, which close is the
 * router ending the conversation, and how long to keep trying.
 */
export class RouterSocket {
  /** Who decides what a drop means. Set once the owner exists, which is after the first dial. */
  owner: RouterSocketOwner | undefined;

  private readonly managed: Managed;
  private readonly retry: RetryStrategy;
  /** What the core reads the network from: a mirror of `source`, which may be asked at any time. */
  private readonly monitor = new NetworkMonitor({
    statusReporter: () => () => undefined,
    foregroundReporter: () => () => undefined,
  });
  private source: Network = deviceNetwork;
  private stopSource: (() => void) | undefined;
  private current: RouterConnection | undefined;
  private connectedOnce = false;
  private closed = false;
  private end: RouterEnd | undefined;
  /** What the last dial carried, for a refusal that may be the token's. */
  private sent: { carried: string | undefined; sentFor: string } | undefined;
  private sentTo = '';
  /** Whether the last dial was given up on for taking too long to open. */
  private late = false;
  /** Whether the first dial was already tried again with a new token. */
  private refreshed = false;
  /** Set by the look-up before a dial, for the verdict on the dial it stopped. */
  private goneAs: 'ended' | 'refused' | undefined;
  /** When the first of drops in a row happened, and what the last of them or of the dials was. */
  private since: number | undefined;
  private cause: Error | undefined;
  private silenceLimit = 0;
  /**
   * A dropped connection whose owner had not read all of it when the drop was judged: what is
   * unread may change whether it is dialled again, so the next dial waits for the reader.
   */
  private unsettled: RouterConnection | undefined;
  /** Dials in a row, and when the connection they ended in was made: one that lasted ends the row. */
  private dialled = 0;
  private connectedAt = 0;
  private giveUp: ReturnType<typeof setTimeout> | undefined;
  private readonly nexts: ((next: RouterConnection | RouterEnd) => void)[] = [];
  private readonly stopState: () => void;

  private constructor(
    private readonly backend: Backend,
    private readonly how: RouterDialling,
  ) {
    this.retry = retryStrategyOf(how.redialing ?? RECONNECT_DEFAULTS);
    this.managed = new ManagedSocket<Arrived, Message, void, Dial>({
      protocol: this.protocol(),
      logger: how.tag ? routerLogger.withExtraTags(how.tag) : routerLogger,
      network: this.monitor,
      retry: this.retry,
      // What a dial needs first has its own limits, and the dial its own below: this one is
      // only for a token that never comes.
      handshakeTimeoutMs: this.connectTimeoutMs * 2,
    });
    this.managed.on('*', (arrived) => this.current?.deliver(arrived));
    this.stopState = this.managed.state.subscribe((state) => {
      if (state.kind !== 'connected') {
        // Why it dropped, if it did, was set by the verdict on the way here.
        this.current?.end();
      }
      if (state.kind === 'reconnecting' && this.retry.attempt === 0) {
        // Hurried, from the start of the waits: the network or the app just came back.
        this.dialled = 0;
      }
      if (state.kind === 'reconnecting' || state.kind === 'offline') {
        const since = this.since ?? Date.now();
        const cause = this.cause ?? new SocketClosedError();
        this.owner?.waiting?.(
          state.kind === 'offline'
            ? { kind: 'offline', since, cause }
            : {
                kind: 'reconnecting',
                attempt: this.attempt,
                retryAt: state.retryAt,
                since,
                cause,
              },
        );
      }
      if (state.kind === 'closed') {
        this.finish(this.end ?? { reason: 'user' });
      }
    });
    this.follow(deviceNetwork);
  }

  /**
   * Dials the router, credentials included, and resolves with the first connection. A refusal
   * that may be the token's is tried once more with a new one. Rejects if it cannot be opened,
   * or when `signal` aborts.
   */
  static async open(
    backend: Backend,
    how: RouterDialling,
    signal?: AbortSignal,
  ): Promise<RouterConnection> {
    throwIfAborted(signal);
    const link = new RouterSocket(backend, how);
    const aborted = () => link.close();
    signal?.addEventListener('abort', aborted, { once: true });
    try {
      // Each dial has its own limit, and the first to fail for good ends the wait.
      await link.managed.connect(Infinity);
    } catch (cause) {
      link.close();
      throwIfAborted(signal);
      throw link.openFailure(cause);
    } finally {
      signal?.removeEventListener('abort', aborted);
    }
    if (!link.current) {
      link.close();
      throw new SocketClosedError();
    }
    return link.current;
  }

  /**
   * The connection after `after`, once the socket is back, or why it will not be. Resolves at
   * once when it already came back, or already ended.
   */
  next(after: RouterConnection): Promise<RouterConnection | RouterEnd> {
    if (this.current && this.current !== after) {
      return Promise.resolve(this.current);
    }
    if (this.closed) {
      return Promise.resolve(this.end ?? { reason: 'user' });
    }
    return new Promise((resolve) => {
      this.nexts.push(resolve);
    });
  }

  /** Reads the device's network from `source` from now on. */
  follow(source: Network): void {
    this.stopSource?.();
    this.source = source;
    this.stopSource = source.watch(() => {
      if (!this.connectedOnce) {
        // The first dial is not held for the network: it is tried, and fails if there is none.
        return;
      }
      const was = this.monitor.isOffline;
      this.readNetwork();
      if (this.monitor.isOffline === was) {
        // Woken with the network as it was: the app came back to the foreground.
        this.monitor.notifyForeground();
      }
    });
  }

  /** Dials now rather than once the wait before the next dial is out. */
  dialNow(): void {
    this.managed.dialNow();
  }

  /** Closes the socket for good. Safe to call twice. */
  close(): void {
    this.finish({ reason: 'user' });
  }

  /** @internal */
  carries(connection: RouterConnection): boolean {
    return connection === this.current && this.managed.isConnected;
  }

  /** @internal */
  write(message: Message): boolean {
    return this.managed.send(message);
  }

  /** @internal */
  watchSilence(connection: RouterConnection, limitMs: number): void {
    if (connection !== this.current || !this.managed.isConnected) {
      return;
    }
    this.silenceLimit = limitMs;
    this.managed.setSilenceLimit(limitMs);
  }

  /** @internal */
  silentFor(connection: RouterConnection): number {
    return connection === this.current ? this.managed.silentForMs : 0;
  }

  /** @internal A reader so far behind that dialling again would only fall behind again. */
  overflowed(connection: RouterConnection, failure: SocketClosedError): void {
    connection.end(failure);
    this.end = { reason: 'ended', cause: failure };
    void this.managed.disconnect(0, 4009, 'receive buffer exceeded');
  }

  /**
   * Which dial in a row the next one is, from 1. The count carries on over a connection that did
   * not last, as the waits do, and a dial hurried by the network coming back starts it over: that
   * one is the first again.
   */
  private get attempt(): number {
    return this.dialled + 1;
  }

  private get steadyMs(): number {
    return (this.how.redialing ?? RECONNECT_DEFAULTS).steadyMs;
  }

  private get connectTimeoutMs(): number {
    return (this.how.redialing ?? RECONNECT_DEFAULTS).connectTimeoutMs;
  }

  private get giveUpAfterMs(): number {
    return (this.how.redialing ?? RECONNECT_DEFAULTS).giveUpAfterMs;
  }

  /** The source is asked, not only listened to: it may know before it says. */
  private readNetwork(): void {
    const online = !this.source.offline();
    // Nothing is said of a network that was never known to be gone.
    if (online && this.monitor.isOnline === undefined) {
      return;
    }
    this.monitor.setStatus(online);
  }

  private finish(end: RouterEnd): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.end ??= end;
    clearTimeout(this.giveUp);
    this.stopSource?.();
    this.stopSource = undefined;
    this.current?.end();
    this.stopState();
    void this.managed.disconnect().finally(() => {
      this.managed.dispose();
      this.monitor.dispose();
    });
    for (const resolve of this.nexts.splice(0)) {
      resolve(this.end);
    }
  }

  private protocol(): Protocol {
    return {
      peer: 'the router',
      prepare: async () => {
        this.late = false;
        const unsettled = this.unsettled;
        if (unsettled) {
          // The owner closes the socket if what it reads says not to dial; the turn after the
          // last of it is read is for that. Kept until then, for a dial hurried meanwhile.
          await Promise.race([unsettled.read, wait(READ_OUT_MS)]);
          await wait(0);
          if (this.unsettled === unsettled) {
            this.unsettled = undefined;
          }
          if (this.closed) {
            throw new SocketClosedError();
          }
        }
        this.dialled += 1;
        if (this.connectedOnce) {
          this.goneAs = await this.owner?.goneBeforeDial?.();
          if (this.goneAs) {
            throw new SocketClosedError('the conversation is gone');
          }
        }
        // Read before the token is: a socket refused for one user is never dialled again as the next.
        const sentFor = this.backend.userId;
        const query =
          this.connectedOnce && this.owner
            ? this.owner.resumeQuery()
            : this.how.query;
        const url = await this.backend.socketURL(this.how.path, query);
        const headers = await this.backend.socketHeaders();
        const protocols = await this.backend.socketProtocols();
        this.sentTo = url;
        this.sent = {
          sentFor,
          carried:
            headers?.['Authorization']?.replace(/^Bearer /, '') ??
            protocols
              .find((p) => p.startsWith('stream-auth.'))
              ?.slice('stream-auth.'.length) ??
            undefined,
        };
        return { url, headers, protocols };
      },
      open: (dial) => {
        const raw = this.backend.openSocket(
          dial.url,
          dial.headers,
          dial.protocols,
        );
        raw.binaryType = 'arraybuffer';
        return listenedTo(raw, this.connectTimeoutMs, () => {
          this.late = true;
        });
      },
      decode: (data) => {
        if (typeof data === 'string') {
          // A text frame that is not JSON can only be a bug on the far side: it is skipped.
          const frame = JSON.parse(data) as Frame;
          return typeof frame === 'object' &&
            frame !== null &&
            !Array.isArray(frame)
            ? { message: frame, bytes: data.length * 2 }
            : undefined;
        }
        if (data instanceof ArrayBuffer) {
          return { message: new Uint8Array(data), bytes: data.byteLength };
        }
        return undefined;
      },
      // TypeScript 6's DOM types take only ArrayBuffer-backed views; the bytes are sent as they are.
      encode: (message) =>
        message instanceof Uint8Array ? message : JSON.stringify(message),
      nameOf: ({ message }) =>
        message instanceof Uint8Array ? 'audio' : (message.type ?? ''),
      connected: () => {
        if (!this.connectedOnce) {
          this.dialled = 0;
        }
        this.connectedAt = Date.now();
        this.connectedOnce = true;
        this.refreshed = false;
        this.silenceLimit = 0;
        const connection = new RouterConnection(this);
        this.current = connection;
        for (const resolve of this.nexts.splice(0)) {
          resolve(connection);
        }
      },
      verdict: (error, context) => this.verdict(error, context),
    };
  }

  private verdict(
    error: SocketError<string>,
    context: FailureContext,
  ): FailureVerdict {
    if (context.everConnected) {
      // Asked now, since the core holds the next dial for a network that is gone. Not before the
      // first connection: a first dial with no network fails, it is not waited out.
      this.readNetwork();
    }

    if (context.wasLive) {
      if (Date.now() - this.connectedAt >= this.steadyMs) {
        this.dialled = 0;
      }
      const connection = this.current;
      const dropped = this.droppedBy(error);
      connection?.end(dropped);
      const redials = connection ? this.owner?.redials(connection) : false;
      // Closed by the router on purpose, which is how it says the conversation is over. What the
      // owner has not read yet may still change its mind: it is asked to dial, and closes the
      // socket itself once it has read it all and would not.
      if (!dropped || !connection || (!redials && !connection.unread)) {
        this.end = { reason: 'ended', ...(dropped ? { cause: dropped } : {}) };
        return 'stop';
      }
      if (!redials) {
        this.unsettled = connection;
      }
      this.since = context.failingSince;
      this.cause = dropped;
      return this.windowOut() ? 'stop' : 'retry';
    }

    const cause = this.dialFailure(error);
    if (!context.everConnected) {
      // A browser is not told why an upgrade was refused, so a token the router no longer
      // takes looks like any other refusal: it is tried once more with a new one.
      // One that was never answered says nothing of the token, and is not tried again.
      if (
        error.kind === 'closed' &&
        !this.late &&
        !this.refreshed &&
        this.backend.expireToken(this.sent?.carried, this.sent?.sentFor)
      ) {
        this.refreshed = true;
        return 'refresh';
      }
      this.end = { reason: 'ended', cause };
      return 'stop';
    }

    if (this.goneAs) {
      this.end = {
        reason: 'gone',
        gone: this.goneAs,
        cause: this.cause ?? cause,
      };
      return 'stop';
    }
    this.since ??= context.failingSince;
    this.cause = cause;
    if (this.windowOut()) {
      return 'stop';
    }
    if (error.kind === 'closed' && !this.late) {
      // The next dial asks for a new token, should this one have been why.
      this.backend.expireToken(this.sent?.carried, this.sent?.sentFor);
    }
    this.owner?.dialFailed?.(cause, this.dialled);
    return 'retry';
  }

  /**
   * Whether the time to keep trying is out, counted from the first of drops in a row. While it
   * is not, a timer ends the socket when it is: a wait for the network, or for the next dial, is
   * not sat out past it.
   */
  private windowOut(): boolean {
    const since = this.since ?? Date.now();
    const left = since + this.giveUpAfterMs - Date.now();
    clearTimeout(this.giveUp);
    if (left <= 0) {
      this.end = {
        reason: 'gave_up',
        cause: this.cause ?? new SocketClosedError(),
      };
      return true;
    }
    this.giveUp = setTimeout(() => {
      if (this.closed || this.managed.isConnected) {
        return;
      }
      this.finish({
        reason: 'gave_up',
        cause: this.cause ?? new SocketClosedError(),
      });
    }, left);
    (this.giveUp as { unref?: () => void }).unref?.();
    return false;
  }

  /**
   * What dropped a live connection, or undefined for a normal close: 1000, or 1005 when the far
   * side sent no code at all.
   */
  private droppedBy(error: SocketError<string>): SocketClosedError | undefined {
    if (error.kind === 'silent') {
      return new SocketSilentError(
        Math.max(this.silenceLimit, this.managed.silentForMs),
      );
    }
    const code = error.closeCode;
    if (code === undefined) {
      return new SocketClosedError('the socket to the router failed');
    }
    if (code === 1000 || code === 1005) {
      return undefined;
    }
    return new SocketClosedError(
      `the router closed the socket (${code}${error.closeReason ? `: ${error.closeReason}` : ''})`,
      code,
    );
  }

  /** What a dial that did not end in a connection failed with, in this package's words. */
  private dialFailure(error: SocketError<string>): Error {
    if (error.cause instanceof Error) {
      return error.cause;
    }
    if (
      this.late ||
      error.kind === 'handshake-timeout' ||
      error.kind === 'prepare'
    ) {
      return new SocketClosedError(
        `the router did not open the socket within ${this.connectTimeoutMs} ms`,
      );
    }
    // A browser is told nothing about why an upgrade was refused. Where it was is usually the
    // answer; the query is left out, because it carries the credentials and errors end up in logs.
    return new SocketClosedError(
      `the router refused the socket at ${withoutQuery(this.sentTo)}`,
    );
  }

  /** What `open()` rejects with: why the first dial failed, in this package's words. */
  private openFailure(cause: unknown): Error {
    if (this.end && 'cause' in this.end && this.end.cause) {
      return this.end.cause;
    }
    return cause instanceof Error && 'kind' in cause
      ? this.dialFailure(cause as SocketError<string>)
      : cause instanceof Error
        ? cause
        : new SocketClosedError();
  }
}

/** A socket URL with its query, which holds the credentials, taken off. */
function withoutQuery(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return url.split('?')[0] ?? '';
  }
}

/**
 * `raw` as the core reads a WebSocket, through `onopen` and the like. The `webSocket` option
 * promises only `addEventListener`, which is all that is asked of `raw`.
 *
 * A dial into a network that went quiet is never answered: one not open within `openWithinMs` is
 * closed and reported as closed, `late` having been told first.
 */
function listenedTo(
  raw: WebSocketLike,
  openWithinMs: number,
  late: () => void,
): ReturnType<Protocol['open']> {
  const socket: ReturnType<Protocol['open']> = {
    get readyState() {
      return raw.readyState;
    },
    onopen: null,
    onclose: null,
    onerror: null,
    onmessage: null,
    send: (data) => raw.send(data as string),
    close: (code, reason) => {
      clearTimeout(opening);
      if (code === undefined) {
        raw.close();
      } else {
        raw.close(code, reason);
      }
    },
  };
  const opening = setTimeout(() => {
    late();
    const closed = socket.onclose;
    raw.close();
    closed?.({});
  }, openWithinMs);
  (opening as { unref?: () => void }).unref?.();
  raw.addEventListener('open', (event) => {
    clearTimeout(opening);
    socket.onopen?.(event);
  });
  raw.addEventListener('close', (event) => {
    clearTimeout(opening);
    socket.onclose?.(event);
  });
  raw.addEventListener('error', (event) => socket.onerror?.(event));
  raw.addEventListener('message', (event) => socket.onmessage?.(event));
  return socket;
}
