import type { CSSProperties } from 'react';
import type { ReactA2uiComponentProps } from '@a2ui/react';
import { textOf } from '@stream-io/stream-agents/react/a2ui';
import { aiUIMediaSource } from '../../generative-ui/AIUIMedia.js';
import { cx } from '../../internal/utils.js';
import { ownOf, usePart, useWebA2UIEngine, type Weighted } from './shared.js';

/** The basic catalog's components drawn here, by their A2UI type. */
type ImageProps = Weighted & {
  description?: unknown;
  fit?: unknown;
  url?: unknown;
  variant?: unknown;
};

const FITS: Record<string, string> = { scaleDown: 'scale-down' };

/**
 * A2UI's Image, loading only what the renderer's `mediaUrl` allows, before it draws, so an
 * image the agent links to never reaches what the app doesn't want it to.
 */
export const A2UIImage = ({
  accessibilityRef,
  props,
}: ReactA2uiComponentProps<ImageProps>) => {
  const { part } = usePart(props, accessibilityRef);
  const engine = useWebA2UIEngine();
  const src = aiUIMediaSource(props.url, engine?.mediaURL);
  const variant = typeof props.variant === 'string' ? props.variant : 'default';
  const fit =
    typeof props.fit === 'string'
      ? (ownOf(FITS, props.fit) ?? props.fit)
      : 'cover';
  if (!src) return null;
  return (
    <img
      {...part}
      alt={textOf(props.description)}
      className={cx(
        'str-agents__a2ui-image',
        `str-agents__a2ui-image--${variant}`,
      )}
      src={src}
      style={{ ...part.style, objectFit: fit as CSSProperties['objectFit'] }}
    />
  );
};

type VideoProps = Weighted & { posterUrl?: unknown; url?: unknown };

/** A2UI's Video, loading only what the renderer's `mediaUrl` allows. */
export const A2UIVideo = ({
  accessibilityRef,
  props,
}: ReactA2uiComponentProps<VideoProps>) => {
  const { part } = usePart(props, accessibilityRef);
  const engine = useWebA2UIEngine();
  const src = aiUIMediaSource(props.url, engine?.mediaURL);
  const poster = aiUIMediaSource(props.posterUrl, engine?.mediaURL);
  if (!src) return null;
  return (
    <video
      {...part}
      className="str-agents__a2ui-video"
      controls
      poster={poster}
      preload="metadata"
      src={src}
    />
  );
};

type AudioPlayerProps = Weighted & { description?: unknown; url?: unknown };

/** A2UI's AudioPlayer, loading only what the renderer's `mediaUrl` allows. */
export const A2UIAudioPlayer = ({
  accessibilityRef,
  props,
}: ReactA2uiComponentProps<AudioPlayerProps>) => {
  const { part } = usePart(props, accessibilityRef);
  const engine = useWebA2UIEngine();
  const src = aiUIMediaSource(props.url, engine?.mediaURL);
  if (!src) return null;
  const description = textOf(props.description);
  return (
    <div {...part} className="str-agents__a2ui-audio-player">
      {description && (
        <div className="str-agents__a2ui-audio-player__description">
          {description}
        </div>
      )}
      <audio
        aria-label={description || undefined}
        controls
        preload="metadata"
        src={src}
      />
    </div>
  );
};
