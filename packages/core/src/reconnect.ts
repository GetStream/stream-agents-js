import { NetworkMonitor, RetryStrategy } from '@stream-io/ws';

import type { Schemas } from './client.js';
import { ConfigurationError } from './errors/index.js';

/**
 * What a socket that came back was told: `resumed`.
 *
 * `complete` is false when some of what was said while the socket was away is gone, because the
 * router restarted, the conversation was reopened, or more was missed than the router keeps: read
 * it back from the conversation (`responses.items`, or `chat.readLatest()` for a written one).
 * `command` is the receipt of the last question asked, when the router knows it. One whose state
 * is `interrupted` was stopped by the router going away and is never answered: ask it again.
 */
export interface Resumption {
  readonly complete: boolean;
  readonly command?: Schemas['CommandReceipt'];
}

/**
 * Where a socket to the router is, for a page to show.
 *
 * - `connecting`: the first dial is under way.
 * - `connected`: carrying the conversation. `resumed` is set once it came back after a drop.
 * - `reconnecting`: it dropped and is being dialled again. `attempt` counts from 1, `retryAt` is
 *   when the next dial goes (milliseconds since the epoch), `since` when it dropped (the first of
 *   drops in a row, none of whose sockets lasted 10 s), and `cause` what dropped it or what
 *   the last dial failed with.
 * - `offline`: it dropped while the device has no network. Nothing is dialled until it has.
 * - `closed`: it will not come back by itself. `reason` says why: `user`, this side closed it,
 *   which ended the conversation, `detached`, this client let go of a conversation that goes
 *   on, `ended` by the router (or the conversation is over), `refused` by the router,
 *   `gave_up` after trying for as long as it was allowed to, or `unwatched`, a session opened
 *   with `watch: false`. `cause` is the error behind it, when there was one. One more is named
 *   and not yet given: `signed_out`, the person the session was opened as signed out.
 *
 * The kinds are the ones `@stream-io/ws/coordinator` gives the chat socket.
 *
 * More kinds and reasons can be added in a minor release: a `switch` over either needs a
 * `default`.
 */
export type ConnectionState =
  | { readonly kind: 'connecting' }
  | { readonly kind: 'connected'; readonly resumed?: Resumption }
  | {
      readonly kind: 'reconnecting';
      readonly attempt: number;
      readonly retryAt: number;
      readonly since: number;
      readonly cause: Error;
    }
  | { readonly kind: 'offline'; readonly since: number; readonly cause: Error }
  | {
      readonly kind: 'closed';
      readonly reason:
        | 'user'
        | 'ended'
        | 'refused'
        | 'gave_up'
        | 'unwatched'
        | 'detached'
        | 'signed_out';
      readonly cause?: Error;
    };

/**
 * How a dropped socket is dialled again.
 *
 * Each wait doubles from a quarter of a second up to 30 s, half of it random so a router that
 * restarts is not dialled by every client at once. A connection that stayed up 10 s starts the
 * waits over; one that drops sooner carries on from where they were, so a link that accepts and
 * drops at once is not dialled twice a second.
 */
export interface ReconnectOptions {
  /**
   * How long to keep trying before giving up, in milliseconds. Five minutes by default. Counted
   * from the first of drops in a row: a link that takes the socket and drops it at once is not
   * given the whole time again on each.
   */
  giveUpAfterMs?: number;
  /**
   * How long one dial may take before it counts as failed, and the next is waited for. 10 s by
   * default. A network that went away without a word takes a dial as long as the device's own
   * connect timeout, minutes, and the page would say `attempt 1` all that while.
   */
  connectTimeoutMs?: number;
  /** @internal The ceiling of the first wait. Tests shorten it. */
  baseDelayMs?: number;
  /** @internal The longest wait. Tests shorten it. */
  maxDelayMs?: number;
  /** @internal How long a connection must last for its drop to start the waits over. */
  steadyMs?: number;
}

/** @internal The defaults of `ReconnectOptions`. Five minutes is how long the router holds a text session nobody watches. */
export const RECONNECT_DEFAULTS: Required<ReconnectOptions> = Object.freeze({
  giveUpAfterMs: 5 * 60_000,
  connectTimeoutMs: 10_000,
  baseDelayMs: 500,
  maxDelayMs: 30_000,
  steadyMs: 10_000,
});

/**
 * @internal The waits between a session's dials: each up to twice the one before, from
 * `baseDelayMs` to `maxDelayMs`, half of it random.
 */
export function retryStrategyOf(
  options: Pick<
    Required<ReconnectOptions>,
    'baseDelayMs' | 'maxDelayMs' | 'steadyMs'
  > = RECONNECT_DEFAULTS,
): RetryStrategy {
  return new RetryStrategy({
    // A `RetryStrategy` counts its first wait from twice its base.
    baseMs: options.baseDelayMs / 2,
    maxMs: options.maxDelayMs,
    stableAfterMs: options.steadyMs,
  });
}

