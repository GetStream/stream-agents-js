import { useRef } from 'react';

import { IconXmark } from '../icons.js';
import { useAgentTranslation } from '../i18n/index.js';
import { useModalDialog } from '../internal/useModalDialog.js';

export type AttachmentLightboxProps = {
  /** The picture's address. */
  readonly url: string;
  /** What the picture is, its alternative text. */
  readonly name: string;
  /** Closes it: Escape, a press beside the picture, or its close button. */
  readonly onClose: () => void;
};

/**
 * A picture full size, over the page, with a way to open the original. Focus goes back to what
 * opened it as it closes.
 */
export const AttachmentLightbox = ({
  name,
  onClose,
  url,
}: AttachmentLightboxProps) => {
  const { t } = useAgentTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useModalDialog(dialog, closeButton, onClose);
  return (
    <dialog
      aria-label={name}
      className="str-agents__lightbox"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        // A press on the backdrop lands on the dialog itself, not on what it holds.
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      ref={dialog}
    >
      <button
        aria-label={t('common.close.label', 'Close')}
        className="str-agents__lightbox__close"
        onClick={onClose}
        ref={closeButton}
        title={t('common.close.label', 'Close')}
        type="button"
      >
        <IconXmark />
      </button>
      <img alt={name} className="str-agents__lightbox__image" src={url} />
      <a
        className="str-agents__lightbox__original"
        href={url}
        rel="noopener noreferrer"
        target="_blank"
      >
        {t('message.attachment.openOriginal.label', 'Open original')}
      </a>
    </dialog>
  );
};
