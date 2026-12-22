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
import { useCoarsePointer } from '../internal/useCoarsePointer.js';
import { useBackGesture } from './useBackGesture.js';
import { usePictureSlides } from './usePictureSlides.js';

export type MediaViewerProps = {
  /** The photos and videos to show, in their message's order. */
  readonly items: readonly MessageAttachment[];
  /** Which of them shows first. */
  readonly startIndex?: number | undefined;
  /**
   * Closes it: Escape, a press beside the picture, its close button, or a phone's back gesture.
   * Called once it has faded away.
   */
  readonly onClose: () => void;
};

/** How long it takes to fade away, as the stylesheet has it. */
const CLOSE_MS = 200;

const REDUCED_CLOSE_MS = 150;

/** The space between two pictures, in pixels. */
const GAP = 24;

const PHONE_GAP = 16;

/** A video of the viewer: it plays, with its controls, while it is the one shown. */
const ViewerVideo = ({
  label,
  plays,
  poster,
  shown,
  url,
}: {
  readonly label: string;
  /** Whether it starts on its own. */
  readonly plays: boolean;
  readonly poster: string | undefined;
  readonly shown: boolean;
  readonly url: string;
}) => {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = video.current;
    if (!shown || !element) {
      return;
    }
    if (plays) {
      // A browser that won't start it leaves that to its controls.
      element.play()?.catch(() => undefined);
    }
    return () => element.pause();
  }, [plays, shown]);
  return (
    <video
      aria-label={label}
      className="str-agents__media-viewer__media"
      controls={shown}
      playsInline
      poster={poster}
      preload={shown ? 'auto' : 'metadata'}
      ref={video}
      src={url}
    />
  );
};

/**
 * A message's photos and videos, one at a time and whole, over all of the page, with its name, where it
 * is in the message ("2 of 4"), a download and the previous and next ones, from the chevrons, the
 * Left and Right arrow keys, a drag, or a sideways scroll. Focus goes back to what opened it as it
 * closes. On a phone it has a history entry of its own while it is open, so the back gesture closes
 * it rather than leave the page.
 */
export const MediaViewer = ({
  items,
  onClose,
  startIndex = 0,
}: MediaViewerProps) => {
  const { t } = useAgentTranslation();
  const reducedMotion = useReducedMotion();
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const coarsePointer = useCoarsePointer();
  const count = items.length;
  const { endsDrag, index, move, slideRef, stageProps } = usePictureSlides({
    count,
    gap: coarsePointer ? PHONE_GAP : GAP,
    reducedMotion,
    stage,
    startIndex,
  });
  // Read when it is called, so a new `onClose` on each render of the parent doesn't close and
  // open the dialog again.
  const close = useStableCallback(onClose);
  // It fades away before it says it closed.
  const [closing, setClosing] = useState(false);
  const dismiss = useStableCallback(() => setClosing(true));
  useEffect(() => {
    if (!closing) {
      return;
    }
    const timer = setTimeout(
      () => {
        close();
        setClosing(false);
      },
      reducedMotion ? REDUCED_CLOSE_MS : CLOSE_MS,
    );
    return () => clearTimeout(timer);
  }, [close, closing, reducedMotion]);
  useBackGesture(coarsePointer, dismiss);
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
        dismiss();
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
  }, [dismiss]);

  const item = items[index];
  if (!item) {
    return null;
  }
  const url = safeAttachmentUrl(item.url);
  const name = attachmentDisplayName(item, t, url);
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
      data-closing={closing ? '' : undefined}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onClick={(event) => {
        if (endsDrag()) {
          return;
        }
        // A press on the backdrop, or beside the picture, lands on what holds it, not on it.
        if (
          event.target === event.currentTarget ||
          (event.target instanceof HTMLElement &&
            event.target.classList.contains('str-agents__media-viewer__stage'))
        ) {
          dismiss();
        }
      }}
      onClose={(event) => {
        // The browser can close it without a `cancel`, such as on a second back gesture.
        if (!event.currentTarget.open) {
          close();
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
          onClick={dismiss}
          title={t('common.close.label', 'Close')}
          type="button"
        >
          <IconXmark />
        </button>
      </div>
      <div
        className="str-agents__media-viewer__stage"
        ref={stage}
        {...stageProps}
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
        <div className="str-agents__media-viewer__slides">
          {items.map((each, at) => {
            // The ones beside it are there to come in as it moves.
            const source = safeAttachmentUrl(each.url);
            if (Math.abs(at - index) > 1) {
              return null;
            }
            const label = attachmentDisplayName(each, t, source);
            return (
              <div
                aria-hidden={at !== index}
                className="str-agents__media-viewer__slide"
                key={at}
                ref={slideRef(at)}
              >
                {source && each.kind === 'video' ? (
                  <ViewerVideo
                    label={label}
                    plays={!reducedMotion}
                    poster={safeAttachmentUrl(each.thumbnailUrl)}
                    shown={at === index}
                    url={source}
                  />
                ) : source ? (
                  <img
                    alt={label}
                    className="str-agents__media-viewer__media"
                    draggable={false}
                    src={source}
                  />
                ) : null}
              </div>
            );
          })}
        </div>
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
