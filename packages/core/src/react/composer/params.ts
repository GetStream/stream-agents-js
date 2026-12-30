import type { ReactNode } from 'react';

import type { MessageComposerState } from './state.js';

/**
 * What the `ComposerInputView` slot renders: the text, with what goes in and beside it. `Composer`
 * is the view package's own `MessageComposerState`.
 */
export type ComposerInputParams<
  Composer extends MessageComposerState<{ id: string }>,
> = {
  readonly composer: Composer;
  readonly placeholder: string;
  readonly disabled: boolean;
  /** Whether the agent is answering, while which the send button stops it instead. */
  readonly isAnswering: boolean;
  /** Asks what the person wrote. It sends nothing while it is blank or the agent is answering. */
  readonly onSend: () => void;
  /** Stops the answer under way. */
  readonly onStop: () => void;
  /** What `ComposerInputTrailingView` renders, such as the dictation button. */
  readonly trailing: ReactNode;
};

/** What the `ComposerInputTrailingView` slot renders: the controls at the end of the text, such as dictation. */
export type ComposerInputTrailingParams<
  Composer extends MessageComposerState<{ id: string }>,
> = {
  readonly composer: Composer;
  readonly disabled: boolean;
};

/** What the `TrailingComposerView` slot renders: anything after the text, such as a button into voice mode. */
export type TrailingComposerParams<
  Composer extends MessageComposerState<{ id: string }>,
> = {
  readonly composer: Composer;
};

/**
 * A starter for a conversation shown as a card: a title, a line that says more, an icon, and the
 * question it asks, its title unless given.
 */
export type Suggestion = {
  /** Keys the card when the starters change. Its position unless given. */
  readonly id?: string | undefined;
  /** What the card says, such as "What's on my calendar today?". */
  readonly title: string;
  /** A line under the title, such as "List today's meetings with their times". */
  readonly description?: string | undefined;
  /** An icon on the card, each view's own. */
  readonly icon?: ReactNode;
  /** A shorter title the card shows once the starters open into their list, such as "Calendar". */
  readonly shortTitle?: string | undefined;
  /** What picking it asks. Its title unless given. */
  readonly prompt?: string | undefined;
  /**
   * The words on the card's button once the starters open into their list, such as "Check my
   * calendar": the button picks the starter as its card does, or asks `prompt` at once where the
   * view is given a way to. No button unless given.
   */
  readonly actionTitle?: string | undefined;
};

/** A starter: its text, or a card that says more. */
export type SuggestionItem = string | Suggestion;

/** A starter as a card: a plain string is a card with only a title, which is what it asks. */
export const suggestionCard = (
  item: SuggestionItem,
): Suggestion & { readonly prompt: string } =>
  typeof item === 'string'
    ? { title: item, prompt: item }
    : { ...item, prompt: item.prompt ?? item.title };

export type SuggestionsViewProps = {
  /** Starters for a conversation: their text, such as "What's on my calendar today?", or cards. */
  readonly suggestions: readonly SuggestionItem[];
  /** Called with what the suggestion the person picked asks, such as to ask it. */
  readonly onSuggestionTap: (prompt: string) => void;
};
