import { useContext, useEffect, useRef } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';

import {
  A2UIReplyContext,
  useReplyState,
} from '@stream-io/stream-agents/react/a2ui';

import { primitives } from '../../../internal/tokens';
import { useAgentTranslation } from '../../../i18n/index';
import { MediaLink, type MediaPalette, PlayIcon } from './MediaLink';
import {
  expoVideo,
  playInSilentMode,
  rnVideo,
  type RNVideoRef,
} from '../../../internal/mediaPlayers';

type PlaybackProps = { onEnd: () => void; paused: boolean; url: string };

const ExpoVideoPlayback = ({ onEnd, paused, url }: PlaybackProps) => {
  const player = expoVideo!.useVideoPlayer(url);
  const ended = useRef(onEnd);
  ended.current = onEnd;
  useEffect(() => {
    void playInSilentMode();
  }, []);
  useEffect(() => {
    if (paused) player.pause();
    else player.play();
  }, [paused, player]);
  useEffect(() => {
    const subscription = player.addListener('playToEnd', () => {
      player.currentTime = 0;
      ended.current();
    });
    return () => subscription.remove();
  }, [player]);
  const { VideoView: ExpoVideoView } = expoVideo!;
  return (
    <ExpoVideoView
      contentFit="contain"
      nativeControls={false}
      player={player}
      style={styles.fill}
      testID="a2ui-video"
    />
  );
};

const RNVideoPlayback = ({ onEnd, paused, url }: PlaybackProps) => {
  const ref = useRef<RNVideoRef>(null);
  const NativeVideo = rnVideo!;
  return (
    <NativeVideo
      ignoreSilentSwitch="ignore"
      onEnd={() => {
        ref.current?.seek(0);
        onEnd();
      }}
      paused={paused}
      ref={ref}
      resizeMode="contain"
      source={{ uri: url }}
      style={styles.fill}
      testID="a2ui-video"
    />
  );
};

const VideoPlayback = expoVideo
  ? ExpoVideoPlayback
  : rnVideo
    ? RNVideoPlayback
    : undefined;

/** A2UI's Video: the video in place, its poster until it plays, playing and pausing on a tap. */
export const VideoView = ({
  palette,
  posterUrl,
  url,
}: {
  palette: MediaPalette;
  url: string;
  posterUrl?: string | undefined;
}) => {
  const { t } = useAgentTranslation();
  const messageId = useContext(A2UIReplyContext)?.messageId;
  const [paused, setPaused] = useReplyState(true);
  const [started, setStarted] = useReplyState(false);
  if (!VideoPlayback)
    return <MediaLink label={url} palette={palette} url={url} />;
  return (
    <View style={[styles.video, { backgroundColor: palette.subtleSurface }]}>
      {started ? (
        <VideoPlayback
          key={`${messageId}:${url}`}
          onEnd={() => setPaused(true)}
          paused={paused}
          url={url}
        />
      ) : posterUrl ? (
        <Image
          resizeMode="cover"
          source={{ uri: posterUrl }}
          style={styles.fill}
        />
      ) : null}
      <Pressable
        accessibilityLabel={
          paused
            ? t('common.play.label', 'Play')
            : t('common.pause.label', 'Pause')
        }
        accessibilityRole="button"
        onPress={() => {
          setStarted(true);
          setPaused((was) => !was);
        }}
        style={styles.videoControl}
      >
        {paused ? (
          <View style={[styles.playBadge, { backgroundColor: palette.accent }]}>
            <PlayIcon color={palette.onAccent} playing={false} />
          </View>
        ) : null}
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  fill: { bottom: 0, left: 0, position: 'absolute', right: 0, top: 0 },
  playBadge: {
    alignItems: 'center',
    borderRadius: 24,
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
  video: {
    alignSelf: 'stretch',
    aspectRatio: 16 / 9,
    borderRadius: primitives.radiusLg,
    overflow: 'hidden',
  },
  videoControl: {
    alignItems: 'center',
    bottom: 0,
    justifyContent: 'center',
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
});
