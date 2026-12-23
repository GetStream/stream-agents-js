import React from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';

import { primitives } from '../internal/tokens';
import { useAgentTranslation } from '../i18n';
import { useAgentTheme } from '../theme/context';
import {
  CameraIcon,
  CameraOffIcon,
  HangUpIcon,
  MicrophoneIcon,
  MicrophoneOffIcon,
} from './icons';

export type VoiceControlsProps = {
  /** Whether this device is on the call, or joining it. */
  readonly isActive: boolean;
  /** Whether joining failed, so starting again is retrying. */
  readonly failed: boolean;
  readonly isMuted: boolean;
  /** Whether the microphone can be muted yet: once on the call. */
  readonly canMute: boolean;
  /** Whether the call can be started: not once its session has ended. True by default. */
  readonly canStart?: boolean | undefined;
  /** Joins the call. */
  readonly onStart: () => void;
  readonly onToggleMute: () => void;
  /** Whether this device's camera is on, or coming on, for the agent to look through. */
  readonly isCameraEnabled?: boolean | undefined;
  /**
   * Turns the camera on or off. The camera button shows only when this is given, beside mute,
   * on the call.
   */
  readonly onToggleCamera?: (() => void) | undefined;
  /** Leaves the call. */
  readonly onHangUp: () => void;
  readonly style?: ViewStyle | undefined;
};

/**
 * The call's buttons: a button that starts it, or retries it once joining failed, and, on the
 * call, mute, the camera when `onToggleCamera` is given, and hang up. The counterpart of iOS's
 * `VoiceControls`.
 */
export const VoiceControls = ({
  canMute,
  canStart = true,
  failed,
  isActive,
  isCameraEnabled = false,
  isMuted,
  onHangUp,
  onStart,
  onToggleCamera,
  onToggleMute,
  style,
}: VoiceControlsProps) => {
  const { t } = useAgentTranslation();
  const { colors } = useAgentTheme();

  if (!isActive) {
    return (
      <View style={[styles.row, style]}>
        <Pressable
          accessibilityLabel={
            failed
              ? t('voice.retryCall.accessibilityLabel', 'Retry voice call')
              : t('voice.startCall.accessibilityLabel', 'Start voice call')
          }
          accessibilityRole="button"
          accessibilityState={{ disabled: !canStart }}
          disabled={!canStart}
          onPress={onStart}
          style={({ pressed }) => [
            styles.start,
            {
              backgroundColor: colors.accentPrimary,
              opacity: !canStart ? 0.5 : pressed ? 0.7 : 1,
            },
          ]}
        >
          <MicrophoneIcon color={colors.textOnAccent} size={20} />
          <Text style={[styles.startText, { color: colors.textOnAccent }]}>
            {failed
              ? t('common.retry.label', 'Retry')
              : t('voice.talk.label', 'Talk')}
          </Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={[styles.row, style]}>
      <Pressable
        accessibilityLabel={
          isMuted
            ? t('voice.unmute.accessibilityLabel', 'Unmute microphone')
            : t('voice.mute.accessibilityLabel', 'Mute microphone')
        }
        accessibilityRole="button"
        accessibilityState={{ disabled: !canMute, selected: isMuted }}
        disabled={!canMute}
        onPress={onToggleMute}
        style={({ pressed }) => [
          styles.button,
          {
            backgroundColor: isMuted
              ? colors.backgroundCoreInverse
              : colors.backgroundCoreSurfaceDefault,
            opacity: !canMute ? 0.5 : pressed ? 0.7 : 1,
          },
        ]}
      >
        {isMuted ? (
          <MicrophoneOffIcon color={colors.textOnInverse} />
        ) : (
          <MicrophoneIcon color={colors.textPrimary} />
        )}
      </Pressable>
      {onToggleCamera ? (
        <Pressable
          accessibilityLabel={
            isCameraEnabled
              ? t('voice.cameraOff.accessibilityLabel', 'Turn camera off')
              : t('voice.cameraOn.accessibilityLabel', 'Turn camera on')
          }
          accessibilityRole="button"
          accessibilityState={{ disabled: !canMute, selected: isCameraEnabled }}
          disabled={!canMute}
          onPress={onToggleCamera}
          style={({ pressed }) => [
            styles.button,
            {
              backgroundColor: isCameraEnabled
                ? colors.backgroundCoreInverse
                : colors.backgroundCoreSurfaceDefault,
              opacity: !canMute ? 0.5 : pressed ? 0.7 : 1,
            },
          ]}
        >
          {isCameraEnabled ? (
            <CameraIcon color={colors.textOnInverse} />
          ) : (
            <CameraOffIcon color={colors.textPrimary} />
          )}
        </Pressable>
      ) : null}
      <Pressable
        accessibilityLabel={t('voice.hangUp.accessibilityLabel', 'Hang up')}
        accessibilityRole="button"
        onPress={onHangUp}
        style={({ pressed }) => [
          styles.button,
          { backgroundColor: colors.accentError, opacity: pressed ? 0.7 : 1 },
        ]}
      >
        <HangUpIcon color={colors.textOnAccent} />
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    borderRadius: 28,
    height: 56,
    justifyContent: 'center',
    width: 56,
  },
  row: {
    flexDirection: 'row',
    gap: primitives.spacingMd,
    justifyContent: 'center',
    paddingVertical: primitives.spacingMd,
  },
  start: {
    alignItems: 'center',
    borderRadius: 9999,
    flexDirection: 'row',
    gap: primitives.spacingXs,
    height: 48,
    paddingHorizontal: primitives.spacingXl,
  },
  startText: { fontSize: primitives.typographyFontSizeMd, fontWeight: '600' },
});
