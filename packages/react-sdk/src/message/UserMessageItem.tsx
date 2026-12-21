import { type KeyboardEvent, useEffect, useRef, useState } from 'react';

import { IconEdit } from '../icons.js';
import { cx } from '../internal/utils.js';
import { type UserMessageParams } from '../session/component-factory/types.js';
import { useComponentOverrides } from '../session/component-factory/context.js';
import { AIMessageAttachmentView } from './AIMessageAttachmentView.js';
import { useAgentTranslation } from '../i18n/index.js';
import { AIBranchSwitcher } from './AIBranchSwitcher.js';

const Editor = ({
  onCancel,
  onSave,
  text,
}: {
  onCancel: () => void;
  onSave: (text: string) => void;
  text: string;
}) => {
  const { t } = useAgentTranslation();
  const [draft, setDraft] = useState(text);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const input = inputRef.current;
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }, []);
  // Saving the text unchanged would answer it again for nothing.
  const canSave = draft.trim() !== '' && draft.trim() !== text.trim();
  const save = () => {
    if (canSave) {
      onSave(draft);
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Escape or Enter that ends an input method's composition neither closes nor saves.
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
    } else if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      save();
    }
  };
  return (
    <div className="str-agents__user-message__editor">
      <textarea
        aria-label={t('message.edit.accessibilityLabel', 'Edit message')}
        className="str-agents__user-message__editor-input"
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
        ref={inputRef}
        rows={Math.min(8, Math.max(2, draft.split('\n').length))}
        value={draft}
      />
      <div className="str-agents__user-message__editor-actions">
        <button
          className="str-agents__button str-agents__button--secondary"
          onClick={onCancel}
          type="button"
        >
          {t('common.cancel.label', 'Cancel')}
        </button>
        <button
          className="str-agents__button str-agents__button--primary"
          disabled={!canSave}
          onClick={save}
          type="button"
        >
          {t('common.save.label', 'Save')}
        </button>
      </div>
    </div>
  );
};

export type UserMessageItemProps = UserMessageParams & {
  readonly className?: string | undefined;
};

/**
 * A message the person sent: its files, then its text in a bubble at the trailing side with the
 * pictures sent with it inside, and
 * a ‹ i/n › switcher under it when it has several versions. With `onEdit`, it is edited in place.
 */
export const UserMessageItem = ({
  attachments,
  branch,
  className,
  message,
  onEdit,
  text,
}: UserMessageItemProps) => {
  const { t } = useAgentTranslation();
  const { Attachment = AIMessageAttachmentView } = useComponentOverrides();
  const [isEditing, setIsEditing] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  // An editor left open on a version no longer shown would save over the wrong one, and one whose
  // saving went away, as while the agent answers, would reopen with a stale draft.
  const canEdit = !!onEdit;
  useEffect(() => {
    setIsEditing(false);
  }, [text, branch?.index, canEdit]);
  const editing = isEditing && !!onEdit;
  // Pictures go inside the bubble, above its text, while it shows; the rest, and pictures sent
  // alone, above it.
  const numbered = attachments.map((attachment, index) => ({
    attachment,
    index,
  }));
  const withText = !editing && text !== '';
  const inside = withText
    ? numbered.filter(({ attachment }) => attachment.kind === 'image')
    : [];
  const outside = withText
    ? numbered.filter(({ attachment }) => attachment.kind !== 'image')
    : numbered;
  const closeEditor = () => {
    setIsEditing(false);
    requestAnimationFrame(() => editButton.current?.focus());
  };
  return (
    <div
      className={cx(
        'str-agents__user-message',
        message.isPending && 'str-agents__user-message--pending',
        editing && 'str-agents__user-message--editing',
        className,
      )}
    >
      {outside.length > 0 && (
        <div className="str-agents__user-message__attachments">
          {outside.map(({ attachment, index }) => (
            <Attachment
              attachment={attachment}
              key={`${index}-${attachment.url ?? ''}`}
              role="user"
            />
          ))}
        </div>
      )}
      {editing ? (
        <Editor
          onCancel={closeEditor}
          onSave={(next) => {
            closeEditor();
            onEdit(next);
          }}
          text={text}
        />
      ) : (
        text !== '' && (
          <div className="str-agents__user-message__row">
            {onEdit && (
              <button
                aria-label={t('common.edit.label', 'Edit')}
                className="str-agents__reply-actions__button str-agents__user-message__edit"
                onClick={() => setIsEditing(true)}
                ref={editButton}
                title={t('common.edit.label', 'Edit')}
                type="button"
              >
                <IconEdit />
              </button>
            )}
            <div
              className={cx(
                'str-agents__user-message__bubble',
                inside.length > 0 &&
                  'str-agents__user-message__bubble--with-media',
              )}
            >
              {inside.length > 0 && (
                <div className="str-agents__user-message__media">
                  {inside.map(({ attachment, index }) => (
                    <Attachment
                      attachment={attachment}
                      key={`${index}-${attachment.url ?? ''}`}
                      role="user"
                    />
                  ))}
                </div>
              )}
              {inside.length > 0 ? (
                <div className="str-agents__user-message__text">{text}</div>
              ) : (
                text
              )}
            </div>
          </div>
        )
      )}
      {!editing && branch && (
        <AIBranchSwitcher
          className="str-agents__user-message__branch"
          {...branch}
        />
      )}
    </div>
  );
};
