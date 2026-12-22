import type {
  AgentHistoryState,
  AgentHistoryStateValue,
} from '@stream-io/stream-agents';
import { type RefObject, useEffect, useRef } from 'react';

/**
 * Loads the next page as the end of the list comes into view. It is observed anew with each
 * change of the list, since an observer says nothing of an end that stayed in view. A page that
 * failed changes no list, so it waits for a scroll.
 */
export const useLoadMore = (
  state: AgentHistoryState,
  { hasMore, items }: AgentHistoryStateValue,
  scroller: RefObject<HTMLElement | null>,
) => {
  const end = useRef<HTMLDivElement>(null);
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
          void state.loadMore();
        }
      },
      { root: scroller.current },
    );
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [hasMore, items, scroller, state]);
  return end;
};
