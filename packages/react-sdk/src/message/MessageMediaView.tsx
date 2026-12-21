import type { MessageAttachment } from '@stream-io/stream-agents/chat';
import {
  attachmentDisplayName,
  fitMedia,
  formatMediaDuration,
  type MediaSize,
  mediaSizeOf,
  type MessageMediaParams,
} from '@stream-io/stream-agents/react';
import {
  type CSSProperties,
  type KeyboardEvent,
  useRef,
  useState,
} from 'react';

import {
  IconImage,
  IconLoading,
  IconPauseFill,
  IconPlayFill,
  IconRefresh,
  IconVideo,
} from '../icons.js';
import { safeAttachmentUrl } from '../internal/urls.js';
import { cx } from '../internal/utils.js';
import { useAgentTranslation } from '../i18n/index.js';
import { MediaViewer } from './MediaViewer.js';

export type MessageMediaViewProps = MessageMediaParams & {
  readonly className?: string | undefined;
};

/** The box a photo or a video alone is fitted to; CSS also holds it to 80% of the column. */
const SINGLE_BOX = { maxWidth: 400, maxHeight: 400 };

/** The most tiles a row shows: past that, the last one shows how many more there are. */
const MAX_TILES = 3;

/** Where a video plays from, with its first frame shown before it plays where no picture is given. */
const firstFrame = (url: string) =>
  url.includes('#') ? url : `${url}#t=0.001`;

/**
 * A message's photos and videos, in their own row above its text: one alone at its own aspect
 * ratio (a video with its play button and length), several as square tiles, at most three, the
 * third showing how many more there are. A photo or a tile opens them all over the page.
 */
export const MessageMediaView = ({
  attachments,
  className,
  role,
}: MessageMediaViewProps) => {
  // Only what can load here: a URL this view refuses shows nothing.
  const items = attachments.filter((attachment) =>
    safeAttachmentUrl(attachment.url),
  );
  const [viewing, setViewing] = useState<number | undefined>(undefined);
  if (items.length === 0) {
    return null;
  }
  const open = (index: number) => setViewing(index);
  return (
    <div
      className={cx(
        'str-agents__message-media',
        `str-agents__message-media--${role}`,
        items.length === 1
          ? 'str-agents__message-media--single'
          : 'str-agents__message-media--tiles',
        className,
      )}
    >
      {items.length === 1 ? (
        <SingleMedia attachment={items[0]!} onOpen={() => open(0)} />
      ) : (
        <MediaTiles items={items} onOpen={open} />
      )}
      {viewing !== undefined && (
        <MediaViewer
          items={items}
          onClose={() => setViewing(undefined)}
          startIndex={viewing}
        />
      )}
    </div>
  );
};

/** A photo's or a video's size: what the attachment says, else what it measured once loaded. */
const useNaturalSize = (attachment: MessageAttachment) => {
  const [measured, setMeasured] = useState<MediaSize | undefined>(undefined);
  const natural = mediaSizeOf(attachment) ?? measured;
  const measure = (width: number, height: number) => {
    if (!mediaSizeOf(attachment) && width > 0 && height > 0) {
      setMeasured({ width, height });
    }
  };
  return [natural, measure] as const;
};

const boxStyle = (natural: MediaSize | undefined): CSSProperties => {
  const { width, height } = fitMedia(natural, SINGLE_BOX);
  return { width: `${width}px`, aspectRatio: `${width} / ${height}` };
};

const SingleMedia = ({
  attachment,
  onOpen,
}: {
  attachment: MessageAttachment;
  onOpen: () => void;
}) =>
  attachment.kind === 'video' ? (
    <SingleVideo attachment={attachment} />
  ) : (
    <SingleImage attachment={attachment} onOpen={onOpen} />
  );

