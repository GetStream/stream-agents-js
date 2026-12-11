import {
  suggestionCard,
  type SuggestionsViewProps as CoreSuggestionsViewProps,
} from '@stream-io/stream-agents/react';
import { type KeyboardEvent, useState } from 'react';

import { IconChevronLeft, IconChevronRight } from '../icons.js';
import { cx } from '../internal/utils.js';
import { useAgentStrings } from '../strings.js';

export type SuggestionsViewProps = CoreSuggestionsViewProps & {
  readonly className?: string | undefined;
};

/**
 * The starters of an empty conversation, as a stack of cards: the one in front asks what it says,
 * and the ones behind peek out under it. The arrows, or the arrow keys on the card, bring the next
 * one to the front. A card shows its icon, its title and a line that says more, where it has them.
 */
export const SuggestionsView = ({
  className,
  onSuggestionTap,
  suggestions,
}: SuggestionsViewProps) => {
  const strings = useAgentStrings();
  const [front, setFront] = useState(0);
  const count = suggestions.length;
  if (!count) {
    return null;
  }
  const index = front % count;
  const card = suggestionCard(suggestions[index]!);
  const show = (step: number) => setFront((index + step + count) % count);
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? -1
          : 0;
    if (step && count > 1) {
      event.preventDefault();
      show(step);
    }
  };
  return (
    <div
      aria-label={strings.suggestions}
      aria-roledescription={strings.suggestionsCarousel}
      className={cx('str-agents__suggestions', className)}
      data-count={Math.min(count, 3)}
      role="group"
    >
      <div className="str-agents__suggestions__deck">
        <button
          aria-label={
            count > 1
              ? strings.suggestionOf(card.title, index + 1, count)
              : undefined
          }
          className="str-agents__suggestions__item"
          key={index}
          onClick={() => onSuggestionTap(card.prompt)}
          onKeyDown={onKeyDown}
          type="button"
        >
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
        </button>
      </div>
      {count > 1 && (
        <div className="str-agents__suggestions__nav">
          <button
            aria-label={strings.previousSuggestion}
            className="str-agents__suggestions__nav-button"
            onClick={() => show(-1)}
            title={strings.previousSuggestion}
            type="button"
          >
            <IconChevronLeft />
          </button>
          <button
            aria-label={strings.nextSuggestion}
            className="str-agents__suggestions__nav-button"
            onClick={() => show(1)}
            title={strings.nextSuggestion}
            type="button"
          >
            <IconChevronRight />
          </button>
        </div>
      )}
    </div>
  );
};
