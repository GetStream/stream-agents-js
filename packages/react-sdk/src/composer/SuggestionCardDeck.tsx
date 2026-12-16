import {
  type Suggestion,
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
import { useComponentOverrides } from '../session/component-factory/context.js';
import { useAgentTranslation } from '../i18n/index.js';

export type SuggestionCardDeckProps = CoreSuggestionsViewProps & {
  /**
   * Whether all the starters show as a list, rather than as a stack. Pass it with
   * `onExpandedChange` to close the list from outside, such as from a close button in the top bar.
   */
  readonly isExpanded?: boolean | undefined;
  /** Called as a press on the stack opens the list, and as a pick, Escape or a press beside it closes it. */
  readonly onExpandedChange?: ((expanded: boolean) => void) | undefined;
  /** Asks a card's prompt when its `actionTitle` button is pressed. Cards show no button without it. */
  readonly onSuggestionSend?: ((prompt: string) => void) | undefined;
  readonly className?: string | undefined;
};

/** What the `SuggestionContent` slot renders: the inside of one starter card. */
export type SuggestionContentProps = {
  /** The starter the card shows. */
  readonly card: Suggestion;
  /** Its place among the starters, from the front of the stack. */
  readonly index: number;
  /** Asks the card's prompt at once, for its `actionTitle` button. Only in the open list. */
  readonly onSend?: (() => void) | undefined;
  /** Picks the card, as a press anywhere on it but its button does. Not given once a card is picked. */
  readonly onPick?: (() => void) | undefined;
};

/** How a card is read out: its title, and the line that says more. */
const cardLabel = (card: Suggestion) =>
  card.description ? `${card.title}, ${card.description}` : card.title;

/**
 * What a starter card shows by default: its icon, its title and the line that says more, and in
 * the open list its short title and, given `onSend`, the button that asks it at once.
 */
export const SuggestionCardContent = ({
  card,
  onSend,
}: SuggestionContentProps) => {
  const listed = onSend !== undefined;
  return (
    <>
      {/* The card's own button reads it out: this is only what it looks like. */}
      <span aria-hidden className="str-agents__suggestions__head">
        {card.icon && (
          <span className="str-agents__suggestions__icon">{card.icon}</span>
        )}
        <span className="str-agents__suggestions__text">
          <span className="str-agents__suggestions__title">{card.title}</span>
          {card.description && (
            <span className="str-agents__suggestions__description">
              {card.description}
            </span>
          )}
        </span>
      </span>
      {listed && card.actionTitle && (
        <button
          className="str-agents__suggestions__action"
          onClick={onSend}
          type="button"
        >
          {card.actionTitle}
        </button>
      )}
    </>
  );
};

/** How long the cards not picked take to fade before the picked one is asked. */
const CHOSEN_FADE_MS = 200;

/** How long a card of the list takes to rise into place, and the wait between two cards. */
const FAN_MS = 380;
const FAN_STAGGER_MS = 40;

/** The room the open list leaves above itself, in pixels, so it never reaches the top bar. */
const LIST_TOP_GAP = 16;

type Focus = 'list' | 'stack' | 'none';

/**
 * The starters of an empty conversation, as a stack of cards, the one in front with up to two
 * peeking out beneath it, that opens into a list of all of them: the counterpart of React Native's
 * `SuggestionCardDeck`. A press on the stack, or Enter on it, opens the list; picking a card there
 * hands what it asks to `onSuggestionTap`, as the cards not picked fade away, and its button, for
 * its `actionTitle`, hands it to `onSuggestionSend`. Up and Down move between the cards of the
 * list; Escape or a press beside it puts them back on their stack. The inside of each card is the
 * `SuggestionContent` slot. A single starter is a card that is picked at once.
 *
 * The open list keeps the stack's height in the layout and rises over what is above it, so
 * nothing around it moves; it scrolls once it is taller than the room above it.
 */
export const SuggestionCardDeck = ({
  className,
  isExpanded,
  onExpandedChange,
  onSuggestionSend,
  onSuggestionTap,
  suggestions,
}: SuggestionCardDeckProps) => {
  const { t } = useAgentTranslation();
  const { SuggestionContent = SuggestionCardContent } = useComponentOverrides();
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // A list taller than the room scrolls: the edges with more beyond them fade.
  const edges = useOverflowEdges(list, 'y');
  const reducedMotion = useReducedMotion();
  const count = suggestions.length;
  // Open as `isExpanded` says, else as the person left it; never with fewer than two cards.
  const [ownOpen, setOwnOpen] = useState(false);
  const wantsOpen = (isExpanded ?? ownOpen) && count > 1;
  // The stack's height while the list is open over it, and the room above it, measured as it opens.
  const [layout, setLayout] = useState<{
    height: number;
    room: number | undefined;
  }>();
  const open = wantsOpen && layout !== undefined;
  const stacked = count > 1 && !open;
  // The card picked, while the others fade away.
  const [chosen, setChosen] = useState<number>();
  // The card of the open list the keyboard is on.
  const [active, setActive] = useState(0);
  // Each time the cards go back on their stack they rise into it again.
  const [entrance, setEntrance] = useState(0);
  // While the cards of the list rise into place, from below its foot, the list doesn't scroll:
  // they would overflow it for a moment, and show its scrollbar.
  const [settling, setSettling] = useState(false);
  // The pick under way: its timer, and what it asks.
  const asking = useRef<
    { timer: ReturnType<typeof setTimeout>; prompt: string } | undefined
  >(undefined);
  // Where focus goes once the list opens or closes as asked here; from outside, into the list as it
  // opens and back to the stack as it closes.
  const focusAfter = useRef<{ open: boolean; focus: Focus } | undefined>(
    undefined,
  );

  const request = (next: boolean, focus: Focus) => {
    if (next === wantsOpen || (next && count < 2)) {
      return;
    }
    focusAfter.current = { open: next, focus };
    setOwnOpen(next);
    onExpandedChange?.(next);
  };

  // Told to open with fewer than two cards, which never opens: says it is closed.
  const expandedChange = useStableCallback((expanded: boolean) =>
    onExpandedChange?.(expanded),
  );
  useEffect(() => {
    if (isExpanded && count < 2) {
      expandedChange(false);
    }
  }, [count, expandedChange, isExpanded]);

  // As the list closes the cards stack again, rising into place anew; worked out as it renders, so
  // the stack is in place before focus moves to it.
  const [wasOpen, setWasOpen] = useState(wantsOpen);
  if (wasOpen !== wantsOpen) {
    setWasOpen(wantsOpen);
    if (!wantsOpen) {
      setLayout(undefined);
      setSettling(false);
      setEntrance((n) => n + 1);
    }
  }
  // As the list opens it measures the stack it rises from.
  useLayoutEffect(() => {
    if (!wantsOpen || layout) {
      return;
    }
    const element = root.current;
    const session = element?.closest('.str-agents__session');
    const content = session?.querySelector('.str-agents__session__content');
    const bottom = element?.getBoundingClientRect().bottom ?? 0;
    const top = (content ?? session)?.getBoundingClientRect().top;
    setLayout({
      height: element?.offsetHeight ?? 0,
      room:
        top !== undefined && bottom > top
          ? Math.max(0, bottom - top - LIST_TOP_GAP)
          : undefined,
    });
    setActive(0);
    setSettling(!reducedMotion);
  }, [layout, reducedMotion, wantsOpen]);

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

  const shownOpen = useRef(open);
  useLayoutEffect(() => {
    if (shownOpen.current === open) {
      return;
    }
    shownOpen.current = open;
    const asked = focusAfter.current;
    focusAfter.current = undefined;
    const focus =
      asked && asked.open === open ? asked.focus : open ? 'list' : 'stack';
    if (focus === 'none') {
      return;
    }
    (focus === 'list' ? list : root).current
      ?.querySelector<HTMLButtonElement>('.str-agents__suggestions__item')
      ?.focus();
  }, [open]);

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

  // A press beside the open list puts the cards back.
  const close = useStableCallback(() => request(false, 'none'));
  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: globalThis.PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) {
        close();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [close, open]);

  if (!count) {
    return null;
  }

  const pick = (index: number) => {
    if (chosen !== undefined) {
      return;
    }
    const { prompt } = suggestionCard(suggestions[index]!);
    if (reducedMotion || count < 2) {
      request(false, 'none');
      onSuggestionTap(prompt);
      return;
    }
    setChosen(index);
    asking.current = {
      prompt,
      timer: setTimeout(() => {
        asking.current = undefined;
        setChosen(undefined);
        request(false, 'none');
        onSuggestionTap(prompt);
      }, CHOSEN_FADE_MS),
    };
  };

  const send = (index: number) => {
    if (chosen !== undefined || !onSuggestionSend) {
      return;
    }
    request(false, 'none');
    onSuggestionSend(suggestionCard(suggestions[index]!).prompt);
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
      request(false, 'stack');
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
      aria-label={t('composer.suggestions.label', 'Suggestions')}
      className={cx('str-agents__suggestions', className)}
      data-count={Math.min(count, 3)}
      data-open={open ? '' : undefined}
      onKeyDown={onKeyDown}
      ref={root}
      role="group"
      style={
        open
          ? ({
              height: layout.height,
              '--str-agents__suggestions-room':
                layout.room !== undefined ? `${layout.room}px` : undefined,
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
          const picked = chosen !== undefined;
          return (
            <div
              // Under the front card, out of reach until the stack opens.
              aria-hidden={depth ? true : undefined}
              className="str-agents__suggestions__card"
              data-chosen={chosen === index ? '' : undefined}
              data-depth={depth}
              key={card.id ?? `${index}:${card.title}`}
              style={{ '--str-agents__index': index } as CSSProperties}
            >
              {/* The card's own button, across all of it, under its `actionTitle` button. */}
              <button
                aria-description={
                  stacked && depth === 0
                    ? t(
                        'composer.suggestions.showAll.description',
                        'Shows all the suggestions',
                      )
                    : undefined
                }
                aria-label={cardLabel(card)}
                className="str-agents__suggestions__item"
                onClick={() => {
                  if (stacked) {
                    request(true, 'list');
                    return;
                  }
                  pick(index);
                }}
                onFocus={() => {
                  if (open) {
                    setActive(index);
                  }
                }}
                tabIndex={
                  depth ? -1 : open && index !== active ? -1 : undefined
                }
                type="button"
              />
              <SuggestionContent
                card={
                  open && card.shortTitle
                    ? { ...card, title: card.shortTitle }
                    : card
                }
                index={index}
                onPick={picked ? undefined : () => pick(index)}
                onSend={
                  open && onSuggestionSend && !picked
                    ? () => send(index)
                    : undefined
                }
              />
            </div>
          );
        })}
      </div>
    </div>
  );
};
