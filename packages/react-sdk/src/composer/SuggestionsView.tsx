import {
  suggestionCard,
  type SuggestionsViewProps as CoreSuggestionsViewProps,
  useStableCallback,
} from '@stream-io/stream-agents/react';
import {
  type CSSProperties,
  type KeyboardEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { useOverflowEdges } from '../internal/useOverflowEdges.js';
import { cx, useReducedMotion } from '../internal/utils.js';
import { useAgentStrings } from '../strings.js';

export type SuggestionsViewProps = CoreSuggestionsViewProps & {
  /**
   * Hears the starters open into their list, with a way to put them back on their stack, such as
   * for a close X in a top bar, and close again, with undefined.
   */
  readonly onListOpenChange?:
    ((close: (() => void) | undefined) => void) | undefined;
  readonly className?: string | undefined;
};

/** How long the cards not picked take to fade before the picked one is asked. */
const CHOSEN_FADE_MS = 200;

/** How long a card of the list takes to rise into place, and the wait between two cards. */
const FAN_MS = 380;
const FAN_STAGGER_MS = 40;

/** The room the open list leaves above itself, in pixels, so it never reaches the top bar. */
const LIST_TOP_GAP = 16;

/**
 * The starters of an empty conversation, as a stack of cards, the one in front with up to two
 * peeking out beneath it, that opens into a list of all of them. A press on the stack, or Enter
 * on it, opens the list; picking a card there hands what it asks to `onSuggestionTap`, as the
 * cards not picked fade away. Up and Down move between the cards of the list, Escape or a press beside it puts them
 * back on their stack. A card shows its icon, its title, a line that says more and, in the list,
 * its short title and the words of its button, where it has them. A single starter is a card that asks at once.
 *
 * The open list keeps the stack's height in the layout and rises over what is above it, so
 * nothing around it moves; it scrolls once it is taller than the room above it.
 */
export const SuggestionsView = ({
  className,
  onListOpenChange,
  onSuggestionTap,
  suggestions,
}: SuggestionsViewProps) => {
  const strings = useAgentStrings();
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // A list taller than the room scrolls: the edges with more beyond them fade.
  const edges = useOverflowEdges(list, 'y');
  const reducedMotion = useReducedMotion();
  // The stack's height while the list is open over it; undefined while the cards are stacked.
  const [openHeight, setOpenHeight] = useState<number>();
  const open = openHeight !== undefined;
  // The room above the stack, which the open list may fill before it scrolls.
  const [room, setRoom] = useState<number>();
  // The card picked, while the others fade away.
  const [chosen, setChosen] = useState<number>();
  // The card of the open list the keyboard is on.
  const [active, setActive] = useState(0);
  // Each time the cards go back on their stack they rise into it again.
  const [entrance, setEntrance] = useState(0);
  // The pick under way: its timer, and what it asks.
  const asking = useRef<
    { timer: ReturnType<typeof setTimeout>; prompt: string } | undefined
  >(undefined);
  // Where focus goes once the cards have moved: the open list's first card, or the stack.
  const focusAfter = useRef<'list' | 'stack' | undefined>(undefined);
  const count = suggestions.length;
  const stacked = count > 1 && !open;
  // While the cards of the list rise into place, from below its foot, the list doesn't scroll:
  // they would overflow it for a moment, and show its scrollbar.
  const [settling, setSettling] = useState(false);
  useEffect(() => {
    if (!settling) {
      return undefined;
    }
    const timer = setTimeout(
      () => setSettling(false),
      FAN_MS + (count - 1) * FAN_STAGGER_MS,
    );
    return () => clearTimeout(timer);
  }, [count, settling]);

  const show = useStableCallback((next: boolean, focus?: 'list' | 'stack') => {
    if (next === open || (next && count < 2)) {
      return;
    }
    focusAfter.current = focus;
    if (next) {
      const element = root.current;
      const session = element?.closest('.str-agents__session');
      const content = session?.querySelector('.str-agents__session__content');
      const bottom = element?.getBoundingClientRect().bottom ?? 0;
      const top = (content ?? session)?.getBoundingClientRect().top;
      setRoom(
        top !== undefined && bottom > top
          ? Math.max(0, bottom - top - LIST_TOP_GAP)
          : undefined,
      );
      setActive(0);
      setSettling(!reducedMotion);
      setOpenHeight(element?.offsetHeight ?? 0);
    } else {
      setOpenHeight(undefined);
      setSettling(false);
      setEntrance((n) => n + 1);
    }
  });
  // Whoever offers a way to close the open list hears it open and close, and the list go.
  const listOpenChange = useStableCallback((close: (() => void) | undefined) =>
    onListOpenChange?.(close),
  );
  useEffect(() => {
    if (!open) {
      return undefined;
    }
    listOpenChange(() => show(false, 'stack'));
    return () => listOpenChange(undefined);
  }, [listOpenChange, open, show]);
  // Gone before the fade ends, as when the starters step aside: the pick is still asked.
  const tap = useStableCallback(onSuggestionTap);
  useEffect(
    () => () => {
      const pending = asking.current;
      if (pending) {
        clearTimeout(pending.timer);
        asking.current = undefined;
        tap(pending.prompt);
      }
    },
    [tap],
  );

  useLayoutEffect(() => {
    const focus = focusAfter.current;
    focusAfter.current = undefined;
    if (focus === 'list') {
      list.current
        ?.querySelector<HTMLButtonElement>('.str-agents__suggestions__item')
        ?.focus();
    } else if (focus === 'stack') {
      root.current
        ?.querySelector<HTMLButtonElement>('.str-agents__suggestions__item')
        ?.focus();
    }
  }, [open]);

  // A press beside the open list puts the cards back.
  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: globalThis.PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) {
        show(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open, show]);

  if (!count) {
    return null;
  }

  const pick = (index: number) => {
    if (chosen !== undefined) {
      return;
    }
    const { prompt } = suggestionCard(suggestions[index]!);
    if (reducedMotion || count < 2) {
      show(false);
      onSuggestionTap(prompt);
      return;
    }
    setChosen(index);
    asking.current = {
      prompt,
      timer: setTimeout(() => {
        asking.current = undefined;
        setChosen(undefined);
        show(false);
        onSuggestionTap(prompt);
      }, CHOSEN_FADE_MS),
    };
  };

  const moveFocus = (to: number) => {
    const next = (to + count) % count;
    setActive(next);
    const cards = list.current?.querySelectorAll<HTMLButtonElement>(
      '.str-agents__suggestions__item',
    );
    cards?.[next]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && open) {
      event.stopPropagation();
      show(false, 'stack');
      return;
    }
    if (!open) {
      return;
    }
    const keys: Record<string, number> = {
      ArrowDown: active + 1,
      ArrowUp: active - 1,
      Home: 0,
      End: count - 1,
    };
    const to = keys[event.key];
    if (to !== undefined) {
      event.preventDefault();
      moveFocus(to);
    }
  };

  return (
    <div
      aria-label={strings.suggestions}
      className={cx('str-agents__suggestions', className)}
      data-count={Math.min(count, 3)}
      data-open={open ? '' : undefined}
      onKeyDown={onKeyDown}
      ref={root}
      role="group"
      style={
        open
          ? ({
              height: openHeight,
              '--str-agents__suggestions-room':
                room !== undefined ? `${room}px` : undefined,
            } as CSSProperties)
          : undefined
      }
    >
      <div
        className="str-agents__suggestions__deck"
        data-chosen={chosen !== undefined ? '' : undefined}
        data-more-after={open && !settling && edges.end ? '' : undefined}
        data-more-before={open && !settling && edges.start ? '' : undefined}
        data-settling={open && settling ? '' : undefined}
        key={open ? 'list' : `stack-${entrance}`}
        onScroll={edges.onScroll}
        ref={list}
      >
        {suggestions.map((item, index) => {
          const card = suggestionCard(item);
          // Its place in the stack: a lone card is a stack of one, which rises and presses alike.
          const depth = open ? undefined : Math.min(index, 3);
          return (
            <button
              // Under the front card, out of reach until the stack opens.
              aria-hidden={depth ? true : undefined}
              // The front card of a stack says it opens them all.
              aria-label={
                stacked && depth === 0
                  ? strings.showAllSuggestions(card.title)
                  : undefined
              }
              className="str-agents__suggestions__item"
              data-chosen={chosen === index ? '' : undefined}
              data-depth={depth}
              key={`${index}:${card.title}`}
              onClick={() => {
                if (stacked) {
                  show(true, 'list');
                  return;
                }
                pick(index);
              }}
              onFocus={() => {
                if (open) {
                  setActive(index);
                }
              }}
              style={{ '--str-agents__index': index } as CSSProperties}
              tabIndex={depth ? -1 : open && index !== active ? -1 : undefined}
              type="button"
            >
              <span className="str-agents__suggestions__head">
                {card.icon && (
                  <span className="str-agents__suggestions__icon">
                    {card.icon}
                  </span>
                )}
                <span className="str-agents__suggestions__text">
                  <span className="str-agents__suggestions__title">
                    {open ? (card.shortTitle ?? card.title) : card.title}
                  </span>
                  {card.description && (
                    <span className="str-agents__suggestions__description">
                      {card.description}
                    </span>
                  )}
                </span>
              </span>
              {open && card.actionTitle && (
                <span className="str-agents__suggestions__action">
                  {card.actionTitle}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
