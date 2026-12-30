import {
  type MediaSize,
  useStableCallback,
} from '@stream-io/stream-agents/react';
import { useEffect, useRef } from 'react';
import { StyleSheet } from 'react-native';

import {
  expoVideo,
  playInSilentMode,
  rnVideo,
  type RNVideoRef,
} from '../../internal/mediaPlayers';

const PROGRESS_SECONDS = 0.25;

/** The longest side of the frame a video's size is read from. */
const MEASURED_FRAME = 512;

type VideoPlaybackProps = {
  readonly fit: 'contain' | 'cover';
  readonly onEnd?: (() => void) | undefined;
  readonly onError?: (() => void) | undefined;
  /** Its first frame shows. */
  readonly onFrame?: (() => void) | undefined;
  readonly onLength?: ((seconds: number) => void) | undefined;
  readonly onProgress?: ((seconds: number) => void) | undefined;
  /** Told its size, turned upright. Left out when it is known, as reading it takes a frame. */
  readonly onSize?: ((size: MediaSize) => void) | undefined;
  readonly paused: boolean;
  readonly url: string;
};

const useSilentModeSound = (paused: boolean) => {
  useEffect(() => {
    if (!paused) void playInSilentMode();
  }, [paused]);
};

const ExpoPlayback = ({
  fit,
  onEnd,
  onError,
  onFrame,
  onLength,
  onProgress,
  onSize,
  paused,
  url,
}: VideoPlaybackProps) => {
  const { useVideoPlayer, VideoView } = expoVideo!;
  const player = useVideoPlayer(url, (made) => {
    made.timeUpdateEventInterval = PROGRESS_SECONDS;
  });
  useSilentModeSound(paused);
  const loaded = useStableCallback(
    async (seconds: number, track: MediaSize | undefined) => {
      onLength?.(seconds);
      if (!onSize) return;
      const [frame] =
        (await player
          .generateThumbnailsAsync?.(0, {
            maxHeight: MEASURED_FRAME,
            maxWidth: MEASURED_FRAME,
          })
          .catch(() => undefined)) ?? [];
      const size = frame ?? track;
      if (size) onSize({ height: size.height, width: size.width });
    },
  );
  const failed = useStableCallback(() => onError?.());
  const progressed = useStableCallback((seconds: number) =>
    onProgress?.(seconds),
  );
  const ended = useStableCallback(() => {
    player.pause();
    player.currentTime = 0;
    onEnd?.();
  });
  useEffect(() => {
    const subscriptions = [
      player.addListener('sourceLoad', ({ availableVideoTracks, duration }) => {
        void loaded(duration, availableVideoTracks[0]?.size);
      }),
      player.addListener('statusChange', ({ status }) => {
        if (status === 'error') failed();
      }),
      player.addListener('timeUpdate', ({ currentTime }) =>
        progressed(currentTime),
      ),
      player.addListener('playToEnd', ended),
    ];
    // It may have loaded, or failed to, before anything listened.
    if (player.status === 'error') failed();
    else if (player.status === 'readyToPlay') {
      void loaded(player.duration, player.videoTrack?.size);
    }
    return () => subscriptions.forEach((each) => each.remove());
  }, [ended, failed, loaded, player, progressed]);
  useEffect(() => {
    if (!paused) {
      player.play();
      return;
    }
    player.pause();
    progressed(player.currentTime);
  }, [paused, player, progressed]);
  return (
    <VideoView
      contentFit={fit}
      nativeControls={false}
      onFirstFrameRender={onFrame}
      player={player}
      style={StyleSheet.absoluteFill}
      surfaceType="textureView"
      testID="ai-message-video-player"
      useExoShutter={false}
    />
  );
};

const RNPlayback = ({
  fit,
  onEnd,
  onError,
  onFrame,
  onLength,
  onProgress,
  onSize,
  paused,
  url,
}: VideoPlaybackProps) => {
  const NativeVideo = rnVideo!;
  const ref = useRef<RNVideoRef>(null);
  useSilentModeSound(paused);
  return (
    <NativeVideo
      ignoreSilentSwitch="ignore"
      onEnd={() => {
        ref.current?.seek(0);
        onEnd?.();
      }}
      onError={onError}
      onLoad={({ duration, naturalSize }) => {
        onLength?.(duration);
        if (naturalSize) {
          onSize?.({ height: naturalSize.height, width: naturalSize.width });
        }
      }}
      onProgress={({ currentTime }) => onProgress?.(currentTime)}
      onReadyForDisplay={onFrame}
      paused={paused}
      progressUpdateInterval={PROGRESS_SECONDS * 1000}
      ref={ref}
      resizeMode={fit}
      shutterColor="transparent"
      source={{ uri: url }}
      style={StyleSheet.absoluteFill}
      testID="ai-message-video-player"
      viewType={0}
    />
  );
};

/** A video that fills its parent, on `expo-video` or `react-native-video`; undefined with neither. */
export const VideoPlayback = expoVideo
  ? ExpoPlayback
  : rnVideo
    ? RNPlayback
    : undefined;
