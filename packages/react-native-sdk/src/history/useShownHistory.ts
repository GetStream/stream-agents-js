import type {
  AgentHistoryList,
  AgentHistoryListValue,
  AgentHistoryState,
  AgentHistoryStateValue,
} from '@stream-io/stream-agents';
import {
  useAgentHistoryList,
  useStableCallback,
  useStateStore,
} from '@stream-io/stream-agents/react';
import { useEffect, useState } from 'react';

/** What the list's room shows. */
export const bodyOf = (
  value: AgentHistoryStateValue | AgentHistoryListValue,
) => {
  const { hasMore, items, status } = value;
  if (status !== 'ready') {
    return status;
  }
  if (items.length > 0) {
    return 'list';
  }
  // Every loaded row was deleted: the next page is on its way.
  if (hasMore) {
    return 'loading';
  }
  // The history's own list has no query.
  if (!('query' in value)) {
    return 'empty';
  }
  // Nothing is said while a search is under way, which would flash between keystrokes.
  if (value.isSearching) {
    return 'searching';
  }
  return value.query.trim() ? 'noResults' : 'empty';
};

/**
 * What is typed in the search of `state`, or of `list` once one is given, and what the view shows:
 * what that found, or before it has, all there is to search.
 */
export const useShownHistory = (
  state: AgentHistoryState,
  list: AgentHistoryList | undefined,
) => {
  const all = useStateStore(state.state);
  const given = useStateStore(list?.state);
  const searched = list ?? state;
  const [typed, setTyped] = useState<{
    readonly text: string;
    /** What it searches. With another one, or one that has a query by now, the search is over. */
    readonly searched: AgentHistoryState | AgentHistoryList;
  }>();
  // Two queries can't be sent as one: an "or" in either would find what the other leaves out.
  const canSearch = !given?.query.trim();
  const isOver =
    typed !== undefined && (typed.searched !== searched || !canSearch);
  if (isOver) {
    setTyped(undefined);
  }
  const text = (!isOver && typed?.text) || '';
  const isBlank = !text.trim();
  const search = useAgentHistoryList(state, {
    filter: isBlank ? undefined : given?.filter,
    query: isBlank ? undefined : text,
    reloadsWithHistory: true,
  });
  const found = useStateStore(search?.state);
  const setSearch = useStableCallback((to: string) =>
    setTyped({ searched, text: to }),
  );
  const shown = { canSearch, search: text, setSearch };
  // The first answer to a search is not in yet, as opposed to a retry of one that failed.
  const isFirst = found?.status === 'loading' && found.isSearching;
  if (!isBlank && search && found && found.status !== 'idle' && !isFirst) {
    return { ...shown, source: search, value: found };
  }
  return list && given && given.status !== 'idle'
    ? { ...shown, source: list, value: given }
    : { ...shown, source: state, value: all };
};

/** Loads the next page of `list`, and says when one failed, for a button that asks for it again. */
export const useLoadMore = (
  list: AgentHistoryState | AgentHistoryList,
  {
    hasMore,
    isLoadingMore,
    items,
    status,
  }: AgentHistoryStateValue | AgentHistoryListValue,
) => {
  /** The rows there were when the page after them failed. */
  const [failedAfter, setFailedAfter] =
    useState<AgentHistoryStateValue['items']>();
  const load = useStableCallback(async () => {
    const before = list.state.getLatestValue().error;
    await list.loadMore();
    const now = list.state.getLatestValue();
    // An error from before is of something else: of reading the list again.
    if (now.error !== undefined && now.error !== before) {
      setFailedAfter(now.items);
    }
  });
  const hasFailed = hasMore && !isLoadingMore && failedAfter === items;
  // Without a row there is no end of the list to scroll to.
  const isDrained = status === 'ready' && hasMore && items.length === 0;
  useEffect(() => {
    if (isDrained) {
      void load();
    }
  }, [isDrained, load]);
  return {
    hasFailed,
    load,
    /** For the list's end: a page that failed waits for its button. */
    onEndReached: () => {
      if (hasMore && !hasFailed) {
        void load();
      }
    },
  };
};
