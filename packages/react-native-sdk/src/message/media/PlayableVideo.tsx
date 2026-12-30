import type { MessageAttachment } from '@stream-io/stream-agents/chat';
import {
  formatMediaDuration,
  type MediaSize,
  useStableCallback,
} from '@stream-io/stream-agents/react';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Dimensions,
  type ImageLoadEvent,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';

import { useAgentTranslation } from '../../i18n';
import { playAlone } from './nowPlaying';
import { Hairline, Photo } from './Photo';
import { PHOTO_RADIUS } from './photoStyles';
import {
  BlankCard,
  DurationBadge,
  FailedOverlay,
  LoadingOverlay,
  PlayIndicator,
} from './VideoOverlays';
import { VideoPlayback } from './VideoPlayback';

const RIPPLE = {};

type PlayableVideoProps = {
  /** Whether it plays as soon as it is the one shown, unless the system asks for less motion. */
  readonly autoplay?: boolean | undefined;
  readonly fit: 'contain' | 'cover';
  readonly isShown?: boolean | undefined;
  readonly measure?: ((size: MediaSize) => void) | undefined;
  readonly onThumbnailLoad?: ((event: ImageLoadEvent) => void) | undefined;
  readonly testID: string;
  readonly video: MessageAttachment;
};

/**
 * A video that fills its parent: its thumbnail, else a plain card, which a tap plays in place and
 * pauses again, and its length, in whose place it says how far it is while it plays. Nothing of
 * the video loads before it plays. One that can't load is tapped to try it again.
 */
export const PlayableVideo = ({
  autoplay = false,
  fit,
  isShown = true,
  measure,
  onThumbnailLoad,
  testID,
  video,
}: PlayableVideoProps) => {
  const { t } = useAgentTranslation();
  const { duration, thumbnailUrl, url } = video;
  const [attempt, setAttempt] = useState(0);
  const [player, setPlayer] = useState<'failed' | 'loading' | 'ready'>(
    VideoPlayback ? 'loading' : 'failed',
  );
  const [thumbnail, setThumbnail] = useState<'loading' | 'none' | 'ready'>(
    thumbnailUrl ? 'loading' : 'none',
  );
  const [started, setStarted] = useState(false);
  const [paused, setPaused] = useState(true);
  const [length, setLength] = useState(duration);
  const [played, setPlayed] = useState<number>();
  const frame = useRef<ComponentRef<typeof View>>(null);

  const failed = started && player === 'failed';
  const loading = !failed && (started ? player : thumbnail) === 'loading';

  const pause = useStableCallback(() => setPaused(true));
  const play = useStableCallback(() => {
    setStarted(true);
    setPaused(false);
    setPlayed((at) => at ?? 0);
  });
  useEffect(() => (paused ? undefined : playAlone(pause)), [pause, paused]);
  useEffect(() => {
    if (!isShown) {
      pause();
      return undefined;
    }
    if (!autoplay) return undefined;
    let current = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((reduceMotion) => {
        if (current && !reduceMotion) play();
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [autoplay, isShown, pause, play]);

  const onProgress = (seconds: number) => {
    setPlayed((at) => (at === undefined ? at : Math.floor(seconds)));
    if (paused) return;
    frame.current?.measureInWindow((_x, y, _width, height) => {
      if (y + height <= 0 || y >= Dimensions.get('window').height) pause();
    });
  };
  const retry = () => {
    setPlayer('loading');
    setAttempt((at) => at + 1);
    play();
  };

  const name = t('message.media.video.label', 'Video');
  const label = failed
    ? t('message.media.videoFailed.label', 'Video failed to load')
    : length === undefined
      ? name
      : `${name}, ${formatMediaDuration(length)}`;
  const hint = failed
    ? t('message.media.retryVideo.accessibilityHint', 'Double tap to retry')
    : paused
      ? t('message.media.playVideo.label', 'Play video')
      : t('message.media.pauseVideo.label', 'Pause video');

  return (
    <View
      collapsable={false}
      ref={frame}
      style={[StyleSheet.absoluteFill, styles.clip]}
    >
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
        style={StyleSheet.absoluteFill}
      >
        {thumbnail === 'none' && !(started && player === 'ready') ? (
          <BlankCard />
        ) : null}
        {thumbnailUrl && thumbnail !== 'none' ? (
          <Photo
            onError={() => setThumbnail('none')}
            onLoad={(event) => {
              setThumbnail('ready');
              onThumbnailLoad?.(event);
            }}
            uri={thumbnailUrl}
          />
        ) : null}
        {VideoPlayback && started && !failed && url ? (
          <VideoPlayback
            fit={fit}
            key={attempt}
            onEnd={() => {
              setPaused(true);
              setPlayed(undefined);
            }}
            onError={() => {
              setPlayer('failed');
              setPaused(true);
              setPlayed(undefined);
            }}
            onFrame={() => setPlayer('ready')}
            onLength={(seconds) => {
              if (Number.isFinite(seconds) && seconds > 0) setLength(seconds);
            }}
            onProgress={onProgress}
            onSize={measure}
            paused={paused}
            url={url}
          />
        ) : null}
        <Hairline />
        {failed ? (
          <FailedOverlay />
        ) : loading ? (
          <LoadingOverlay covers={thumbnail !== 'ready'} />
        ) : (
          <>
            <PlayIndicator playing={!paused} />
            <DurationBadge seconds={played ?? length} />
          </>
        )}
      </View>
      <Pressable
        accessibilityHint={hint}
        accessibilityLabel={label}
        accessibilityRole="button"
        accessibilityState={{ busy: loading }}
        android_ripple={RIPPLE}
        onPress={failed ? retry : paused ? play : pause}
        style={StyleSheet.absoluteFill}
        testID={testID}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  clip: { borderRadius: PHOTO_RADIUS, overflow: 'hidden' },
});
