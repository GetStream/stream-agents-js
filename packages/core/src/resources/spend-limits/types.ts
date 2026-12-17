import type { Schemas } from '../../client/client.js';
import type { Amount } from '../usd.js';

/** What a limit, a grant, a reset or a usage read is about. */
export type LimitSubject = Schemas['LimitSubject'];

/** The window a limit counts in: `daily`, `weekly`, `biweekly` or `monthly`. */
export type LimitInterval = Schemas['LimitInterval'];

/** Whose ids a limit names, which the router works out from the ids when none is given. */
export type LimitLevel = Schemas['LimitLevel'];

/** The ids that name one subject. Each is left out where the subject has none. */
export interface SubjectIds {
  readonly appId?: string;
  readonly apiKey?: string;
  readonly userId?: string;
  /** A team, for subject `team`, or `app_team` with an `appId`. */
  readonly team?: string;
  /** A usage category, for subject `category`, or `app_category` with an `appId`. Never a team. */
  readonly category?: string;
}

/**
 * A limit to create: what one subject may spend in each window of `interval`.
 *
 * The level is the most specific one the ids name, which the router works out: `user` with a
 * `userId` is that user's own limit, `user` with only an `appId` the default for every user
 * of the app, and `user` alone the default for every user of the organization. Keys go the
 * same way. `level` overrides it. A `team` or `category` with an `appId` is the one within
 * that app.
 */
export interface LimitSpec extends SubjectIds {
  readonly subject: LimitSubject;
  readonly interval: LimitInterval;
  readonly amount: Amount;
  readonly level?: LimitLevel;
  readonly note?: string;
}

/** Which limits `list` reads. Empty is every limit. */
export interface LimitFilter extends SubjectIds {
  readonly subject?: LimitSubject;
  readonly level?: LimitLevel;
  readonly interval?: LimitInterval;
}

/** One subject, for what it spent. */
export interface LimitTarget extends SubjectIds {
  readonly subject: LimitSubject;
}

/**
 * Counts a subject's limits from now until each window ends: every interval's, or only those
 * in `intervals`. Nothing is refunded: what it spent stays spent.
 */
export interface LimitReset extends LimitTarget {
  readonly reason: string;
  readonly intervals?: readonly LimitInterval[];
}

/**
 * A one-time amount one subject may spend past its own spent limits, until it is used up,
 * `expiresAt` passes or it is revoked. It never lifts a parent's limit or Stream's.
 */
export interface GrantSpec extends LimitTarget {
  readonly amount: Amount;
  readonly reason: string;
  /** Left out, the router's default. */
  readonly expiresAt?: Date;
}

/** Which grants `grants` reads. Empty is every grant. */
export interface GrantFilter extends SubjectIds {
  readonly subject?: LimitSubject;
  readonly state?: Schemas['LimitGrantState'];
}
