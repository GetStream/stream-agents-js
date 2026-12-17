import { RetryStrategy } from '@stream-io/ws';

import type { Schemas } from '../client/client.js';
import { ConfigurationError } from '../errors/index.js';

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
 * The kinds are the ones `@stream-io/ws` gives the chat socket.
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
