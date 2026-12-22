import type { DictationPhase } from '@stream-io/stream-agents/react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { type SharedValue } from 'react-native-reanimated';

import {
  ArrowUpIcon,
  RecordingStopIcon,
  XmarkIcon,
} from '../internal/icons/ComposerIcons';
import { FADE_IN, FADE_OUT, POP_IN, POP_OUT } from '../internal/motion';
import { Spinner } from '../internal/Spinner';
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

export const ComposerSpinner = ({ size }: { readonly size?: number }) => {
  const {
    colors,
    composer: { border, primaryButtonBackground },
  } = useAgentTheme();
  return (
    <Spinner
      color={primaryButtonBackground ?? colors.accentPrimary}
      size={size}
      track={border ?? colors.borderCoreDefault}
    />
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
          <ComposerSpinner />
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
