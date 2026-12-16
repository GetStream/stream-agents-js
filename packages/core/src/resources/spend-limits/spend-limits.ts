import type { StreamAgents } from '../../client/client.js';
import type { Schemas } from '../../client/client.js';
import { ConfigurationError } from '../../errors/index.js';
import type { Amount } from '../usd.js';
import {
  bodyIds,
  filtering,
  limitMicros,
  oneSubject,
  queryIds,
  target,
} from './subjects.js';
import type {
  GrantFilter,
  GrantSpec,
  LimitFilter,
  LimitReset,
  LimitSpec,
  LimitTarget,
} from './types.js';

/** The page size lists are read in, the most the router answers. */
const PAGE = 200;

/**
 * The customer's spend limits: on the organization, its apps, keys, end users, teams and
 * usage categories. Server side only: the router refuses a user's token with a 403
 * `server_side_only`.
 *
 * Every limit here is the customer's own. Stream's spend limit for the organization is never
 * among them, and nothing here lifts it.
 *
 * Work a limit refuses fails with a `RouterError` of status 402 and code
 * `spend_limit_reached`, or 429 `user_limit_reached` for one end user's limit. Stream's own
 * limit refuses with 402 `system_limit_reached`.
 *
 * ```ts
 * await api.spendLimits.create({ subject: "organization", interval: "monthly", amount: USD.dollars(20_000) });
 * ```
 */
export class SpendLimits {
  private readonly client: StreamAgents;

  constructor(client: StreamAgents) {
    this.client = client;
  }

  /** Every limit the filter matches, read page by page. */
  async list(filter: LimitFilter = {}): Promise<readonly Schemas['Limit'][]> {
    const subject = filtering(filter);
    const limits: Schemas['Limit'][] = [];
    let cursor: string | undefined;
    for (;;) {
      const page = await this.client.get('/v1/spend/limits', {
        query: {
          subject,
          level: filter.level,
          interval: filter.interval,
          ...queryIds(filter),
          limit: PAGE,
          cursor,
        },
      });
      limits.push(...(page.items ?? []));
      if (!page.has_more || !page.next_cursor) {
        return limits;
      }
      cursor = page.next_cursor;
    }
  }

  /** One limit, by its id. */
  get(limitId: number): Promise<Schemas['Limit']> {
    return this.client.get('/v1/spend/limits/{limit_id}', {
      path: { limit_id: limitId },
    });
  }

  /**
   * Creates a limit.
   *
   * The router refuses with code `limit_above_parent` (the limit is above one of a subject
   * that contains it), `limit_exists` (the subject has one at that level and interval: change
   * it with `setAmount`) or `use_team`.
   */
  async create(limit: LimitSpec): Promise<Schemas['Limit']> {
    const subject = target(limit);
    if (!limit.interval) {
      throw new ConfigurationError('a spend limit needs an interval');
    }
    return this.client.post('/v1/spend/limits', {
      body: {
        subject,
        interval: limit.interval,
        limit_micros: limitMicros(limit.amount),
        ...bodyIds(limit),
        ...(limit.level ? { level: limit.level } : {}),
        ...(limit.note ? { note: limit.note } : {}),
      },
    });
  }

  /** Changes what a limit allows. What it is on never changes. */
  async setAmount(limitId: number, amount: Amount): Promise<Schemas['Limit']> {
    return this.update(limitId, { limit_micros: limitMicros(amount) });
  }

  /** Changes a limit's note. An empty one clears it. */
  setNote(limitId: number, note: string): Promise<Schemas['Limit']> {
    return this.update(limitId, { note });
  }

  /** @internal Changes the amount and the note in one request. */
  update(
    limitId: number,
    change: Schemas['LimitChange'],
  ): Promise<Schemas['Limit']> {
    return this.client.patch('/v1/spend/limits/{limit_id}', {
      path: { limit_id: limitId },
      body: change,
    });
  }

