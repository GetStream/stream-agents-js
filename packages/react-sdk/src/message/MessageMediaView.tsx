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
  useEffect,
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
import { cx, isRtl } from '../internal/utils.js';
import { useAgentTranslation } from '../i18n/index.js';
import { MediaViewer } from './MediaViewer.js';

export type MessageMediaViewProps = MessageMediaParams & {
  readonly className?: string | undefined;
};

/** One of a row's photos and videos, with the URLs this view may load it from. */
type MediaItem = MessageAttachment & { readonly url: string };

/**
 * The box a photo or a video alone is fitted to; CSS also holds it to 80% of the column, and on a
 * phone to a smaller box, by its ratio.
 */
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
  const items = attachments.flatMap((attachment): MediaItem[] => {
    const url = safeAttachmentUrl(attachment.url);
    const thumbnailUrl = safeAttachmentUrl(attachment.thumbnailUrl);
    return url ? [{ ...attachment, thumbnailUrl, url }] : [];
  });
  const [viewing, setViewing] = useState<number | undefined>(undefined);
  const first = items[0];
  if (!first) {
    return null;
  }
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
      {items.length > 1 ? (
        <MediaTiles items={items} onOpen={setViewing} />
      ) : first.kind === 'video' ? (
        <SingleVideo item={first} />
      ) : (
        <SingleImage item={first} onOpen={() => setViewing(0)} />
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
const useNaturalSize = (item: MediaItem) => {
  const [measured, setMeasured] = useState<MediaSize>();
  const measure = (width: number, height: number) => {
    if (width > 0 && height > 0) {
      setMeasured({ width, height });
    }
  };
  return [mediaSizeOf(item) ?? measured, measure] as const;
};

const boxStyle = (natural: MediaSize | undefined): CSSProperties => {
  const { width, height } = fitMedia(natural, SINGLE_BOX);
  return {
    width: `${width}px`,
    aspectRatio: `${width} / ${height}`,
    '--str-agents__media-ratio': width / height,
  } as CSSProperties;
};

const SingleImage = ({
  item,
  onOpen,
}: {
  item: MediaItem;
  onOpen: () => void;
}) => {
  const { t } = useAgentTranslation();
  const [natural, measure] = useNaturalSize(item);
  const [failed, setFailed] = useState(false);
  return (
    <button
      aria-label={attachmentDisplayName(item, t, item.url)}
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
          src={item.url}
        />
      )}
    </button>
  );
};

type VideoStatus = 'loading' | 'ready' | 'failed';

/**
 * A video alone: its first frame at its own aspect ratio, a play button that plays it in place
 * and pauses it again, and its length, in whose place it says how far it is once it plays. It
 * never plays on its own, and stops as it scrolls out of view or something else plays. A video
 * that fails to load offers to try again.
 */
const SingleVideo = ({ item }: { item: MediaItem }) => {
  const { t } = useAgentTranslation();
  const video = useRef<HTMLVideoElement>(null);
  const { thumbnailUrl: poster, url } = item;
  const [natural, measure] = useNaturalSize(item);
  const [status, setStatus] = useState<VideoStatus>('loading');
  const [playing, setPlaying] = useState(false);
  const [length, setLength] = useState(item.duration);
  // How far it is, once it has started and until it ends.
  const [played, setPlayed] = useState<number>();
  const shown = played ?? length;
  useEffect(() => {
    const element = video.current;
    if (!playing || !element) {
      return undefined;
    }
    const onPlay = ({ target }: Event) => {
      if (target !== element) {
        element.pause();
      }
    };
    // A `play` event doesn't bubble, but is seen on its way down.
    document.addEventListener('play', onPlay, true);
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? undefined
        : new IntersectionObserver((entries) => {
            if (entries.some((entry) => !entry.isIntersecting)) {
              element.pause();
            }
          });
    observer?.observe(element);
    return () => {
      document.removeEventListener('play', onPlay, true);
      observer?.disconnect();
    };
  }, [playing]);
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
      ? t('message.media.videoFailed.accessibilityLabel', 'Retry loading video')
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
        aria-label={attachmentDisplayName(item, t, url)}
        className="str-agents__message-media__video"
        onClick={status === 'ready' ? toggle : undefined}
        onEnded={() => {
          setPlaying(false);
          setPlayed(undefined);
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
        onPlay={(event) => {
          setPlaying(true);
          setPlayed(event.currentTarget.currentTime);
        }}
        onTimeUpdate={(event) => {
          const { currentTime, paused } = event.currentTarget;
          // Not as it loads its first frame.
          if (!paused) {
            setPlayed(currentTime);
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
      {status !== 'failed' && <DurationBadge seconds={shown} />}
    </div>
  );
};

const DurationBadge = ({ seconds }: { seconds: number | undefined }) =>
  seconds === undefined ? null : (
    <span aria-hidden className="str-agents__message-media__badge">
      <IconVideo />
      {formatMediaDuration(seconds)}
    </span>
  );

/** What a tile is called: a photo or a video, and its place in the message. */
const tileLabel = (
  item: MediaItem,
  at: number,
  count: number,
  t: ReturnType<typeof useAgentTranslation>['t'],
): string => {
  const position = { count, index: at + 1 };
  return item.kind === 'video'
    ? t(
        'message.media.videoTile.accessibilityLabel',
        'Video {{ index }} of {{ count }}',
        position,
      )
    : t(
        'message.media.imageTile.accessibilityLabel',
        'Image {{ index }} of {{ count }}',
        position,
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
  items: readonly MediaItem[];
  onOpen: (index: number) => void;
}) => {
  const { t } = useAgentTranslation();
  const tiles = items.slice(0, MAX_TILES);
  const more = items.length - tiles.length;
  const [focused, setFocused] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const forward = isRtl(event.currentTarget) ? -1 : 1;
    const last = tiles.length - 1;
    const keys: Record<string, number> = {
      ArrowRight: focused + forward,
      ArrowLeft: focused - forward,
      Home: 0,
      End: last,
    };
    const to = keys[event.key];
    if (to === undefined) {
      return;
    }
    event.preventDefault();
    const next = Math.min(last, Math.max(0, to));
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
        const { thumbnailUrl: poster, url } = item;
        const isMore = more > 0 && index === tiles.length - 1;
        return (
          <button
            aria-label={
              isMore
                ? t(
                    'message.media.showMore.accessibilityLabel',
                    'Show {{ count }} more',
                    { count: more },
                  )
                : tileLabel(item, index, items.length, t)
            }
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
              <>
                <span
                  aria-hidden
                  className="str-agents__message-media__tile-play"
                >
                  <IconPlayFill />
                </span>
                <DurationBadge seconds={item.duration} />
              </>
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
