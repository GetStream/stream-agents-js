import {
  suggestionCard,
  type SuggestionsViewProps as CoreSuggestionsViewProps,
  useStableCallback,
} from '@stream-io/stream-agents/react';
import {
  type FocusEvent,
  type PointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { cx, useReducedMotion } from '../internal/utils.js';
import { useAgentStrings } from '../strings.js';

export type SuggestionsViewProps = CoreSuggestionsViewProps & {
  readonly className?: string | undefined;
};

/** How long the grid stays open after the pointer leaves it, so a brush past its edge keeps it. */
const CLOSE_AFTER_MS = 150;
/** How the cards glide between the stack and the grid. */
const MORPH = { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' };
/** Between one card setting off for the grid and the next. */
const STAGGER_MS = 30;

type Place = { readonly rect: DOMRect; readonly opacity: string };

/**
 * The starters of an empty conversation, as a stack of cards that opens into a grid of all of
 * them: under the pointer, as the keyboard reaches one, or on a first tap on a touch screen, where
 * the next tap picks one. Picking a card asks what it says. Escape, or a tap beside the grid, puts
 * the cards back on their stack. A card shows its icon, its title and a line that says more, where
 * it has them.
 *
 * The open grid keeps the stack's height in the layout and rises over what is above it, so
 * nothing around it moves; each card glides from its place in one to its place in the other.
 */
export const SuggestionsView = ({
  className,
  onSuggestionTap,
  suggestions,
}: SuggestionsViewProps) => {
  const strings = useAgentStrings();
  const root = useRef<HTMLDivElement>(null);
  // The stack's height while the grid is open over it; undefined while the cards are stacked.
  const [openHeight, setOpenHeight] = useState<number>();
  const open = openHeight !== undefined;
  const deck = useRef<HTMLDivElement>(null);
  // Where each card was as it set off, for it to glide from.
  const before = useRef<Map<Element, Place> | undefined>(undefined);
  const reducedMotion = useReducedMotion();
  const closing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // The pointer of the press under way, such as `touch`; undefined for the keyboard. A tap on
  // the closed stack opens it rather than asking its front card, and focus a press gives isn't
  // the keyboard's, which opens the stack.
  const pressedBy = useRef<string | undefined>(undefined);
  const count = suggestions.length;
  const stacked = count > 1 && !open;

  const show = useStableCallback((next: boolean) => {
    clearTimeout(closing.current);
    if (next === open || (next && count < 2)) {
      return;
    }
    before.current = new Map(
      [...(deck.current?.children ?? [])].map((card) => [
        card,
        {
          rect: card.getBoundingClientRect(),
          opacity: getComputedStyle(card).opacity,
        },
      ]),
    );
    setOpenHeight(next ? (root.current?.offsetHeight ?? 0) : undefined);
  });
  useEffect(() => () => clearTimeout(closing.current), []);

  // Each card glides from where it was to where it is now: the inverse of the move, played out.
  useLayoutEffect(() => {
    const from = before.current;
    before.current = undefined;
    if (!from || reducedMotion) {
      return;
    }
    [...(deck.current?.children ?? [])].forEach((card, index) => {
      const start = from.get(card);
      if (!start || typeof card.animate !== 'function') {
        return;
      }
      card.getAnimations().forEach((animation) => animation.cancel());
      const end = card.getBoundingClientRect();
      if (!end.width || !end.height) {
        return;
      }
      const x = start.rect.left - end.left;
      const y = start.rect.top - end.top;
      const scaleX = start.rect.width / end.width;
      const scaleY = start.rect.height / end.height;
      card.animate(
        [
          {
            opacity: start.opacity,
            transform: `translate(${x}px, ${y}px) scale(${scaleX}, ${scaleY})`,
            transformOrigin: 'top left',
          },
          {
            opacity: getComputedStyle(card).opacity,
            transform: 'none',
            transformOrigin: 'top left',
          },
        ],
        { ...MORPH, delay: open ? index * STAGGER_MS : 0, fill: 'backwards' },
      );
    });
  }, [open, reducedMotion]);

  // A tap beside the open grid puts the cards back, as the pointer leaving it does.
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

  const onPointerEnter = (event: PointerEvent) => {
    if (event.pointerType === 'mouse') {
      show(true);
    }
  };
  const onPointerLeave = (event: PointerEvent) => {
    if (event.pointerType === 'mouse') {
      clearTimeout(closing.current);
      closing.current = setTimeout(() => show(false), CLOSE_AFTER_MS);
    }
  };
  // Leaving the group puts the cards back, and ends any press that never clicked.
  const onBlur = (event: FocusEvent) => {
    if (!root.current?.contains(event.relatedTarget as Node | null)) {
      pressedBy.current = undefined;
      show(false);
    }
  };

  return (
    <div
      aria-label={strings.suggestions}
      className={cx('str-agents__suggestions', className)}
      data-count={Math.min(count, 3)}
      data-open={open ? '' : undefined}
      onBlur={onBlur}
      // After the card's own click: the next click with no press before it is the keyboard's.
      onClick={() => {
        pressedBy.current = undefined;
      }}
      // Reached without a press, as with Tab, it opens; a press decides on its click.
      onFocus={() => {
        if (!pressedBy.current) {
          show(true);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.stopPropagation();
          show(false);
        }
      }}
      // A press that ends in no click, such as a touch that turns into a scroll, is over too.
      onPointerCancel={() => {
        pressedBy.current = undefined;
      }}
      onPointerDown={(event) => {
        pressedBy.current = event.pointerType || 'mouse';
      }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      ref={root}
      role="group"
      style={open ? { height: openHeight } : undefined}
    >
      <div className="str-agents__suggestions__deck" ref={deck}>
        {suggestions.map((item, index) => {
          const card = suggestionCard(item);
          const depth = stacked ? Math.min(index, 3) : undefined;
          return (
            <button
              // Under the front card, out of reach until the stack opens.
              aria-hidden={depth ? true : undefined}
              className="str-agents__suggestions__item"
              data-depth={depth}
              key={`${index}:${card.title}`}
              onClick={() => {
                if (stacked && pressedBy.current !== 'mouse') {
                  show(true);
                  return;
                }
                show(false);
                onSuggestionTap(card.prompt);
              }}
              tabIndex={depth ? -1 : undefined}
              type="button"
            >
              {card.icon && (
                <span className="str-agents__suggestions__icon">
                  {card.icon}
                </span>
              )}
              <span className="str-agents__suggestions__text">
                <span className="str-agents__suggestions__title">
                  {card.title}
                </span>
                {card.description && (
                  <span className="str-agents__suggestions__description">
                    {card.description}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
