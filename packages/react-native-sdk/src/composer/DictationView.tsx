import type { DictationPhase } from '@stream-io/stream-agents/react';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { useReduceMotion } from '../internal/hooks/useReduceMotion';
import {
  ArrowUpIcon,
  LoadingIcon,
  RecordingStopIcon,
  XmarkIcon,
} from '../internal/icons/ComposerIcons';
import { FADE_IN, FADE_OUT, POP_IN, POP_OUT } from '../internal/motion';
import { primitives } from '../internal/tokens';
import { useAgentTranslation } from '../i18n';
import { useAgentTheme } from '../theme/context';
import { ComposerButton } from './ComposerButton';
import { VoiceWaveform } from './VoiceWaveform';

export type DictationViewProps = {
  /** Whether the person is speaking, or what they said is being turned into text. */
  readonly phase: Exclude<DictationPhase, 'idle'>;
  /** The microphone's level, for the waveform. */
  readonly level: SharedValue<number | null>;
  /** Stops listening and drops what was said, keeping what was typed before. */
  readonly onCancel: () => void;
  /** Stops listening and puts what was said in the text. */
  readonly onStop: () => void;
  /** Stops listening and sends what was said once it is text. */
  readonly onSend: () => void;
};

export const Spinner = ({ size = 20 }: { readonly size?: number }) => {
  const {
    composer: { border, primaryButtonBackground },
  } = useAgentTheme();
  const reducedMotion = useReduceMotion();
  const turn = useSharedValue(0);
  useEffect(() => {
    if (!reducedMotion) {
      turn.value = withRepeat(
        withTiming(360, { duration: 900, easing: Easing.linear }),
        -1,
      );
    }
    return () => cancelAnimation(turn);
  }, [reducedMotion, turn]);
  const style = useAnimatedStyle(() => ({
    transform: [{ rotate: `${turn.value}deg` }],
  }));
  return (
    <Animated.View style={style}>
      <LoadingIcon
        color={primaryButtonBackground ?? '#005FFF'}
        size={size}
        track={border ?? '#D5DBE1'}
      />
    </Animated.View>
  );
};

/**
 * The composer while the person dictates: cancel, the microphone's level, stop and send. Once
 * they stop, it says it is transcribing until the text is in, and send waits.
 */
export const DictationView = ({
  level,
  onCancel,
  onSend,
  onStop,
  phase,
}: DictationViewProps) => {
  const { t } = useAgentTranslation();
  const {
    composer: { dictation, placeholder, transcribing, waveform },
  } = useAgentTheme();
  const dictating = phase === 'dictating';

  return (
    <View style={[styles.row, dictation]} testID="ai-composer-dictation">
      <Animated.View entering={POP_IN}>
        <ComposerButton
          accessibilityLabel={t(
            'composer.dictation.cancel.accessibilityLabel',
            'Cancel dictation',
          )}
          Icon={XmarkIcon}
          kind="secondary"
          leading
          onPress={onCancel}
          testID="ai-composer-dictation-cancel"
        />
      </Animated.View>
      {dictating ? (
        <Animated.View
          entering={FADE_IN}
          exiting={FADE_OUT}
          key="waveform"
          style={styles.status}
        >
          <VoiceWaveform color={waveform ?? '#687385'} level={level} />
        </Animated.View>
      ) : (
        <Animated.View
          accessibilityLiveRegion="polite"
          entering={FADE_IN}
          exiting={FADE_OUT}
          key="transcribing"
          style={[styles.status, styles.transcribingStatus]}
        >
          <Spinner />
          <Text
            style={[styles.transcribing, { color: placeholder }, transcribing]}
          >
            {t('composer.dictation.transcribing.label', 'Transcribing…')}
          </Text>
        </Animated.View>
      )}
      <View style={styles.trailing}>
        {dictating ? (
          <Animated.View entering={POP_IN} exiting={POP_OUT}>
            <ComposerButton
              accessibilityLabel={t(
                'composer.dictation.stop.accessibilityLabel',
                'Stop dictation',
              )}
              Icon={RecordingStopIcon}
              kind="secondary"
              onPress={onStop}
              testID="ai-composer-dictation-stop"
            />
          </Animated.View>
        ) : null}
        <Animated.View entering={POP_IN}>
          <ComposerButton
            accessibilityLabel={t('composer.send.accessibilityLabel', 'Send')}
            disabled={!dictating}
            Icon={ArrowUpIcon}
            kind="primary"
            onPress={onSend}
            testID="ai-composer-dictation-send"
          />
        </Animated.View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: primitives.spacingSm,
    paddingEnd: primitives.spacingXs,
  },
  status: { alignItems: 'center', flex: 1, flexDirection: 'row' },
  transcribingStatus: {
    gap: primitives.spacingXs,
    justifyContent: 'center',
  },
  trailing: { flexDirection: 'row', gap: primitives.spacingXs },
  transcribing: {
    fontSize: primitives.typographyFontSizeMd,
    lineHeight: primitives.typographyLineHeightNormal,
  },
});
