import type { ComponentType } from 'react';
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
  ChatFillLargeIcon,
  MicrophoneFillLargeIcon,
  MicrophoneOffFillIcon,
  PhoneDownLargeIcon,
} from '../internal/icons/CallIcons';
import { CameraIcon, CameraOffIcon, MicrophoneIcon } from './icons';

export type VoiceControlsProps = {
  /** Whether this device is on the call, or joining it. */
  readonly isActive: boolean;
  /** Whether joining failed, so starting again is retrying. */
  readonly failed: boolean;
  readonly isMuted: boolean;
  /** Whether the microphone can be muted: from when the call is started. */
  readonly canMute: boolean;
  /** Whether the call can be started: not once its session has ended. True by default. */
  readonly canStart?: boolean | undefined;
  /** Joins the call. */
  readonly onStart: () => void;
  readonly onToggleMute: () => void;
  /** Whether the camera can be turned on yet: once on the call. True by default. */
  readonly canUseCamera?: boolean | undefined;
  /** Whether this device's camera is on, or coming on, for the agent to look through. */
  readonly isCameraEnabled?: boolean | undefined;
  /**
   * Turns the camera on or off. The camera button shows only when this is given, beside mute,
   * on the call.
   */
  readonly onToggleCamera?: (() => void) | undefined;
  /** Opens the chat over the call, which goes on. The chat button shows only when this is given. */
  readonly onOpenChat?: (() => void) | undefined;
  /** Whether the chat can be opened yet: once joined. With no call it always can. True by default. */
  readonly canOpenChat?: boolean | undefined;
  /** How much waits in the chat, on the chat button. None by default. */
  readonly chatBadge?: number | undefined;
  /** Leaves the call. */
  readonly onHangUp: () => void;
  readonly style?: ViewStyle | undefined;
};

const CallButton = ({
  background,
  badge = 0,
  color,
  disabled = false,
  Icon,
  label,
  onPress,
  selected,
}: {
  readonly background: string;
  readonly badge?: number;
  readonly color: string;
  readonly disabled?: boolean;
  readonly Icon: ComponentType<{ color: string; size?: number }>;
  readonly label: string;
  readonly onPress: () => void;
  readonly selected?: boolean;
}) => {
  const { colors, voice } = useAgentTheme();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{
        disabled,
        ...(selected === undefined ? {} : { selected }),
      }}
      {...(badge > 0 ? { accessibilityValue: { text: String(badge) } } : {})}
      disabled={disabled}
      onPress={onPress}
    >
      {({ pressed }) => (
        <>
          <View
            style={[
              styles.button,
              {
                backgroundColor: disabled
                  ? colors.backgroundUtilityDisabled
                  : background,
              },
              voice?.button,
            ]}
          >
            {pressed ? (
              <View
                style={[
                  StyleSheet.absoluteFill,
                  { backgroundColor: colors.backgroundUtilityPressed },
                ]}
              />
            ) : null}
            <Icon color={disabled ? colors.textDisabled : color} size={32} />
          </View>
          {badge > 0 ? (
            <View
              style={[
                styles.badge,
                {
                  backgroundColor: colors.badgeBgPrimary,
                  borderColor: colors.badgeBorder,
                },
                voice?.badge,
              ]}
            >
              <Text
                allowFontScaling={false}
                style={[
                  styles.badgeText,
                  { color: colors.badgeTextOnAccent },
                  voice?.badgeText,
                ]}
              >
                {badge}
              </Text>
            </View>
          ) : null}
        </>
      )}
    </Pressable>
  );
};

/**
 * The call's buttons: a button that starts it, or retries it once joining failed, and, on the
 * call, mute, the camera when `onToggleCamera` is given, the chat when `onOpenChat` is, and hang
 * up. The counterpart of iOS's `VoiceControls`.
 */
export const VoiceControls = ({
  canMute,
  canOpenChat = true,
  canStart = true,
  canUseCamera = true,
  chatBadge = 0,
  failed,
  isActive,
  isCameraEnabled = false,
  isMuted,
  onHangUp,
  onOpenChat,
  onStart,
  onToggleCamera,
  onToggleMute,
  style,
}: VoiceControlsProps) => {
  const { t } = useAgentTranslation();
  const { colors, voice } = useAgentTheme();

  const chatButton = onOpenChat ? (
    <CallButton
      background={colors.buttonSecondaryBg}
      badge={chatBadge}
      color={colors.buttonSecondaryTextOnAccent}
      disabled={isActive && !canOpenChat}
      Icon={ChatFillLargeIcon}
      label={t('voice.openChat.accessibilityLabel', 'Open chat')}
      onPress={onOpenChat}
    />
  ) : null;

  if (!isActive) {
    return (
      <View style={[styles.row, voice?.controls, style]}>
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
        {chatButton}
      </View>
    );
  }

  return (
    <View style={[styles.row, voice?.controls, style]}>
      <CallButton
        background={
          isMuted ? colors.backgroundCoreInverse : colors.buttonSecondaryBg
        }
        color={
          isMuted ? colors.textOnInverse : colors.buttonSecondaryTextOnAccent
        }
        disabled={!canMute}
        Icon={isMuted ? MicrophoneOffFillIcon : MicrophoneFillLargeIcon}
        label={
          isMuted
            ? t('voice.unmute.accessibilityLabel', 'Unmute microphone')
            : t('voice.mute.accessibilityLabel', 'Mute microphone')
        }
        onPress={onToggleMute}
        selected={isMuted}
      />
      {onToggleCamera ? (
        <CallButton
          background={
            isCameraEnabled
              ? colors.backgroundCoreInverse
              : colors.buttonSecondaryBg
          }
          color={
            isCameraEnabled
              ? colors.textOnInverse
              : colors.buttonSecondaryTextOnAccent
          }
          disabled={!canUseCamera}
          Icon={isCameraEnabled ? CameraIcon : CameraOffIcon}
          label={
            isCameraEnabled
              ? t('voice.cameraOff.accessibilityLabel', 'Turn camera off')
              : t('voice.cameraOn.accessibilityLabel', 'Turn camera on')
          }
          onPress={onToggleCamera}
          selected={isCameraEnabled}
        />
      ) : null}
      {chatButton}
      <CallButton
        background={colors.buttonDestructiveBg}
        color={colors.buttonDestructiveTextOnAccent}
        Icon={PhoneDownLargeIcon}
        label={t('voice.hangUp.accessibilityLabel', 'Hang up')}
        onPress={onHangUp}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 2,
    end: -4,
    height: 24,
    justifyContent: 'center',
    minWidth: 24,
    paddingHorizontal: 2,
    position: 'absolute',
    top: -4,
  },
  badgeText: {
    fontSize: primitives.typographyFontSizeSm,
    fontWeight: '700',
    lineHeight: 14,
  },
  button: {
    alignItems: 'center',
    borderRadius: 32,
    height: 64,
    justifyContent: 'center',
    overflow: 'hidden',
    width: 64,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: primitives.spacingXl,
    justifyContent: 'center',
    minHeight: 96,
    padding: primitives.spacingMd,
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
