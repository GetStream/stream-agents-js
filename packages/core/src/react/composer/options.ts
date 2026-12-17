import type { ReactNode } from 'react';

import type { CoreTFunction } from '../i18n/types.js';
import type { ChatOption } from './state.js';

/** The words of a chat option: what `chatOptionWords` translates. */
type ChatOptionWords = Pick<ChatOption, 'title' | 'description'>;

// How an option this package made words itself, with the `t` of the moment. Kept on the option
// under a symbol, which a spread of it keeps too.
const translateWords = Symbol('translateWords');

type TranslatableChatOption = ChatOption & {
  readonly [translateWords]?: {
    readonly made: ChatOptionWords;
    readonly words: (t: CoreTFunction) => ChatOptionWords;
  };
};

/**
 * "Think harder" with `icon`, each view's own: a way to ask with a higher `reasoningEffort`,
 * `high` unless told otherwise. A view hands on what this returns as its `thinkHarderChatOption`.
 * Its words are those of `current`, and the views word it again in the language they show when they
 * draw it (`chatOptionWords`), so it follows a change of language.
 */
export const thinkHarderChatOptionWith =
  (icon: ReactNode) =>
  (current: CoreTFunction, reasoningEffort = 'high'): ChatOption => {
    const words = (t: CoreTFunction): ChatOptionWords => ({
      title: t('composer.chatOptions.thinkHarder.title', 'Think harder'),
      description: t(
        'composer.chatOptions.thinkHarder.description',
        'Takes longer, for a more thorough answer.',
      ),
    });
    const made = words(current);
    const option: TranslatableChatOption = {
      id: 'think-harder',
      ...made,
      icon,
      reasoningEffort,
      [translateWords]: { made, words },
    };
    return option;
  };

/**
 * An option's words as the views show them, in `t`'s language: an option this package made is
 * worded again with `t`, so it follows a change of language. A word the app changed on it, and an
 * option of the app's own, stay as they are.
 */
export function chatOptionWords(
  option: ChatOption,
  t: CoreTFunction,
): ChatOption {
  const own = (option as TranslatableChatOption)[translateWords];
  if (!own) {
    return option;
  }
  const now = own.words(t);
  return {
    ...option,
    title: option.title === own.made.title ? now.title : option.title,
    description:
      option.description === own.made.description
        ? now.description
        : option.description,
  };
}

export type ChatOptionsListProps = {
  readonly options: readonly ChatOption[];
  readonly selectedId: string | undefined;
  /** Called with the option the person picked. */
  readonly onSelect: (option: ChatOption) => void;
};
