/** One past conversation, as a history list shows it. */
export type AgentHistoryItem = {
  /** The session's id, which `AgentSessionState.switchTo` takes. */
  readonly id: string;
  readonly title: string | undefined;
  readonly isPinned: boolean;
  /** When the agent last answered, or when the conversation began if it never did. */
  readonly lastActiveAt: Date;
};

export type AgentHistoryStateValue = {
  /** Pinned first, then newest first. */
  readonly items: readonly AgentHistoryItem[];
  /** How the list shown was read. It stays `ready` while being refreshed. */
  readonly status: 'loading' | 'ready' | 'failed';
  /** The last failed read's error, until a read succeeds. */
  readonly error: unknown;
  /** What is typed in the search. */
  readonly search: string;
  /** The search `items` answer, behind `search` until the answer arrives. */
  readonly searched: string;
  readonly hasMore: boolean;
  readonly isLoadingMore: boolean;
};

export type AgentHistoryStateOptions = {
  /** How many conversations one read asks for: 50 unless given, up to 200. */
  readonly pageSize?: number | undefined;
};
