/** One past conversation, as a history list shows it. */
export type AgentHistoryItem = {
  /** The session's id, which `AgentSessionState.switchTo` takes. */
  readonly id: string;
  readonly title: string | undefined;
  readonly isPinned: boolean;
  /** When the agent last answered, or when the conversation began if it never did. */
  readonly lastActiveAt: Date;
};

/** Everything a history list shows, as one value. */
export type AgentHistoryStateValue = {
  /** Pinned first, then newest first. */
  readonly items: readonly AgentHistoryItem[];
  /**
   * How the last read went. It stays `ready` while the list shown is refreshed, and if that or
   * its next page fails. It is `failed` when that leaves nothing to show: `items` are then none,
   * or still those of `searched` after a search that failed.
   */
  readonly status: 'loading' | 'ready' | 'failed';
  /**
   * The last failure, of a read or of a change. A read that succeeds clears it, and so does a
   * change unless `status` is `failed`.
   */
  readonly error: unknown;
  /** What is typed in the search. */
  readonly search: string;
  /** The search `items` answer, behind `search` until the answer arrives. */
  readonly searched: string;
  /** Whether there are conversations after `items`, which `loadMore()` reads. */
  readonly hasMore: boolean;
  /** Whether that next page is being read. */
  readonly isLoadingMore: boolean;
};

/** How an `AgentHistoryState` reads. */
export type AgentHistoryStateOptions = {
  /** How many conversations one read asks for: 50 unless given, up to 200. */
  readonly pageSize?: number | undefined;
};