  /** Deletes a limit. Its subject's spend from then on is held only to its parents'. */
  delete(limitId: number): Promise<void> {
    return this.client.delete('/v1/spend/limits/{limit_id}', {
      path: { limit_id: limitId },
    });
  }

  /**
   * Counts a subject's limits from now. The router refuses with code `no_limit` a subject
   * with no limit of the customer's.
   */
  async reset(reset: LimitReset): Promise<Schemas['SubjectUsage']> {
    if (!reset.reason) {
      throw new ConfigurationError('a reset needs a reason');
    }
    const subject = oneSubject(reset);
    return this.client.post('/v1/spend/limits/usage/reset', {
      body: {
        subject,
        reason: reset.reason,
        ...bodyIds(reset),
        ...(reset.intervals && reset.intervals.length > 0
          ? { intervals: reset.intervals }
          : {}),
      },
    });
  }

  /** What one subject spent in its current windows, against its limits and grants. */
  async usage(of: LimitTarget): Promise<Schemas['SubjectUsage']> {
    const subject = oneSubject(of);
    const listed = (value: string | undefined) => (value ? [value] : undefined);
    const answered = await this.client.get('/v1/spend/limits/usage', {
      query: {
        subject,
        app_id: listed(of.appId),
        api_key_id: listed(of.apiKey),
        user_id: listed(of.userId),
        team: listed(of.team),
        category: listed(of.category),
      },
    });
    const [one] = answered;
    if (answered.length !== 1 || !one) {
      throw new ConfigurationError(
        `reading the spend of one ${subject}: the router answered ${answered.length}`,
      );
    }
    return one;
  }

  /**
   * Gives one subject a one-time amount past its spent limits. "$10 more today" is a grant
   * that expires at the next midnight UTC.
   */
  async grant(grant: GrantSpec): Promise<Schemas['LimitGrant']> {
    if (!grant.reason) {
      throw new ConfigurationError('a grant needs a reason');
    }
    const subject = oneSubject(grant);
    return this.client.post('/v1/spend/limits/grants', {
      body: {
        subject,
        amount_micros: limitMicros(grant.amount),
        reason: grant.reason,
        ...bodyIds(grant),
        ...(grant.expiresAt
          ? { expires_at: grant.expiresAt.toISOString() }
          : {}),
      },
    });
  }

  /** Every grant the filter matches, newest first, read page by page. */
  async grants(
    filter: GrantFilter = {},
  ): Promise<readonly Schemas['LimitGrant'][]> {
    const subject = filtering(filter);
    const grants: Schemas['LimitGrant'][] = [];
    let cursor: string | undefined;
    for (;;) {
      const page = await this.client.get('/v1/spend/limits/grants', {
        query: {
          subject,
          state: filter.state,
          ...queryIds(filter),
          limit: PAGE,
          cursor,
        },
      });
      grants.push(...(page.items ?? []));
      if (!page.has_more || !page.next_cursor) {
        return grants;
      }
      cursor = page.next_cursor;
    }
  }

  /** Ends a grant before it is used up or expires. */
  async revokeGrant(
    grantId: number,
    reason: string,
  ): Promise<Schemas['LimitGrant']> {
    if (!reason) {
      throw new ConfigurationError('revoking a grant needs a reason');
    }
    return this.client.post('/v1/spend/limits/grants/{grant_id}/revoke', {
      path: { grant_id: grantId },
      body: { reason },
    });
  }

  /** Gives back a revoked grant what it had left. */
  async unrevokeGrant(
    grantId: number,
    reason: string,
  ): Promise<Schemas['LimitGrant']> {
    if (!reason) {
      throw new ConfigurationError('unrevoking a grant needs a reason');
    }
    return this.client.post('/v1/spend/limits/grants/{grant_id}/unrevoke', {
      path: { grant_id: grantId },
      body: { reason },
    });
  }
}
