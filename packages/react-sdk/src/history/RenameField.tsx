import type { AgentHistoryItem } from '@stream-io/stream-agents';
import { useIsomorphicLayoutEffect } from '@stream-io/stream-agents/react';
import { type KeyboardEvent, useRef, useState } from 'react';

import { useAgentTranslation } from '../i18n/index.js';

export type RenameFieldProps = {
  readonly item: AgentHistoryItem;
  /**
   * Called once as it ends: with the title to save, if there is another one, and whether it
   * ended with a key, so that focus has nowhere else to be.
   */
  readonly onDone: (title: string | undefined, withKey: boolean) => void;
};

/** The title of a conversation as a field. Enter or leaving it saves, Escape doesn't. */
export const RenameField = ({ item, onDone }: RenameFieldProps) => {
  const { t } = useAgentTranslation();
  const input = useRef<HTMLInputElement>(null);
  // As it was when the field opened: a title that comes meanwhile is not what is being edited.
  const [before] = useState(item.title ?? '');
  const [title, setTitle] = useState(before);
  useIsomorphicLayoutEffect(() => {
    input.current?.focus();
    input.current?.setSelectionRange(before.length, before.length);
  }, [before]);

  // The field also loses focus as it goes, which must not save again, or after Escape at all.
  const isDone = useRef(false);
  const finish = (saves: boolean, withKey: boolean) => {
    if (isDone.current) {
      return;
    }
    isDone.current = true;
    const typed = title.trim();
    const isOther = typed !== '' && typed !== before.trim();
    onDone(saves && isOther ? typed : undefined, withKey);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      // Its own: around it, Escape cancels a search or closes the sidebar.
      event.stopPropagation();
    }
    // Keys of an input method choosing a word. Safari sends the last one, with this code, once
    // the choice is made.
    if (event.nativeEvent.isComposing || event.keyCode === 229) {
      return;
    }
    if (event.key === 'Enter' || event.key === 'Escape') {
      event.preventDefault();
      finish(event.key === 'Enter', true);
    }
  };
  return (
    <input
      aria-label={t('history.rename.label', 'Conversation title')}
      autoComplete="off"
      className="str-agents__history__rename"
      dir="auto"
      enterKeyHint="done"
      onBlur={() => finish(true, false)}
      onChange={(event) => setTitle(event.target.value)}
      onKeyDown={onKeyDown}
      placeholder={
        before ? undefined : t('history.untitled.label', 'New conversation')
      }
      ref={input}
      type="text"
      value={title}
    />
  );
};
