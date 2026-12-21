import type {
  MessageAttachment,
  MessageRole,
} from '@stream-io/stream-agents/chat';
import {
  attachmentDetails,
  attachmentDisplayName,
} from '@stream-io/stream-agents/react';

import { useState } from 'react';

import { IconFile } from '../icons.js';
import { safeAttachmentUrl } from '../internal/urls.js';
import { cx } from '../internal/utils.js';
import { useAgentTranslation } from '../i18n/index.js';
import { AttachmentLightbox } from './AttachmentLightbox.js';

export { safeAttachmentUrl } from '../internal/urls.js';

export type AIMessageAttachmentViewProps = {
  readonly attachment: MessageAttachment;
  /** Who sent it, which sets the side it leans to. */
  readonly role?: MessageRole | undefined;
  readonly className?: string | undefined;
};

/**
 * An attachment on a message: a picture as a thumbnail that opens it full size over the page (or,
 * as a link, in a new tab), a sound or a video with its player, and a file with its name, type and
 * size.
 */
export const AIMessageAttachmentView = ({
  attachment,
  className,
  role = 'assistant',
}: AIMessageAttachmentViewProps) => {
  const { t } = useAgentTranslation();
  const [enlarged, setEnlarged] = useState(false);
  const url = safeAttachmentUrl(attachment.url);
  const name = attachmentDisplayName(attachment, t, url);
  const classes = cx(
    'str-agents__message-attachment',
    `str-agents__message-attachment--${attachment.kind}`,
    `str-agents__message-attachment--${role}`,
    className,
  );
  if (url && attachment.kind === 'image') {
    return (
      <>
        <a
          className={classes}
          href={url}
          onClick={(event) => {
            // A plain click shows it here; with a modifier, the browser opens the link.
            if (
              event.button !== 0 ||
              event.metaKey ||
              event.ctrlKey ||
              event.shiftKey ||
              event.altKey
            ) {
              return;
            }
            event.preventDefault();
            setEnlarged(true);
          }}
          rel="noopener noreferrer"
          target="_blank"
        >
          <img
            alt={name}
            className="str-agents__message-attachment__image"
            src={url}
          />
        </a>
        {enlarged && (
          <AttachmentLightbox
            name={name}
            onClose={() => setEnlarged(false)}
            url={url}
          />
        )}
      </>
    );
  }
  if (url && attachment.kind === 'audio') {
    return <audio aria-label={name} className={classes} controls src={url} />;
  }
  if (url && attachment.kind === 'video') {
    return <video aria-label={name} className={classes} controls src={url} />;
  }
  const details = attachmentDetails(attachment);
  const content = (
    <>
      <span className="str-agents__message-attachment__file-icon">
        <IconFile />
      </span>
      <span className="str-agents__message-attachment__file-text">
        <span className="str-agents__message-attachment__file-name">
          {name}
        </span>
        {details && (
          <span className="str-agents__message-attachment__file-details">
            {details}
          </span>
        )}
      </span>
    </>
  );
  return url ? (
    <a
      className={classes}
      download={attachment.name}
      href={url}
      rel="noopener noreferrer"
      target="_blank"
    >
      {content}
    </a>
  ) : (
    <div className={classes}>{content}</div>
  );
};