/**
 * @internal The options a session reconnects with, its defaults in place of what was left out or
 * given as undefined, or undefined for `false`. Throws for a wait or a window that is not a number
 * of milliseconds above zero, which would dial in a loop with no wait between, or never give up.
 */
export function reconnectOptionsOf(
  given: false | ReconnectOptions | undefined,
): Required<ReconnectOptions> | undefined {
  if (given === false) {
    return undefined;
  }
  const resolved: Required<ReconnectOptions> = { ...RECONNECT_DEFAULTS };
  for (const key of Object.keys(
    RECONNECT_DEFAULTS,
  ) as (keyof ReconnectOptions)[]) {
    const value: unknown = given?.[key];
    if (value === undefined) {
      continue;
    }
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      throw new ConfigurationError(
        `reconnect.${key} is a number of milliseconds above zero, not ${String(value)}`,
      );
    }
    resolved[key] = value;
  }
  if (resolved.maxDelayMs < resolved.baseDelayMs) {
    throw new ConfigurationError(
      `reconnect.maxDelayMs (${resolved.maxDelayMs}) is shorter than reconnect.baseDelayMs (${resolved.baseDelayMs})`,
    );
  }
  return resolved;
}

/**
 * The device's network, for every session and conversation, the ones already open included: the
 * network is the device's, not one client's. In a browser it follows the
 * `online` and `offline` events, and takes a page shown again for the app coming back.
 * `@stream-io/stream-agents-react-native` has it read `@react-native-community/netinfo` and
 * `AppState` instead. An app with another way to tell says so here:
 *
 * ```ts
 * network.setStatusReporter((report) => onConnectivityChange(report));
 * // or, as it changes
 * network.setStatus(false);
 * // the app is back in the foreground
 * network.notifyForeground();
 * ```
 *
 * A session that drops while the network is known to be gone shows `offline` and dials nothing
 * until it is back, so say it is gone only when that is known: a reachability check that a
 * firewall can fail would hold every reconnect.
 */
export const network = new NetworkMonitor();

/**
 * @internal What a session's reconnect reads: whether the device has a network, and a call when
 * it comes back or the page or app is shown again, so it dials at once rather than wait.
 */
export interface Network {
  /** Whether the device says it has no network. Never true where it cannot tell. */
  offline(): boolean;
  /**
   * Calls `wake` when the network comes back or the page or app is shown again. Returns what
   * stops it.
   */
  watch(wake: () => void): () => void;
}

/**
 * @internal The device's, as `network` has it. A watch wakes when the network goes or comes
 * back, and when the app comes back: not on a reading that changed nothing, such as the first one
 * of a network that was there all along, which would dial with no wait between.
 */
export const deviceNetwork: Network = {
  offline() {
    return network.isOffline;
  },
  watch(wake) {
    const stopStatus = followNetwork(() => wake());
    const stopForeground = network.onForeground(wake);
    return () => {
      stopStatus();
      stopForeground();
    };
  },
};

/**
 * @internal Calls `changed` with whether the device has gone offline, each time its network
 * went or came back. Returns what stops it.
 */
export function followNetwork(changed: (gone: boolean) => void): () => void {
  // What is known when it starts is where it starts from, not a change: a reporter says what it
  // knows as soon as it is listened to.
  let gone: boolean | undefined;
  const stop = network.subscribe((isOnline) => {
    const now = isOnline === false;
    if (gone !== undefined && now !== gone) {
      gone = now;
      changed(now);
    }
  });
  gone = network.isOffline;
  return stop;
}

/**
 * How many of the router's healthcheck intervals may pass with nothing read before a socket is
 * taken for dead: two would drop one that a busy event loop or a slow hop held up for a moment,
 * and three is as long as the router's spec gives.
 */
export const HEALTHCHECKS_MISSED = 2.5;

/**
 * @internal The healthcheck intervals a router is taken at its word for. Outside them a router is wrong,
 * and its word would drop every socket the moment it opens, or never notice a dead one.
 */
export const HEALTHCHECK_INTERVAL_MS = Object.freeze({
  min: 1_000,
  max: 5 * 60_000,
});

/**
 * @internal A signal that aborts after `ms`, as `AbortSignal.timeout`, which some runtimes the
 * package runs in, such as React Native's Hermes, do not have. `clear` lets go of its timer once
 * what it bounds is over.
 */
export function timeoutSignal(ms: number): {
  readonly signal: AbortSignal;
  clear(): void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  (timer as { unref?: () => void }).unref?.();
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

/** Waits, or stops waiting as soon as `signal` aborts. */
export function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, Math.max(0, ms));
    signal.addEventListener('abort', done, { once: true });
  });
}
