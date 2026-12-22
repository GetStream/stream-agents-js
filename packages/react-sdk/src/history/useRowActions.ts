import type {
  AgentHistoryItem,
  AgentHistoryState,
} from '@stream-io/stream-agents';
import {
  useIsomorphicLayoutEffect,
  useStableCallback,
} from '@stream-io/stream-agents/react';
import { type RefObject, useEffect, useRef, useState } from 'react';

import { revealFocus, rowIn, rowsIn } from './rows.js';

/** How long it says that a change was refused. */
const NOTICE_MS = 5000;

/** What is being done with one conversation. */
type RowAction = {
  readonly kind: 'menu' | 'rename' | 'delete';
  /** The conversation as it was when this began. */
  readonly item: AgentHistoryItem;
  /** The history it is of: with another one, as for another agent, it is over. */
  readonly state: AgentHistoryState;
};

export type RowActionsOptions = {
  /** Whether the history is on screen, and not in a sidebar that is closed. */
  readonly isShown: boolean;
  readonly items: readonly AgentHistoryItem[];
  readonly list: RefObject<HTMLElement | null>;
  readonly newChatButton: RefObject<HTMLElement | null>;
  readonly onNewChat: () => void;
  readonly selectedId: string | undefined;
  readonly state: AgentHistoryState;
};

/**
 * The menu, the rename and the delete of a row, one at a time, and the changes they make. Kept
 * here and not in the row, which a refresh may draw anew.
 */
export const useRowActions = ({
  isShown,
  items,
  list,
  newChatButton,
  onNewChat,
  selectedId,
  state,
}: RowActionsOptions) => {
  const [begun, setBegun] = useState<RowAction>();
  // Over as the sidebar closes: the menu and the dialog are over the page, not in it. In the
  // same render, for a dialog keeps focus from going anywhere else.
  const action = isShown && begun?.state === state ? begun : undefined;
  useIsomorphicLayoutEffect(() => {
    if (!isShown) {
      setBegun(undefined);
    }
  }, [isShown]);
  const begin = (kind: RowAction['kind'], item: AgentHistoryItem) =>
    setBegun({ item, kind, state });

  // The row stays in its group meanwhile: drawn anew in another, its field would lose what is
  // typed.
  const held = action?.kind === 'delete' ? undefined : action?.item;
  const rows = held
    ? items.map((item) =>
        item.id === held.id
          ? {
              ...item,
              isPinned: held.isPinned,
              lastActiveAt: held.lastActiveAt,
            }
          : item,
      )
    : items;
  const isGone = held !== undefined && !items.some(({ id }) => id === held.id);
  useIsomorphicLayoutEffect(() => {
    if (isGone) {
      setBegun(undefined);
      // The rows are the next Tab from here.
      list.current?.focus({ preventScroll: true });
    }
  }, [isGone, list]);

  const focusRow = (id: string | undefined) => {
    const button = rowIn(list.current, id) ?? newChatButton.current;
    button?.focus({ preventScroll: true });
    return button;
  };
  /** The row that takes focus once this has rendered: until then a field or dialog is there. */
  const focusNext = useRef<{ readonly id: string | undefined }>(undefined);
  useIsomorphicLayoutEffect(() => {
    const next = focusNext.current;
    focusNext.current = undefined;
    const button = next && focusRow(next.id);
    if (button) {
      // It may be far from where it was, such as at the top once pinned.
      revealFocus(button);
    }
  });
  /** Ends it, with focus on the row of `id`, or on New chat without one. */
  const endAt = (id: string | undefined) => {
    focusNext.current = { id };
    setBegun(undefined);
  };

  const [refused, setRefused] = useState<{
    readonly count: number;
    readonly state: AgentHistoryState;
  }>();
  useEffect(() => {
    if (!refused) {
      return;
    }
    const timer = setTimeout(() => setRefused(undefined), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [refused]);
  // The notice takes room at the end of the list, where the row in focus may be.
  useIsomorphicLayoutEffect(() => {
    const focused = document.activeElement;
    if (refused && focused && list.current?.contains(focused)) {
      revealFocus(focused);
    }
  }, [list, refused]);
  /** Follows a change just asked for: the notice of the one before goes. */
  const follow = async (change: Promise<boolean>) => {
    setRefused(undefined);
    const isMade = await change;
    if (!isMade) {
      setRefused((last) => ({ count: (last?.count ?? 0) + 1, state }));
    }
    return isMade;
  };

  const isMounted = useRef(false);
  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);
  // Reads what is open once the server has answered, not when the delete was asked for.
  const leaveDeleted = useStableCallback(
    (id: string, from: AgentHistoryState) => {
      if (isMounted.current && from === state && id === selectedId) {
        onNewChat();
      }
    },
  );

  return {
    action,
    /** A number for each refused change to tell of, so that each is announced. */
    refused: refused?.state === state ? refused.count : undefined,
    rows,
    toggleMenu: (item: AgentHistoryItem) => {
      // A long press takes no focus from a field, which saves as it loses it.
      if (
        action?.kind === 'rename' &&
        document.activeElement instanceof HTMLElement
      ) {
        document.activeElement.blur();
      }
      if (action?.kind === 'menu' && action.item.id === item.id) {
        endAt(item.id);
      } else {
        begin('menu', item);
      }
    },
    closeMenu: (withKey: boolean) => {
      setBegun(undefined);
      // At once, for the Tab that closes it goes on from here.
      const button = focusRow(action?.item.id);
      // A scroll or a press that closes it must not scroll the list back.
      if (button && withKey) {
        revealFocus(button);
      }
    },
    pin: ({ id, isPinned }: AgentHistoryItem) => {
      endAt(id);
      void follow(state.setPinned(id, !isPinned));
    },
    startRename: (item: AgentHistoryItem) => begin('rename', item),
    endRename: (title: string | undefined, withKey: boolean) => {
      const id = action?.item.id;
      if (id === undefined) {
        return;
      }
      if (withKey) {
        endAt(id);
      } else {
        setBegun(undefined);
      }
      if (title !== undefined) {
        void follow(state.rename(id, title));
      }
    },
    askToDelete: (item: AgentHistoryItem) => begin('delete', item),
    cancelDelete: () => endAt(action?.item.id),
    confirmDelete: async ({ id }: AgentHistoryItem) => {
      const ids = rowsIn(list.current).map(({ dataset }) => dataset.id);
      const at = Math.max(0, ids.indexOf(id));
      const others = ids.filter((other) => other !== id);
      endAt(others[at] ?? others.at(-1));
      if (await follow(state.delete(id))) {
        leaveDeleted(id, state);
      }
    },
  };
};
