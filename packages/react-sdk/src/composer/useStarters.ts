import {
  suggestionCard,
  type SuggestionItem,
  useMessageComposerState,
} from '@stream-io/stream-agents/react';
import { useState } from 'react';

import type { MessageComposerState } from './MessageComposerState.js';

/** The starters to show over a composer, and what picking one does: `SuggestionCardDeck`'s props. */
export type Starters = {
  readonly suggestions: readonly SuggestionItem[];
  readonly onSuggestionTap: (prompt: string) => void;
};

/**
 * The starters to show over a composer, and what picking one does: it puts what the starter asks
 * in the composer and focuses it, with the caret after the text, to send as it is or change first.
 * The starters step aside while the composer holds a photo or text of the person's own; the one
 * picked stays, alone, while the text is still its question.
 *
 * ```tsx
 * const starters = useStarters(composer, suggestions);
 * {starters.suggestions.length > 0 && <SuggestionCardDeck {...starters} />}
 * ```
 */
export const useStarters = (
  composer: MessageComposerState,
  suggestions: readonly SuggestionItem[],
): Starters => {
  const { attachments, text } = useMessageComposerState(composer);
  // What the starter picked asks.
  const [picked, setPicked] = useState<string>();
  return {
    onSuggestionTap: (prompt) => {
      composer.setText(prompt);
      composer.focus();
      setPicked(prompt);
    },
    suggestions: attachments.length
      ? []
      : !text.trim()
        ? suggestions
        : text === picked
          ? suggestions
              .filter((item) => suggestionCard(item).prompt === picked)
              .slice(0, 1)
          : [],
  };
};
