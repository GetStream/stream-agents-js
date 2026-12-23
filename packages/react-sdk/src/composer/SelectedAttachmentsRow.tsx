import {
  type CSSProperties,
  type KeyboardEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  formatFileSize,
  useIsomorphicLayoutEffect,
} from '@stream-io/stream-agents/react';

import { IconXmark } from '../icons.js';
import { cx, isRtl } from '../internal/utils.js';
import { useOverflowEdges } from '../internal/useOverflowEdges.js';
import { useAgentTranslation } from '../i18n/index.js';
import { isPicture } from './files.js';
import { FileTypeIcon } from './FileTypeIcon.js';
import type { ComposerAttachment } from './MessageComposerState.js';

// An object URL per picked picture, made once and revoked once it is removed or the row goes.
const usePreviewUrls = (attachments: readonly ComposerAttachment[]) => {
  const urls = useRef(new Map<string, string>());
  const [sources, setSources] = useState<Readonly<Record<string, string>>>({});
  useIsomorphicLayoutEffect(() => {
    if (typeof URL.createObjectURL !== 'function') {
      return;
    }
    const made = urls.current;
    const pictures = new Set<string>();
    for (const { file, id } of attachments) {
      if (file.type.startsWith('image/')) {
        pictures.add(id);
        if (!made.has(id)) {
          made.set(id, URL.createObjectURL(file));
        }
      }
    }
    for (const [id, url] of made) {
      if (!pictures.has(id)) {
        URL.revokeObjectURL(url);
        made.delete(id);
      }
    }
    setSources(Object.fromEntries(made));
  }, [attachments]);
  useEffect(() => {
    const made = urls.current;
    return () => {
      made.forEach((url) => URL.revokeObjectURL(url));
      made.clear();
    };
  }, []);
  return sources;
};

/**
 * What a screen reader hears as files come and go, and the order the newest pop in: those added
 * together, each one 30ms after the one before.
 */
const useArrivals = (
  attachments: readonly ComposerAttachment[],
  unknownName: string,
) => {
  const { t } = useAgentTranslation();
  const known = useRef<Map<string, string> | undefined>(undefined);
  // Counted, so the same words said again are a new line the screen reader reads.
  const [announcement, setAnnouncement] = useState({ text: '', count: 0 });
  const announce = (text: string) =>
    setAnnouncement(({ count }) => ({ text, count: count + 1 }));
  const [arrivals, setArrivals] = useState<ReadonlyMap<string, number>>(
    () => new Map(),
  );
  useIsomorphicLayoutEffect(() => {
    const before = known.current;
    const now = new Map(
      attachments.map(({ file, id }) => [id, file.name || unknownName]),
    );
    known.current = now;
    // The files there from the start were not added just now.
    if (!before) {
      return;
    }
    const added = attachments.filter(({ id }) => !before.has(id));
    const removed = [...before].filter(([id]) => !now.has(id));
    if (added.length) {
      setArrivals(new Map(added.map(({ id }, index) => [id, index])));
      announce(
        attachments.every(({ file }) => isPicture(file))
          ? t('composer.photos.attached.accessibilityLabel', {
              count: attachments.length,
              defaultValue_one: '{{ count }} photo attached',
              defaultValue_other: '{{ count }} photos attached',
            })
          : t('composer.files.attached.accessibilityLabel', {
              count: attachments.length,
              defaultValue_one: '{{ count }} file attached',
              defaultValue_other: '{{ count }} files attached',
            }),
      );
    } else if (removed.length === 1) {
      announce(
        t(
          'composer.attachment.removed.accessibilityLabel',
          '{{ name }} removed',
          {
            name: removed[0]![1],
          },
        ),
      );
    }
  }, [attachments]);
  return { announcement, arrivals };
};

export type SelectedAttachmentsRowProps = {
  readonly attachments: readonly ComposerAttachment[];
  readonly onRemove: (id: string) => void;
  readonly className?: string | undefined;
};

/**
 * The files picked for the next question, in one row that scrolls sideways: pictures as square
 * thumbnails, others as a card with their type, name and size, each with a remove button. Left and
 * Right move between the remove buttons. A file pops in as it is added, and a screen reader hears
 * of each one added or removed. A picture whose `status` is `failed`, as it couldn't be read, says
 * so.
 */
export const SelectedAttachmentsRow = ({
  attachments,
  className,
  onRemove,
}: SelectedAttachmentsRowProps) => {
  const { t } = useAgentTranslation();
  const sources = usePreviewUrls(attachments);
  const { announcement, arrivals } = useArrivals(
    attachments,
    t('composer.attachment.unknownFileName.label', 'Unknown file name'),
  );
  const row = useRef<HTMLDivElement>(null);
  // More than fit scroll sideways: the edges with more beyond them fade, so the next file peeks.
  const edges = useOverflowEdges(row);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step =
      event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step || !row.current) {
      return;
    }
    const buttons = [
      ...row.current.querySelectorAll<HTMLButtonElement>(
        '.str-agents__attachment-preview__delete-button',
      ),
    ];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) {
      return;
    }
    event.preventDefault();
    const rtl = isRtl(row.current);
    buttons[at + (rtl ? -step : step)]?.focus();
  };

  return (
    <>
      <div className="str-agents__visually-hidden" role="status">
        {announcement.text && (
          <span key={announcement.count}>{announcement.text}</span>
        )}
      </div>
      {attachments.length > 0 && (
        <div
          className={cx('str-agents__attachment-preview', className)}
          data-more-after={edges.end ? '' : undefined}
          data-more-before={edges.start ? '' : undefined}
          onKeyDown={onKeyDown}
          onScroll={edges.onScroll}
          ref={row}
        >
          {attachments.map(({ file, id, status }, index) => {
            const name =
              file.name ||
              t(
                'composer.attachment.unknownFileName.label',
                'Unknown file name',
              );
            const source = sources[id];
            const arrival = arrivals.get(id);
            const unreadable = status === 'failed';
            const failedLabel = t(
              'composer.photo.failed.accessibilityLabel',
              'Photo {{ position }} of {{ total }} failed to load',
              { position: index + 1, total: attachments.length },
            );
            return (
              <div
                className="str-agents__attachment-preview__item"
                data-arriving={arrival !== undefined ? '' : undefined}
                data-failed={unreadable ? '' : undefined}
                key={id}
                style={
                  arrival !== undefined
                    ? ({ '--str-agents__index': arrival } as CSSProperties)
                    : undefined
                }
                title={unreadable ? failedLabel : undefined}
              >
                <button
                  aria-label={t(
                    'composer.attachment.remove.accessibilityLabel',
                    'Remove {{ name }}',
                    { name },
                  )}
                  className="str-agents__attachment-preview__delete-button"
                  onClick={() => onRemove(id)}
                  type="button"
                >
                  <IconXmark />
                </button>
                {file.type.startsWith('image/') && !unreadable ? (
                  <img
                    alt={name}
                    className="str-agents__attachment-preview__image"
                    src={source}
                  />
                ) : (
                  <div className="str-agents__attachment-preview__item-content">
                    <FileTypeIcon name={name} />
                    <div className="str-agents__attachment-preview__file-metadata">
                      <div
                        className="str-agents__attachment-preview__file-name"
                        title={name}
                      >
                        {name}
                      </div>
                      <div className="str-agents__attachment-preview__file-size">
                        {unreadable ? failedLabel : formatFileSize(file.size)}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
};