const SingleImage = ({
  attachment,
  onOpen,
}: {
  attachment: MessageAttachment;
  onOpen: () => void;
}) => {
  const { t } = useAgentTranslation();
  const url = safeAttachmentUrl(attachment.url)!;
  const name = attachmentDisplayName(attachment, t, url);
  const [natural, measure] = useNaturalSize(attachment);
  const [failed, setFailed] = useState(false);
  return (
    <button
      aria-label={name}
      className={cx(
        'str-agents__message-media__item',
        failed && 'str-agents__message-media__item--failed',
      )}
      onClick={onOpen}
      style={boxStyle(natural)}
      type="button"
    >
      {failed ? (
        <IconImage />
      ) : (
        <img
          alt=""
          aria-hidden
          className="str-agents__message-media__image"
          onError={() => setFailed(true)}
          onLoad={(event) =>
            measure(
              event.currentTarget.naturalWidth,
              event.currentTarget.naturalHeight,
            )
          }
          src={url}
        />
      )}
    </button>
  );
};

type VideoStatus = 'loading' | 'ready' | 'failed';

/**
 * A video alone: its first frame at its own aspect ratio, a play button that plays it in place
 * and pauses it again, and its length, which counts down what is left while it plays. A video
 * that fails to load offers to try again. It never plays on its own.
 */
const SingleVideo = ({ attachment }: { attachment: MessageAttachment }) => {
  const { t } = useAgentTranslation();
  const video = useRef<HTMLVideoElement>(null);
  const url = safeAttachmentUrl(attachment.url)!;
  const poster = safeAttachmentUrl(attachment.thumbnailUrl);
  const name = attachmentDisplayName(attachment, t, url);
  const [natural, measure] = useNaturalSize(attachment);
  const [status, setStatus] = useState<VideoStatus>('loading');
  const [playing, setPlaying] = useState(false);
  const [length, setLength] = useState(attachment.duration);
  const [left, setLeft] = useState<number | undefined>(undefined);
  const shown = playing || left !== undefined ? left : length;
  const toggle = () => {
    const element = video.current;
    if (!element) {
      return;
    }
    if (status === 'failed') {
      setStatus('loading');
      element.load();
      return;
    }
    if (element.paused) {
      element.play().catch(() => setPlaying(false));
    } else {
      element.pause();
    }
  };
  const label =
    status === 'failed'
      ? t(
          'message.media.videoFailed.accessibilityLabel',
          'Video failed to load. Retry',
        )
      : playing
        ? t('message.media.pauseVideo.label', 'Pause video')
        : t('message.media.playVideo.label', 'Play video');
  return (
    <div
      className={cx(
        'str-agents__message-media__item',
        'str-agents__message-media__item--video',
        `str-agents__message-media__item--${status}`,
        playing && 'str-agents__message-media__item--playing',
      )}
      style={boxStyle(natural)}
    >
      <video
        aria-label={name}
        className="str-agents__message-media__video"
        onClick={status === 'ready' ? toggle : undefined}
        onEnded={() => {
          setPlaying(false);
          setLeft(undefined);
        }}
        onError={() => setStatus('failed')}
        onLoadedMetadata={(event) => {
          const element = event.currentTarget;
          measure(element.videoWidth, element.videoHeight);
          if (Number.isFinite(element.duration) && element.duration > 0) {
            setLength(element.duration);
          }
          setStatus('ready');
        }}
        onPause={() => setPlaying(false)}
        onPlay={() => setPlaying(true)}
        onTimeUpdate={(event) => {
          const element = event.currentTarget;
          if (Number.isFinite(element.duration)) {
            setLeft(element.duration - element.currentTime);
          }
        }}
        playsInline
        poster={poster}
        preload="metadata"
        ref={video}
        src={poster ? url : firstFrame(url)}
      />
      {status === 'loading' ? (
        <span
          aria-label={t('message.media.loading.label', 'Loading video')}
          className="str-agents__message-media__status"
          role="status"
        >
          <IconLoading />
        </span>
      ) : (
        <button
          aria-label={label}
          className="str-agents__message-media__control"
          onClick={toggle}
          title={label}
          type="button"
        >
          {status === 'failed' ? (
            <IconRefresh />
          ) : playing ? (
            <IconPauseFill />
          ) : (
            <IconPlayFill />
          )}
        </button>
      )}
      {status !== 'failed' && shown !== undefined && (
        <span aria-hidden className="str-agents__message-media__badge">
          <IconVideo />
          {formatMediaDuration(shown)}
        </span>
      )}
    </div>
  );
};

