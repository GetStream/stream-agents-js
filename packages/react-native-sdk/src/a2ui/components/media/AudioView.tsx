import { useContext, useEffect, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  A2UIReplyContext,
  useReplyState,
} from '@stream-io/stream-agents/react/a2ui';

import { primitives } from '../../../internal/tokens';
import { useAgentTranslation } from '../../../i18n/index';
import { MediaLink, type MediaPalette, PlayIcon } from './MediaLink';
import {
  expoAudio,
  playInSilentMode,
  rnVideo,
  type RNVideoRef,
} from '../../../internal/mediaPlayers';

type AudioRowProps = {
  description: string | undefined;
  onToggle: () => void;
  palette: MediaPalette;
  playing: boolean;
  progress: number;
};

const AudioRow = ({
  description,
  onToggle,
  palette,
  playing,
  progress,
}: AudioRowProps) => {
  const { t } = useAgentTranslation();
  return (
    <View style={[styles.audio, { backgroundColor: palette.subtleSurface }]}>
      <Pressable
        accessibilityLabel={
          playing
            ? t('common.pause.label', 'Pause')
            : t('common.play.label', 'Play')
        }
        accessibilityRole="button"
        hitSlop={8}
        onPress={onToggle}
        style={[styles.audioButton, { backgroundColor: palette.accent }]}
      >
        <PlayIcon color={palette.onAccent} playing={playing} />
      </Pressable>
      <View style={styles.audioBody}>
        {description ? (
          <Text
            numberOfLines={2}
            style={[styles.label, { color: palette.text }]}
          >
            {description}
          </Text>
        ) : null}
        <View
          style={[
            styles.track,
            { backgroundColor: palette.secondaryText + '33' },
          ]}
        >
          <View
            style={[
              styles.trackFill,
              { backgroundColor: palette.accent, width: `${progress * 100}%` },
            ]}
          />
        </View>
      </View>
    </View>
  );
};

type AudioPlaybackProps = {
  description: string | undefined;
  palette: MediaPalette;
  url: string;
};

const ExpoAudioPlayback = ({
  description,
  palette,
  url,
}: AudioPlaybackProps) => {
  const player = expoAudio!.useAudioPlayer(url, { updateInterval: 250 });
  const status = expoAudio!.useAudioPlayerStatus(player);
  useEffect(() => {
    let current = true;
    void playInSilentMode().then(() => {
      if (current) player.play();
    });
    return () => {
      current = false;
    };
  }, [player]);
  useEffect(() => {
    if (!status.didJustFinish) return;
    player.pause();
    void player.seekTo(0);
  }, [player, status.didJustFinish]);
  const progress =
    status.duration > 0 ? Math.min(status.currentTime / status.duration, 1) : 0;
  return (
    <AudioRow
      description={description}
      onToggle={() => (status.playing ? player.pause() : player.play())}
      palette={palette}
      playing={status.playing}
      progress={status.didJustFinish ? 0 : progress}
    />
  );
};

const RNAudioPlayback = ({ description, palette, url }: AudioPlaybackProps) => {
  const [paused, setPaused] = useReplyState(false);
  const [progress, setProgress] = useReplyState(0);
  const ref = useRef<RNVideoRef>(null);
  const NativeVideo = rnVideo!;
  return (
    <>
      <AudioRow
        description={description}
        onToggle={() => setPaused((was) => !was)}
        palette={palette}
        playing={!paused}
        progress={progress}
      />
      <NativeVideo
        audioOnly
        ignoreSilentSwitch="ignore"
        onEnd={() => {
          ref.current?.seek(0);
          setPaused(true);
          setProgress(0);
        }}
        onProgress={({ currentTime, seekableDuration }) => {
          if (seekableDuration > 0)
            setProgress(Math.min(currentTime / seekableDuration, 1));
        }}
        paused={paused}
        ref={ref}
        source={{ uri: url }}
        style={styles.hidden}
      />
    </>
  );
};

const AudioPlayback = expoAudio
  ? ExpoAudioPlayback
  : rnVideo
    ? RNAudioPlayback
    : undefined;

/** A2UI's AudioPlayer: what it plays, a button that plays and pauses it, and how far it is. */
export const AudioView = ({
  description,
  palette,
  url,
}: {
  palette: MediaPalette;
  url: string;
  description?: string | undefined;
}) => {
  const messageId = useContext(A2UIReplyContext)?.messageId;
  const [started, setStarted] = useReplyState(false);
  if (!AudioPlayback)
    return <MediaLink label={description || url} palette={palette} url={url} />;
  return started ? (
    <AudioPlayback
      description={description}
      key={`${messageId}:${url}`}
      palette={palette}
      url={url}
    />
  ) : (
    <AudioRow
      description={description}
      onToggle={() => setStarted(true)}
      palette={palette}
      playing={false}
      progress={0}
    />
  );
};

const styles = StyleSheet.create({
  audio: {
    alignItems: 'center',
    borderRadius: primitives.radiusLg,
    flexDirection: 'row',
    gap: primitives.spacingSm,
    padding: primitives.spacingSm,
  },
  audioBody: { flex: 1, gap: primitives.spacingXs },
  audioButton: {
    alignItems: 'center',
    borderRadius: 20,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  hidden: { height: 0, width: 0 },
  label: {
    flexShrink: 1,
    fontSize: primitives.typographyFontSizeMd,
    fontWeight: '600',
  },
  track: { borderRadius: 2, height: 4, overflow: 'hidden' },
  trackFill: { height: 4 },
});
