import {
  useIsomorphicLayoutEffect,
  useStableCallback,
} from '@stream-io/stream-agents/react';
import { type KeyboardEvent, useEffect, useRef } from 'react';

import { IconEdit, IconPin, IconTrash } from '../icons.js';
import { moveInMenu } from '../internal/menuKeys.js';
import { cx } from '../internal/utils.js';
import { useAgentTranslation } from '../i18n/index.js';

export type HistoryRowMenuProps = {
  /** The more button of its row, looked up each time: a refresh may draw the row anew. */
  readonly button: () => HTMLElement | undefined;
  readonly isPinned: boolean;
  /** Closes it, with focus on its row: for a key, or for a scroll or a press elsewhere. */
  readonly onClose: (withKey: boolean) => void;
  readonly onDelete: () => void;
  readonly onPin: () => void;
  readonly onRename: () => void;
};

/** How far it is from its button. */
const GAP = 4;
/** How near it comes to the window's edges. */
const EDGE = 8;

const within = (at: number, size: number, room: number) =>
  Math.max(EDGE, Math.min(at, room - size - EDGE));

/**
 * What can be done with a conversation. It is over the page, where the list that scrolls can't
 * cut it off: under its button, or above it near the window's end.
 */
export const HistoryRowMenu = ({
  button,
  isPinned,
  onClose,
  onDelete,
  onPin,
  onRename,
}: HistoryRowMenuProps) => {
  const { t } = useAgentTranslation();
  const menu = useRef<HTMLDivElement>(null);
  const close = useStableCallback(onClose);
  const buttonNow = useStableCallback(button);

  useIsomorphicLayoutEffect(() => {
    const element = menu.current;
    // In the top layer, so nothing around the view clips or moves it. Where a browser has none,
    // it is fixed to the window all the same.
    element?.showPopover?.();
    element
      ?.querySelector<HTMLElement>('[role="menuitem"]')
      ?.focus({ preventScroll: true });
    return () => element?.hidePopover?.();
  }, []);

  /** Where the button was when the menu was last put beside it. */
  const placedAt = useRef<DOMRect>(undefined);
  const place = useStableCallback(() => {
    const at = buttonNow()?.getBoundingClientRect();
    const element = menu.current;
    if (!at || !element) {
      return;
    }
    placedAt.current = at;
    const { offsetHeight: height, offsetWidth: width } = element;
    const isRtl = getComputedStyle(element).direction === 'rtl';
    const below = at.bottom + GAP;
    const fits = below + height <= window.innerHeight - EDGE;
    const top = fits ? below : at.top - GAP - height;
    const left = isRtl ? at.left : at.right - width;
    element.style.top = `${within(top, height, window.innerHeight)}px`;
    element.style.left = `${within(left, width, window.innerWidth)}px`;
  });
  // After each render, since a refresh may have moved the row.
  useIsomorphicLayoutEffect(place);

  useEffect(() => {
    const onPointer = ({ target }: PointerEvent) => {
      // Its button closes it itself.
      if (
        target instanceof Node &&
        !menu.current?.contains(target) &&
        !buttonNow()?.contains(target)
      ) {
        close(false);
      }
    };
    const onScroll = ({ target }: Event) => {
      const row = buttonNow();
      const was = placedAt.current;
      if (!row || !was || !(target instanceof Node && target.contains(row))) {
        return;
      }
      // A list that a refresh made shorter scrolls too, with the menu beside its row already.
      const now = row.getBoundingClientRect();
      if (Math.hypot(now.left - was.left, now.top - was.top) > 1) {
        close(false);
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', place);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', place);
    };
  }, [buttonNow, close, place]);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    moveInMenu(event);
    if (event.key === 'Escape') {
      // Its own: around it, Escape cancels a search or closes the sidebar.
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
    } else if (event.key === 'Tab') {
      // Goes on from the row, which has focus by the time the browser moves it.
      onClose(true);
    }
  };
  const items = [
    {
      icon: <IconPin />,
      label: isPinned
        ? t('history.row.unpin.label', 'Unpin')
        : t('history.row.pin.label', 'Pin'),
      onSelect: onPin,
    },
    {
      icon: <IconEdit />,
      label: t('history.row.rename.label', 'Rename'),
      onSelect: onRename,
    },
    {
      icon: <IconTrash />,
      isDestructive: true,
      label: t('history.row.delete.label', 'Delete'),
      onSelect: onDelete,
    },
  ];
  return (
    <div
      aria-label={t('history.row.more.label', 'More options')}
      className="str-agents__history__menu"
      onKeyDown={onKeyDown}
      popover="manual"
      ref={menu}
      role="menu"
      // A press between its items keeps focus, and so the keys, in it.
      tabIndex={-1}
    >
      {items.map(({ icon, isDestructive, label, onSelect }) => (
        <button
          className={cx(
            'str-agents__history__menu-item',
            isDestructive && 'str-agents__history__menu-item--destructive',
          )}
          key={label}
          onClick={onSelect}
          role="menuitem"
          tabIndex={-1}
          type="button"
        >
          {icon}
          {label}
        </button>
      ))}
    </div>
  );
};
