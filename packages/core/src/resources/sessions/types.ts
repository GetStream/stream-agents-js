import type { Schemas } from '../../client/client.js';
import type { SessionOptions } from '../../session/types.js';

/**
 * What a session can be opened with, beyond which agent is holding it.
 *
 * Everything the wire takes is here: the labels a person finds the conversation by again,
 * the models this one conversation overrules, and `incognito` for one that is not to be
 * found again at all. The names are the wire's names, with the two-word ones spelled the
 * way the rest of the SDK spells them.
 */
export interface SessionSpec extends Omit<
  Schemas['CreateSessionRequest'],
  'agent' | 'config_id' | 'model_overwrites' | 'tools' | 'timezone'
> {
  /**
   * The app's own page a connector's sign-in goes back to, as `returnURL` and `returnUrl` are on
   * iOS and Android: https, or http on localhost, of the page that opens the sign-in, or a native
   * app's own scheme in reverse domain form, such as `com.example.app:/signed-in`. One a device
   * sends has to match an entry in the app policy's `allowed_return_urls`, which your backend
   * lists it in; otherwise the session is refused with a 400 `validation_failed`. The same as the
   * wire's `return_url`, which this wins over when both are given.
   */
  returnUrl?: string;
  /**
   * What to change about the models for this conversation alone. Server side only: a device
   * sending it is refused with a 403.
   */
  modelOverwrites?: Schemas['ModelOverwrites'];
  /**
   * The person's IANA zone, such as `Europe/Lisbon`. The agent tells the date and the hour in
   * it, and for a user the caller may name it is remembered as theirs for the scheduled tasks
   * and sessions that follow. A zone the router does not know is refused with a 400
   * `invalid_timezone`, and the session is not opened.
   *
   * Left out in a page, it is the zone the browser reports for this device, sent only when it
   * reads as a zone name: `UTC`, or one with a slash in it. Left out anywhere else, such as on
   * a server, a React Native app or a web worker, none is sent, because the zone of the
   * machine running the code is not known to be the caller's; an app there that knows the
   * person's zone passes it. An empty string sends none anywhere, which leaves the user's
   * stored zone, then the agent config's default, to decide.
   */
  timezone?: string;
  /**
   * The team the conversation's work is counted under, its team spend limits included, for a
   * backend opening one for a team: 1 to 59 letters, digits, _ . and -. Left out, it is the
   * team the caller's token names, else the agent's `tags: team`. A token signed for another
   * team is refused with a 400. Server side only: a device sending one is refused with a 403.
   */
  team?: string;
}

/** Opening a session, plus how it is watched. */
export interface CreateSessionOptions extends SessionSpec, SessionOptions {}

/**
 * Which of an agent's old conversations to list, as the wire spells it: the keys of one object
 * are ANDed, and `$and` and `$or` each take 1 to 10 filters and nest up to 3 deep. These are
 * all the fields there are; the router refuses any other key with a 400.
 *
 * ```ts
 * const filter: SessionFilter = {
 *   $or: [{ project_id: "health" }, { project_id: "billing" }],
 * };
 * ```
 *
 * One package serves a page and a server, so `review_score` and `user_id` are typed here for
 * both; only a server-side caller may use them.
 */
export interface SessionFilter {
  /** Every one of these filters holds. */
  $and?: readonly SessionFilter[];
  /**
   * At least one of these filters holds. It chooses among the sessions the caller may see and
   * never adds to them. `text` and `user_id` are refused inside it.
   */
  $or?: readonly SessionFilter[];
  /**
   * The agent name the session was opened against. A query through `agent.sessions` always
   * sets the top-level one to its own agent, whatever is put here.
   */
  agent?: string | { readonly $eq: string };
  /** The project the session belongs to: one, as a string or `$eq`, or any of up to 50 as `$in`. */
  project_id?:
    string | { readonly $eq: string } | { readonly $in: readonly string[] };
  /**
   * Server side only: the score from 1 to 5 the review gave the conversation, as a number or
   * as `$eq`, `$gt`, `$gte`, `$lt` and `$lte`, every one of which has to hold. A session nobody
   * reviewed matches none. A device asking for it is refused.
   */
  review_score?:
    | number
    | {
        readonly $eq?: number;
        readonly $gt?: number;
        readonly $gte?: number;
        readonly $lt?: number;
        readonly $lte?: number;
      };
  /**
   * Full text over the title, description, project and agent name, which `sessions.search`
   * sets. Once per filter, at its top level or in a top-level `$and`, and never inside `$or`.
   */
  text?: { readonly $q: string };
  /**
   * Server side only: whose sessions to list. An end user's token is already narrowed to their
   * own. Only at the top level of the filter or in a top-level `$and`.
   */
  user_id?: string | { readonly $eq: string };
}

/**
 * What a query can be ordered by. `last_message_at` is when the agent last answered, or when
 * the session began. `pinned` lists the pinned sessions first, descending only. `relevance` is
 * the order of a text search and nothing else. `review_score` is server side only.
 */
export type SessionSortField = Schemas['SessionSortField'];

/**
 * One step of a query's order. `direction` is -1 for descending, which it is when left out,
 * or 1 for ascending.
 *
 * The orders the router takes: `[{ field: "last_message_at" }]`; `[{ field: "pinned" }]`,
 * alone or followed by `last_message_at`; `[{ field: "review_score" }]`, server side only;
 * and `[{ field: "relevance" }]`, only with a `text` filter.
 */
export interface SessionSort {
  field: SessionSortField;
  direction?: -1 | 1;
}

/** Which of an agent's old conversations to list, in what order, a page at a time. */
export interface SessionQuery {
  /** Which sessions. Omitted is every one of the agent's the caller may see. */
  filter?: SessionFilter;
  /** The order. Omitted is `last_message_at`, newest first. */
  sort?: readonly SessionSort[];
  /** Up to 200. Omitted is 25. */
  limit?: number;
  /** The `next_cursor` of the page before, sent with the same filter and sort. */
  cursor?: string;
}

/** A search's filter and paging. It takes no sort: a search is ordered by relevance. */
export type SessionSearch = Omit<SessionQuery, 'sort'>;