/**
 * Several photos and videos as square tiles, at most three: past three, the third shows "+N" over
 * a scrim. Tab reaches the row at one tile and leaves it again; the arrow keys move between them.
 */
const MediaTiles = ({
  items,
  onOpen,
}: {
  items: readonly MessageAttachment[];
  onOpen: (index: number) => void;
}) => {
  const { t } = useAgentTranslation();
  const tiles = items.slice(0, MAX_TILES);
  const more = items.length - tiles.length;
  const [focused, setFocused] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
    const step =
      event.key === 'ArrowRight'
        ? rtl
          ? -1
          : 1
        : event.key === 'ArrowLeft'
          ? rtl
            ? 1
            : -1
          : event.key === 'Home'
            ? -tiles.length
            : event.key === 'End'
              ? tiles.length
              : 0;
    if (step === 0) {
      return;
    }
    event.preventDefault();
    const next = Math.min(tiles.length - 1, Math.max(0, focused + step));
    setFocused(next);
    refs.current[next]?.focus();
  };
  return (
    <div
      className="str-agents__message-media__tiles"
      onKeyDown={onKeyDown}
      role="group"
    >
      {tiles.map((item, index) => {
        const url = safeAttachmentUrl(item.url)!;
        const poster = safeAttachmentUrl(item.thumbnailUrl);
        const isMore = more > 0 && index === tiles.length - 1;
        const position = { count: items.length, index: index + 1 };
        const label = isMore
          ? t('message.media.showMore.accessibilityLabel', {
              count: more,
              defaultValue_one: 'Show {{ count }} more image',
              defaultValue_other: 'Show {{ count }} more images',
            })
          : item.kind === 'video'
            ? item.duration !== undefined
              ? t(
                  'message.media.videoTile.accessibilityLabel',
                  'Video, {{ duration }}, {{ index }} of {{ count }}',
                  { ...position, duration: formatMediaDuration(item.duration) },
                )
              : t(
                  'message.media.videoTileNoDuration.accessibilityLabel',
                  'Video, {{ index }} of {{ count }}',
                  position,
                )
            : t(
                'message.media.imageTile.accessibilityLabel',
                'Image {{ index }} of {{ count }}',
                position,
              );
        return (
          <button
            aria-label={label}
            className={cx(
              'str-agents__message-media__tile',
              item.kind === 'video' && 'str-agents__message-media__tile--video',
              isMore && 'str-agents__message-media__tile--more',
            )}
            key={`${index}-${url}`}
            onClick={() => onOpen(index)}
            onFocus={() => setFocused(index)}
            ref={(element) => {
              refs.current[index] = element;
            }}
            tabIndex={index === focused ? 0 : -1}
            type="button"
          >
            {item.kind === 'video' && !poster ? (
              <video
                aria-hidden
                className="str-agents__message-media__image"
                muted
                playsInline
                preload="metadata"
                src={firstFrame(url)}
                tabIndex={-1}
              />
            ) : (
              <img
                alt=""
                aria-hidden
                className="str-agents__message-media__image"
                src={item.kind === 'video' ? poster : url}
              />
            )}
            {item.kind === 'video' && !isMore && (
              <span
                aria-hidden
                className="str-agents__message-media__tile-play"
              >
                <IconPlayFill />
              </span>
            )}
            {isMore && (
              <span aria-hidden className="str-agents__message-media__more">
                +{more}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};
