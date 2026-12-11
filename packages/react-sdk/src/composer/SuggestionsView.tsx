import {
  suggestionCard,
  type SuggestionsViewProps as CoreSuggestionsViewProps,
} from '@stream-io/stream-agents/react';
import {
  type FocusEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from 'react';

import { cx } from '../internal/utils.js';
import { useAgentStrings } from '../strings.js';

export type SuggestionsViewProps = CoreSuggestionsViewProps & {
  readonly className?: string | undefined;
};

/** How long the grid stays open after the pointer leaves it, so a brush past its edge keeps it. */
const CLOSE_AFTER_MS = 150;

/**
 * The starters of an empty conversation, as a stack of cards that opens into a grid of all of
 * them: under the pointer, as the keyboard reaches one, or on a first tap on a touch screen, where
 * the next tap picks one. Picking a card asks what it says. Escape, or a tap beside the grid, puts
 * the cards back on their stack. A card shows its icon, its title and a line that says more, where
 * it has them.
 */
export const SuggestionsView = ({
  className,
  onSuggestionTap,
  suggestions,
}: SuggestionsViewProps) => {
  const strings = useAgentStrings();
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const closing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // What pressed a card: a tap on the closed stack opens it, rather than asking its front card.
  const pressedBy = useRef('keyboard');
  // Whether a press is under way, whose focus is not the keyboard's.
  const pressing = useRef(false);
  const count = suggestions.length;
  const stacked = count > 1 && !open;

  const show = (next: boolean) => {
    clearTimeout(closing.current);
    setOpen(next);
  };
  useEffect(() => () => clearTimeout(closing.current), []);

  // A tap beside the open grid puts the cards back, as the pointer leaving it does.
  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: globalThis.PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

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
      closing.current = setTimeout(() => setOpen(false), CLOSE_AFTER_MS);
    }
  };
  const onBlur = (event: FocusEvent) => {
    if (!root.current?.contains(event.relatedTarget as Node | null)) {
      show(false);
    }
  };

  return (
    <div
      aria-label={strings.suggestions}
      className={cx('str-agents__suggestions', className)}
      data-count={Math.min(count, 3)}
      data-open={stacked ? undefined : ''}
      onBlur={onBlur}
      // After the card's own click: the next click with no press before it is the keyboard's.
      onClick={() => {
        pressedBy.current = 'keyboard';
        pressing.current = false;
      }}
      // Reached without a press, as with Tab, it opens; a press decides on its click.
      onFocus={() => {
        if (!pressing.current) {
          show(true);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.stopPropagation();
          show(false);
        }
      }}
      onPointerDown={(event) => {
        pressedBy.current = event.pointerType || 'mouse';
        pressing.current = true;
      }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      ref={root}
      role="group"
    >
      <div className="str-agents__suggestions__deck">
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
