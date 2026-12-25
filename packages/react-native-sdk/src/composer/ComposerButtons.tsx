import { useStateStore } from '@stream-io/stream-agents/react';
import { useEffect, useMemo } from 'react';
import { StyleSheet } from 'react-native';
import Animated, {
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import {
  ArrowUpIcon,
  type ComposerIconProps,
  MicrophoneIcon,
  PlusIcon,
  RecordingStopIcon,
  WaveformIcon,
  XmarkIcon,
} from '../internal/icons/ComposerIcons';
import { FOLD_SPRING, POP_IN, POP_OUT } from '../internal/motion';
import { useAgentTranslation } from '../i18n/index';
import { voiceActivity } from '../internal/voiceActivity';
import { useAgentTheme } from '../theme/context';
import { ComposerButton } from './ComposerButton';
import type {
  ComposerInputTrailingParams,
  LeadingComposerParams,
} from './composer-factory/types';

// The plus turns into the X as the circle behind it fills in, on the fold's spring.
const PlusOrClose = ({
  color,
  progress,
}: ComposerIconProps & { readonly progress: SharedValue<number> }) => {
  const {
    composer: { secondaryButtonBackground },
  } = useAgentTheme();
  const circle = useAnimatedStyle(() => ({
    opacity: Math.min(Math.max(progress.value, 0), 1),
  }));
  const plus = useAnimatedStyle(() => ({
    opacity: Math.min(Math.max(1 - progress.value, 0), 1),
    transform: [{ rotate: `${45 * progress.value}deg` }],
  }));
  const close = useAnimatedStyle(() => ({
    opacity: Math.min(Math.max(progress.value, 0), 1),
    transform: [{ rotate: `${45 * (progress.value - 1)}deg` }],
  }));
  return (
    <>
      <Animated.View
        style={[
          styles.closeCircle,
          { backgroundColor: secondaryButtonBackground },
          circle,
        ]}
      />
      <Animated.View style={plus}>
        <PlusIcon color={color} />
      </Animated.View>
      <Animated.View style={[styles.closeGlyph, close]}>
        <XmarkIcon color={color} />
      </Animated.View>
    </>
  );
};

/** The plus: it opens the attach menu, and closes it as an X while it is open. */
export const AddAttachmentsButton = ({
  disabled,
  expanded,
  onTap,
}: LeadingComposerParams) => {
  const { t } = useAgentTranslation();
  const progress = useSharedValue(expanded ? 1 : 0);
  useEffect(() => {
    progress.value = withSpring(expanded ? 1 : 0, FOLD_SPRING);
  }, [expanded, progress]);
  const Icon = useMemo(
    () =>
      function AddIcon(props: ComposerIconProps) {
        return <PlusOrClose {...props} progress={progress} />;
      },
    [progress],
  );
  return (
    <ComposerButton
      accessibilityLabel={
        expanded
          ? t('common.close.label', 'Close')
          : t('composer.addAttachments.accessibilityLabel', 'Add files')
      }
      accessibilityState={{ expanded }}
      disabled={disabled}
      Icon={Icon}
      leading
      onPress={onTap}
      testID="ai-composer-add"
    />
  );
};

const voiceLiveOf = ({ isLive }: { readonly isLive: boolean }) => ({ isLive });

export type ComposerPrimaryButtonProps = {
  /** Whether the agent is answering: the button then stops it. */
  readonly isAnswering: boolean;
  /** Whether there is something to send. */
  readonly canSend: boolean;
  readonly onSend: () => void;
  readonly onStop: () => void;
  /** Starts voice mode, offered while there is nothing to send. */
  readonly onStartVoice?: (() => void) | undefined;
  readonly disabled?: boolean | undefined;
};

/**
 * The composer's main button: stop while the agent answers, send while there is something to
 * send, and otherwise voice mode where it is offered, else a send button that can't be pressed.
 */
export const ComposerPrimaryButton = ({
  canSend,
  disabled = false,
  isAnswering: answering,
  onSend,
  onStartVoice,
  onStop,
}: ComposerPrimaryButtonProps) => {
  const { t } = useAgentTranslation();
  // The call it would start is up already.
  const { isLive } = useStateStore(voiceActivity, voiceLiveOf);
  const button = answering ? (
    <ComposerButton
      accessibilityLabel={t('composer.stop.accessibilityLabel', 'Stop')}
      Icon={RecordingStopIcon}
      kind="primary"
      onPress={onStop}
      testID="stop-generating"
    />
  ) : !canSend && onStartVoice && !disabled ? (
    <ComposerButton
      accessibilityLabel={t(
        'composer.startVoice.accessibilityLabel',
        'Start voice mode',
      )}
      disabled={isLive}
      Icon={WaveformIcon}
      kind="primary"
      onPress={onStartVoice}
      testID="ai-composer-voice"
    />
  ) : (
    <ComposerButton
      accessibilityLabel={t('composer.send.accessibilityLabel', 'Send')}
      disabled={!canSend}
      Icon={ArrowUpIcon}
      kind="primary"
      onPress={onSend}
      testID="ai-composer-send"
    />
  );
  const shown = answering
    ? 'stop'
    : !canSend && onStartVoice && !disabled
      ? 'voice'
      : 'send';
  return (
    <Animated.View entering={POP_IN} exiting={POP_OUT} key={shown}>
      {button}
    </Animated.View>
  );
};

/** The microphone before the main button, where the app can dictate. */
export const ComposerDictationButton = ({
  disabled,
  onStartDictation,
}: ComposerInputTrailingParams) => {
  const { t } = useAgentTranslation();
  return onStartDictation ? (
    <Animated.View entering={POP_IN} exiting={POP_OUT}>
      <ComposerButton
        accessibilityLabel={t(
          'composer.dictation.start.accessibilityLabel',
          'Start dictation',
        )}
        disabled={disabled}
        Icon={MicrophoneIcon}
        onPress={onStartDictation}
        testID="ai-composer-dictate"
      />
    </Animated.View>
  ) : null;
};

const styles = StyleSheet.create({
  closeCircle: {
    bottom: 0,
    end: 0,
    position: 'absolute',
    start: 0,
    top: 0,
    borderRadius: 16,
  },
  closeGlyph: {
    bottom: 0,
    end: 0,
    position: 'absolute',
    start: 0,
    top: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
