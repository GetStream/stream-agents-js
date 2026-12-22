import type { AgentHistoryItem } from '@stream-io/stream-agents';
import { useIsomorphicLayoutEffect } from '@stream-io/stream-agents/react';
import { type RefObject, useRef, useState } from 'react';

/** The buttons that open the conversations of `list`, in order. */
export const rowsIn = (list: HTMLElement | null) => [
  ...(list?.querySelectorAll<HTMLButtonElement>('.str-agents__history__open') ??
    []),
];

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
  const inFocus = useRef<string>(undefined);
  const stop =
    [lastFocused, selectedId].find((id) =>
      items.some((item) => item.id === id),
    ) ?? items[0]?.id;
  useIsomorphicLayoutEffect(() => {
    if (
      inFocus.current === undefined ||
      document.activeElement !== document.body
    ) {
      return;
    }
    const row = rowsIn(list.current).find(
      ({ dataset }) => dataset.id === inFocus.current,
    );
    inFocus.current = row?.dataset.id;
    row?.focus({ preventScroll: true });
  }, [items, list]);
  return {
    onBlur: () => {
      inFocus.current = undefined;
    },
    onFocus: ({ target }: { readonly target: HTMLElement }) => {
      const { id } = target.dataset;
      if (id !== undefined) {
        inFocus.current = id;
        setLastFocused(id);
      }
    },
    stop,
  };
};
