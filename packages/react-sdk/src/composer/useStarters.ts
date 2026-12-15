import {
  suggestionCard,
  type SuggestionItem,
  useMessageComposerState,
} from '@stream-io/stream-agents/react';
import { type RefObject, useEffect, useState } from 'react';

import type { MessageComposerState } from './MessageComposerState.js';

/** The starters to show over a composer, and what picking one does: `SuggestionsView`'s props. */
export type Starters = {
  readonly suggestions: readonly SuggestionItem[];
  readonly onSuggestionTap: (prompt: string) => void;
};

/**
 * The starters to show over a composer, and what picking one does: it puts what the starter asks
 * in the composer, whose text then takes focus with the caret after it, to send as it is or change
 * first. The starters step aside while the composer holds a photo or text of the person's own; the
 * one picked stays, alone, while the text is still its question. `root` holds the composer.
 *
 * ```tsx
 * const starters = useStarters(composer, suggestions, root);
 * {starters.suggestions.length > 0 && <SuggestionsView {...starters} />}
 * ```
 */
export const useStarters = (
  composer: MessageComposerState,
  suggestions: readonly SuggestionItem[],
  root: RefObject<HTMLElement | null>,
): Starters => {
  const { attachments, text } = useMessageComposerState(composer);
  // What the starter picked asks, and how many picks there have been, so each one takes focus.
  const [picked, setPicked] = useState<{ prompt: string; count: number }>();
  useEffect(() => {
    const input = root.current?.querySelector<HTMLTextAreaElement>(
      '.str-agents__message-composer__text-input',
    );
    if (!picked || !input) {
      return;
    }
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }, [picked, root]);
  return {
    onSuggestionTap: (prompt) => {
      composer.setText(prompt);
      setPicked((was) => ({ count: (was?.count ?? 0) + 1, prompt }));
    },
    suggestions: attachments.length
      ? []
      : !text.trim()
        ? suggestions
        : text === picked?.prompt
          ? suggestions
              .filter((item) => suggestionCard(item).prompt === picked.prompt)
              .slice(0, 1)
          : [],
  };
};
