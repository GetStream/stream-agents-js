import type {
  AgentHistoryList,
  AgentHistoryState,
  AgentHistoryStateValue,
} from '@stream-io/stream-agents';
import { useStableCallback } from '@stream-io/stream-agents/react';
import { type RefObject, useEffect, useRef, useState } from 'react';

/**
 * Loads the next page as the end of the list comes into view. It is observed anew with each
 * change of the list, since an observer says nothing of an end that stayed in view. A page that
 * failed changes no list, so it waits for a scroll, or for `load`, which `hasFailed` is there to
 * offer: a list too short to scroll has no other way to it.
 */
export const useLoadMore = (
  list: AgentHistoryState | AgentHistoryList,
  {
    hasMore,
    isLoadingMore,
    items,
  }: Pick<AgentHistoryStateValue, 'hasMore' | 'isLoadingMore' | 'items'>,
  scroller: RefObject<HTMLElement | null>,
) => {
  const end = useRef<HTMLDivElement>(null);
  /** The list whose next page failed. */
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
  useEffect(() => {
    if (
      !hasMore ||
      !end.current ||
      typeof IntersectionObserver === 'undefined'
    ) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.at(-1)?.isIntersecting) {
          void load();
        }
      },
      { root: scroller.current },
    );
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [hasMore, items, list, load, scroller]);
  return {
    end,
    hasFailed: hasMore && !isLoadingMore && failedAfter === items,
    load,
  };
};
