import { useId, useRef } from 'react';

import { useAgentTranslation } from '../i18n/index.js';
import { useModalDialog } from '../internal/useModalDialog.js';

export type DeleteConversationDialogProps = {
  /** The conversation's title, if it has one. */
  readonly title: string | undefined;
  readonly onCancel: () => void;
  readonly onDelete: () => void;
};

/** Asks before a conversation is deleted, over the page and with focus on Cancel. */
export const DeleteConversationDialog = ({
  onCancel,
  onDelete,
  title,
}: DeleteConversationDialogProps) => {
  const { t } = useAgentTranslation();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useModalDialog(dialog, cancel, onCancel);
  return (
    <dialog
      aria-describedby={`${id}description`}
      aria-labelledby={`${id}title`}
      className="str-agents__history__dialog"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          // Its own: around it, Escape closes the sidebar.
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        }
      }}
      ref={dialog}
      role="alertdialog"
      // A press on its text keeps focus, and so the keys, in it.
      tabIndex={-1}
    >
      <h2 className="str-agents__history__dialog-title" id={`${id}title`}>
        {t('history.delete.title', 'Delete conversation?')}
      </h2>
      <p
        className="str-agents__history__dialog-description"
        id={`${id}description`}
      >
        {t(
          'history.delete.description',
          "'{{ title }}' will be deleted for good.",
          { title: title ?? t('history.untitled.label', 'New conversation') },
        )}
      </p>
      <button
        className="str-agents__button str-agents__history__dialog-delete"
        onClick={onDelete}
        type="button"
      >
        {t('history.row.delete.label', 'Delete')}
      </button>
      <button
        className="str-agents__button str-agents__button--secondary"
        onClick={onCancel}
        ref={cancel}
        type="button"
      >
        {t('common.cancel.label', 'Cancel')}
      </button>
    </dialog>
  );
};
