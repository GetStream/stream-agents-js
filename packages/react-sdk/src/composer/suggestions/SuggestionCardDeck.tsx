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

import { useOverflowEdges } from '../../internal/useOverflowEdges.js';
import { cx, useReducedMotion } from '../../internal/utils.js';
import { useComponentOverrides } from '../../session/component-factory/context.js';
import { useAgentTranslation } from '../../i18n/index.js';
import {
  CHOSEN_FADE_MS,
  FAN_MS,
  FAN_STAGGER_MS,
  LIST_TOP_GAP,
} from './motion.js';
import { cardLabel, SuggestionCardContent } from './SuggestionCardContent.js';
import { type FlyOutLanding, useScrollFlyOut } from './useScrollFlyOut.js';

export type SuggestionCardDeckProps = CoreSuggestionsViewProps & {
  /**
   * Whether all the starters show as a list, rather than as a stack. Pass it with
   * `onExpandedChange` to close the list from outside, such as from a close button in the top bar.
   */
  readonly isExpanded?: boolean | undefined;
  /**
   * Called as a press on the stack opens the list, and as a pick, Escape or a press beside it
   * closes it; opening down, also as a scroll flies the cards out, or back onto their stack.
   */
  readonly onExpandedChange?: ((expanded: boolean) => void) | undefined;
  /** Asks a card's prompt when its `actionTitle` button is pressed. Cards show no button without it. */
  readonly onSuggestionSend?: ((prompt: string) => void) | undefined;
  /**
   * Which way the list opens from the stack. `'up'` (the default), for a deck right above the
   * composer: the list rises over what is above it and scrolls in the room there, so nothing moves.
   * `'down'`, for a deck in the flow of the conversation, as under the empty conversation's
   * greeting: the list unfolds in place, below the stack, and scrolls with the conversation.
   * There, scrolling the conversation on flies the cards out too, and scrolling back up at its top
   * flies them back onto the stack, the cards following the scroll.
   */
  readonly opens?: 'up' | 'down' | undefined;
  readonly className?: string | undefined;
};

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
 * Opening up, the list keeps the stack's height in the layout and rises over what is above it, so
 * nothing around it moves; it scrolls once it is taller than the room above it. Opening down, it
 * unfolds in place under the stack, and the conversation around it scrolls; scrolling it on flies
 * the cards out as a press does, following the scroll, and scrolling back up at its top flies them
 * back. Let go, the cards fly on into the list however short the scroll on, and onto the stack once
 * a scroll back has gone a third of the way, or is a single notch of a mouse wheel; short of it,
 * they go back into the list.
 */
export const SuggestionCardDeck = ({
  className,
  isExpanded,
  onExpandedChange,
  onSuggestionSend,
  onSuggestionTap,
  opens = 'up',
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
    height: number | undefined;
    room: number | undefined;
  }>();
  // Opening down needs nothing measured, so it is open at once: a scroll that has flown the cards
  // out hands over to the open list with no frame of the stack between.
  const open = wantsOpen && (opens === 'down' || layout !== undefined);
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
  // Flown out, or back to the list, by a scroll: the cards are in place, and don't rise again.
  const [flown, setFlown] = useState(false);
  // Opened by a scroll, the cards are in place already: no settling.
  const scrolledOpen = useRef(false);
  // Where focus goes once the list opens or closes as asked here; from outside, into the list as it
  // opens and back to the stack as it closes.
  const focusAfter = useRef<{ open: boolean; focus: Focus } | undefined>(
    undefined,
  );

  const request = (next: boolean, focus: Focus) => {
    // Opened or closed some other way, a scroll under way stops.
    flyOut.stop();
    if (next === wantsOpen || (next && count < 2)) {
      return;
    }
    focusAfter.current = { open: next, focus };
    setOwnOpen(next);
    onExpandedChange?.(next);
  };

  const flyOut = useScrollFlyOut({
    enabled: opens === 'down' && count > 1 && chosen === undefined,
    open,
    stacked,
    count,
    reducedMotion,
    root,
    onLand: (landing: FlyOutLanding) => {
      if (landing === 'open') {
        scrolledOpen.current = !reducedMotion;
        setFlown(!reducedMotion);
        request(true, 'none');
      } else if (landing === 'close') {
        // Focus in the list goes back to the stack with it; elsewhere, it stays where it is.
        request(
          false,
          root.current?.contains(document.activeElement) ? 'stack' : 'none',
        );
      } else if (landing === 'list') {
        setFlown(true);
      }
    },
  });
  // Shown as the list: open, or on its way there under a scroll.
  const listed = open || flyOut.scrub === 'opening';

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
      setFlown(false);
      setEntrance((n) => n + 1);
    }
  }
  // As the list opens it measures the stack it rises from.
  useLayoutEffect(() => {
    if (!wantsOpen || layout) {
      return;
    }
    setActive(0);
    setSettling(!reducedMotion && !scrolledOpen.current);
    scrolledOpen.current = false;
    // Unfolding in place, the list needs no room measured.
    if (opens === 'down') {
      setLayout({ height: undefined, room: undefined });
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
  }, [layout, opens, reducedMotion, wantsOpen]);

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

  // A press beside the open list puts the cards back. Beside the list, not the group: opening down,
  // the group runs the width of the conversation, wider than its cards.
  const close = useStableCallback(() => request(false, 'none'));
  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: globalThis.PointerEvent) => {
      if (!list.current?.contains(event.target as Node)) {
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
      data-flown={flown && !flyOut.scrub ? '' : undefined}
      data-open={listed ? '' : undefined}
      data-opens={opens}
      data-scrubbing={flyOut.scrub ? '' : undefined}
      onKeyDown={onKeyDown}
      ref={root}
      role="group"
      style={
        open && opens === 'up' && layout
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
        key={listed ? 'list' : `stack-${entrance}`}
        onScroll={edges.onScroll}
        ref={list}
      >
        {suggestions.map((item, index) => {
          const card = suggestionCard(item);
          // Its place in the stack: a lone card is a stack of one, which rises and presses alike.
          const depth = listed ? undefined : Math.min(index, 3);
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
                  listed && card.shortTitle
                    ? { ...card, title: card.shortTitle }
                    : card
                }
                index={index}
                onPick={picked ? undefined : () => pick(index)}
                onSend={
                  listed && onSuggestionSend && !picked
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
