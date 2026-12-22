import type { AgentHistoryItem } from '@stream-io/stream-agents';
import { useIsomorphicLayoutEffect } from '@stream-io/stream-agents/react';
import { type RefObject, useRef, useState } from 'react';

import { moreButtonIn, revealFocus, rowIn } from './rows.js';

/**
 * Which row Tab stops at: the one last in focus, else the open conversation's, else the first.
 * Also keeps focus on a row the list draws anew, as when a refresh moves it to another group.
 */
export const useTabStop = (
  list: RefObject<HTMLElement | null>,
  items: readonly AgentHistoryItem[],
  selectedId: string | undefined,
) => {
  const [lastFocused, setLastFocused] = useState<string>();
  const inFocus = useRef<{
    readonly id: string;
    /** Whether it is the row's more button. */
    readonly isMore: boolean;
  }>(undefined);
  const stop =
    [lastFocused, selectedId].find((id) =>
      items.some((item) => item.id === id),
    ) ?? items[0]?.id;
  useIsomorphicLayoutEffect(() => {
    if (!inFocus.current || document.activeElement !== document.body) {
      return;
    }
    const { id, isMore } = inFocus.current;
    const button = (isMore ? moreButtonIn : rowIn)(list.current, id);
    if (!button) {
      inFocus.current = undefined;
      return;
    }
    button.focus({ preventScroll: true });
    revealFocus(button);
  }, [items, list]);
  return {
    onBlur: () => {
      inFocus.current = undefined;
    },
    onFocus: ({ target }: { readonly target: HTMLElement }) => {
      const { id } = target.dataset;
      if (id !== undefined) {
        inFocus.current = {
          id,
          isMore: target.classList.contains('str-agents__history__more'),
        };
        setLastFocused(id);
      }
    },
    stop,
  };
};
