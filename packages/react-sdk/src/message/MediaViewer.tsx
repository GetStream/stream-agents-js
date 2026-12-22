import type { MessageAttachment } from '@stream-io/stream-agents/chat';
import {
  attachmentDisplayName,
  useStableCallback,
} from '@stream-io/stream-agents/react';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';

import {
  IconChevronLeft,
  IconChevronRight,
  IconDownload,
  IconXmark,
} from '../icons.js';
import { safeAttachmentUrl } from '../internal/urls.js';
import { isRtl, useReducedMotion } from '../internal/utils.js';
import { useAgentTranslation } from '../i18n/index.js';

export type MediaViewerProps = {
  /** The photos and videos to show, in their message's order. */
  readonly items: readonly MessageAttachment[];
  /** Which of them shows first. */
  readonly startIndex?: number | undefined;
  /** Closes it: Escape, a press beside the picture, or its close button. */
  readonly onClose: () => void;
};

/** How far a finger goes across, in pixels, to move to the next picture. */
const SWIPE_DISTANCE = 48;

/**
 * A message's photos and videos, one at a time and whole, over all of the page, with its name, where it
 * is in the message ("2 of 4"), a download and the previous and next ones, from the chevrons or
 * the Left and Right arrow keys, or a swipe. Focus goes back to what opened it as it closes.
 */
export const MediaViewer = ({
  items,
  onClose,
  startIndex = 0,
}: MediaViewerProps) => {
  const { t } = useAgentTranslation();
  const reducedMotion = useReducedMotion();
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(() =>
    Math.min(Math.max(0, startIndex), Math.max(0, items.length - 1)),
  );
  // Where a finger went down on the picture.
  const swipe = useRef<{ x: number; y: number }>(undefined);
  // Read when it is called, so a new `onClose` on each render of the parent doesn't close and
  // open the dialog again.
  const close = useStableCallback(onClose);
  useEffect(() => {
    const element = dialog.current;
    if (!element) {
      return;
    }
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : undefined;
    // A modal dialog closes on Escape through its `cancel`; without one, Escape is listened for.
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      }
    };
    const modal = typeof element.showModal === 'function';
    if (modal) {
      element.showModal();
    } else {
      element.setAttribute('open', '');
      document.addEventListener('keydown', onKey);
    }
    element
      .querySelector<HTMLButtonElement>('.str-agents__media-viewer__close')
      ?.focus();
    return () => {
      if (!modal) {
        document.removeEventListener('keydown', onKey);
      }
      if (element.open && typeof element.close === 'function') {
        element.close();
      }
      if (opener?.isConnected) {
        opener.focus();
      }
    };
  }, [close]);

  const item = items[index];
  if (!item) {
    return null;
  }
  const url = safeAttachmentUrl(item.url);
  const name = attachmentDisplayName(item, t, url);
  const count = items.length;
  const move = (by: number) =>
    setIndex((at) => Math.min(count - 1, Math.max(0, at + by)));
  const onKeyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
      return;
    }
    // Arrows a video's own controls take, such as to seek, stay with them.
    if (event.target instanceof HTMLVideoElement) {
      return;
    }
    event.preventDefault();
    const forward = (event.key === 'ArrowRight') !== isRtl(event.currentTarget);
    move(forward ? 1 : -1);
  };
  return (
    <dialog
      aria-label={name}
      className="str-agents__media-viewer"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        // A press on the backdrop, or beside the picture, lands on what holds it, not on it.
        if (
          event.target === event.currentTarget ||
          (event.target instanceof HTMLElement &&
            event.target.classList.contains('str-agents__media-viewer__stage'))
        ) {
          onClose();
        }
      }}
      onKeyDown={onKeyDown}
      ref={dialog}
    >
      <div className="str-agents__media-viewer__header">
        <div className="str-agents__media-viewer__title">
          <span className="str-agents__media-viewer__name">{name}</span>
          {count > 1 && (
            <span
              aria-live="polite"
              className="str-agents__media-viewer__position"
            >
              {t('message.media.position.label', '{{ index }} of {{ count }}', {
                count,
                index: index + 1,
              })}
            </span>
          )}
        </div>
        {url && (
          <a
            aria-label={t('message.media.download.label', 'Download')}
            className="str-agents__media-viewer__action"
            download={item.name ?? ''}
            href={url}
            rel="noopener noreferrer"
            target="_blank"
            title={t('message.media.download.label', 'Download')}
          >
            <IconDownload />
          </a>
        )}
        <button
          aria-label={t('common.close.label', 'Close')}
          className="str-agents__media-viewer__action str-agents__media-viewer__close"
          onClick={onClose}
          title={t('common.close.label', 'Close')}
          type="button"
        >
          <IconXmark />
        </button>
      </div>
      <div
        className="str-agents__media-viewer__stage"
        onTouchEnd={(event) => {
          const from = swipe.current;
          const touch = event.changedTouches[0];
          swipe.current = undefined;
          if (!from || !touch) {
            return;
          }
          const across = touch.clientX - from.x;
          if (
            Math.abs(across) >= SWIPE_DISTANCE &&
            Math.abs(across) > Math.abs(touch.clientY - from.y)
          ) {
            move(across < 0 !== isRtl(event.currentTarget) ? 1 : -1);
          }
        }}
        onTouchStart={({ target, touches }) => {
          // Two fingers zoom, and a finger on a video works its controls.
          const touch = touches[0];
          swipe.current =
            touch &&
            touches.length === 1 &&
            !(target instanceof HTMLVideoElement)
              ? { x: touch.clientX, y: touch.clientY }
              : undefined;
        }}
      >
        {count > 1 && (
          // Not `disabled` at either end: that would take the focus, and the arrow keys with it.
          <button
            aria-disabled={index === 0}
            aria-label={t('message.media.previous.label', 'Previous')}
            className="str-agents__media-viewer__nav"
            onClick={() => move(-1)}
            title={t('message.media.previous.label', 'Previous')}
            type="button"
          >
            <IconChevronLeft />
          </button>
        )}
        {url && item.kind === 'video' ? (
          <video
            aria-label={name}
            autoPlay={!reducedMotion}
            className="str-agents__media-viewer__media"
            controls
            key={`${index}-${url}`}
            playsInline
            poster={safeAttachmentUrl(item.thumbnailUrl)}
            src={url}
          />
        ) : url ? (
          <img
            alt={name}
            className="str-agents__media-viewer__media"
            key={`${index}-${url}`}
            src={url}
          />
        ) : null}
        {count > 1 && (
          <button
            aria-disabled={index === count - 1}
            aria-label={t('message.media.next.label', 'Next')}
            className="str-agents__media-viewer__nav"
            onClick={() => move(1)}
            title={t('message.media.next.label', 'Next')}
            type="button"
          >
            <IconChevronRight />
          </button>
        )}
      </div>
    </dialog>
  );
};
