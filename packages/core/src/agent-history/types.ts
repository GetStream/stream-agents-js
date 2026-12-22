import type { SessionFilter } from '../resources/sessions/types.js';

/** One past conversation, as a history list shows it. */
export type AgentHistoryItem = {
  /** The session's id, which `AgentSessionState.switchTo` takes. */
  readonly id: string;
  readonly title: string | undefined;
  readonly isPinned: boolean;
  /** When the agent last answered, or when the conversation began if it never did. */
  readonly lastActiveAt: Date;
};

/**
 * Which of the agent's conversations a list has: the filter of `agent.sessions.query`, without a
 * text, which is the list's query. An end user's token filters by project alone:
 *
 * ```ts
 * const filter: AgentHistoryFilter = { project_id: { $in: ["health", "billing"] } };
 * ```
 */
export interface AgentHistoryFilter extends Omit<
  SessionFilter,
  '$and' | '$or' | 'agent' | 'text'
> {
  /** Every one of these filters holds. */
  readonly $and?: readonly AgentHistoryFilter[];
  /** At least one of these filters holds. */
  readonly $or?: readonly AgentHistoryFilter[];
}

/** Everything an `AgentHistoryList` shows, as one value. */
export type AgentHistoryListValue = {
  /** Pinned first, then newest first. */
  readonly items: readonly AgentHistoryItem[];
  /**
   * How the last read went. It stays `ready` while the list is read again, and if that or its
   * next page fails. It is `failed` when that leaves nothing to show, and `idle` while there is
   * neither a query nor a filter to read for.
   */
  readonly status: 'idle' | 'loading' | 'ready' | 'failed';
  /** Why the last read failed, until one succeeds. */
  readonly error: unknown;
  /** Whether there are conversations after `items`, which `loadMore()` reads. */
  readonly hasMore: boolean;
  /** Whether that next page is being read. */
  readonly isLoadingMore: boolean;
  /** What is searched for, as it was typed. */
  readonly query: string;
  readonly filter: AgentHistoryFilter | undefined;
  /** Whether `items` do not answer `query` and `filter` yet: they are those from before. */
  readonly isSearching: boolean;
};

/** Everything an `AgentHistoryState` shows, as one value: all the agent's conversations. */
export type AgentHistoryStateValue = Omit<
  AgentHistoryListValue,
  'filter' | 'isSearching' | 'query' | 'status'
> & {
  /** As a list's, but never `idle`. */
  readonly status: Exclude<AgentHistoryListValue['status'], 'idle'>;
  /** Why the last rename, pin or delete was refused, until one is made. */
  readonly changeError: unknown;
};

/** What an `AgentHistoryList` reads: with neither a query nor a filter, nothing. */
export type AgentHistoryListOptions = {
  /** What to search for. */
  readonly query?: string | undefined;
  readonly filter?: AgentHistoryFilter | undefined;
  /**
   * Whether the list is read again each time the history is, which with `useAgentHistoryState`
   * is as each reply ends: one more request each time. Without it, call the list's `reload()`.
   */
  readonly reloadsWithHistory?: boolean | undefined;
};

/** How an `AgentHistoryState` reads, and every list of it. */
export type AgentHistoryStateOptions = {
  /** How many conversations one read asks for: 50 unless given, up to 200. */
  readonly pageSize?: number | undefined;
};
