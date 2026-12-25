import {
  type SuggestionItem,
  useMessageComposerState,
} from '@stream-io/stream-agents/react';

import type { MessageComposerState } from './MessageComposerState';

/** The starters to show over a composer, and what picking one does: `SuggestionCardDeck`'s props. */
export type Starters = {
  readonly suggestions: readonly SuggestionItem[];
  readonly onSuggestionTap: (prompt: string) => void;
};

const NONE: readonly SuggestionItem[] = [];

/**
 * The starters to show over a composer, and what picking one does: it puts what the starter asks
 * in the composer and raises the keyboard, to send as it is or change first. The starters step
 * aside while the composer holds text or a photo, and come back once it is empty again.
 *
 * ```tsx
 * const starters = useStarters(composer, suggestions);
 * <SuggestionCardDeck {...starters} />
 * ```
 */
export const useStarters = (
  composer: MessageComposerState,
  suggestions: readonly SuggestionItem[],
): Starters => {
  const { attachments, text } = useMessageComposerState(composer);
  return {
    onSuggestionTap: (prompt) => {
      composer.setText(prompt);
      composer.focus();
    },
    suggestions: attachments.length || text.trim() ? NONE : suggestions,
  };
};
