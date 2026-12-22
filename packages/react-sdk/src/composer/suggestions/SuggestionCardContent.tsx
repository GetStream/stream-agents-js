import type { Suggestion } from '@stream-io/stream-agents/react';

/** What the `SuggestionContent` slot renders: the inside of one starter card. */
export type SuggestionContentProps = {
  /** The starter the card shows. */
  readonly card: Suggestion;
  /** Its place among the starters, from the front of the stack. */
  readonly index: number;
  /** Asks the card's prompt at once, for its `actionTitle` button. Only in the open list. */
  readonly onSend?: (() => void) | undefined;
  /**
   * For its `actionTitle` button: out of the Tab order but on the card the arrow keys are on, so Tab
   * goes on to the composer.
   */
  readonly tabIndex?: number | undefined;
  /** Picks the card, as a press anywhere on it but its button does. Not given once a card is picked. */
  readonly onPick?: (() => void) | undefined;
};

/** How a card is read out: its title, and the line that says more. */
export const cardLabel = (card: Suggestion) =>
  card.description ? `${card.title}, ${card.description}` : card.title;

/**
 * What a starter card shows by default: its icon, its title and the line that says more, and in
 * the open list its short title and, given `onSend`, the button that asks it at once.
 */
export const SuggestionCardContent = ({
  card,
  onSend,
  tabIndex,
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
          tabIndex={tabIndex}
          type="button"
        >
          {card.actionTitle}
        </button>
      )}
    </>
  );
};
