import {
  IconCamera,
  IconCameraOff,
  IconChatFill,
  IconHangUp,
  IconMicrophone,
  IconMicrophoneOffSolid,
  IconMicrophoneSolid,
} from '../icons.js';
import { useId } from 'react';
import { cx } from '../internal/utils.js';
import { useAgentTranslation } from '../i18n/index.js';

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
  /** Whether the camera can be turned on yet: once on the call. As `canMute` by default. */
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
  readonly className?: string | undefined;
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
  canUseCamera = canMute,
  chatBadge = 0,
  className,
  failed,
  isActive,
  isCameraEnabled = false,
  isMuted,
  onHangUp,
  onOpenChat,
  onStart,
  onToggleCamera,
  onToggleMute,
}: VoiceControlsProps) => {
  const { t } = useAgentTranslation();
  const chatButton = onOpenChat && (
    <ChatButton
      badge={chatBadge}
      disabled={isActive && !canOpenChat}
      onOpen={onOpenChat}
    />
  );
  if (!isActive) {
    return (
      <div className={cx('str-agents__voice-controls', className)}>
        <button
          aria-label={
            failed
              ? t('voice.retryCall.accessibilityLabel', 'Retry voice call')
              : t('voice.startCall.accessibilityLabel', 'Start voice call')
          }
          className="str-agents__button str-agents__button--primary str-agents__voice-controls__start"
          disabled={!canStart}
          onClick={onStart}
          type="button"
        >
          <IconMicrophone />
          {failed
            ? t('common.retry.label', 'Retry')
            : t('voice.talk.label', 'Talk')}
        </button>
        {chatButton}
      </div>
    );
  }
  const muteLabel = isMuted
    ? t('voice.unmute.accessibilityLabel', 'Unmute microphone')
    : t('voice.mute.accessibilityLabel', 'Mute microphone');
  return (
    <div className={cx('str-agents__voice-controls', className)}>
      <button
        aria-label={muteLabel}
        aria-pressed={isMuted}
        className="str-agents__voice-controls__button"
        disabled={!canMute}
        onClick={onToggleMute}
        title={muteLabel}
        type="button"
      >
        {isMuted ? <IconMicrophoneOffSolid /> : <IconMicrophoneSolid />}
      </button>
      {onToggleCamera && (
        <CameraButton
          canToggle={canUseCamera}
          isCameraEnabled={isCameraEnabled}
          onToggle={onToggleCamera}
        />
      )}
      {chatButton}
      <button
        aria-label={t('voice.hangUp.accessibilityLabel', 'Hang up')}
        className="str-agents__voice-controls__button str-agents__voice-controls__button--hang-up"
        onClick={onHangUp}
        title={t('voice.hangUp.accessibilityLabel', 'Hang up')}
        type="button"
      >
        <IconHangUp />
      </button>
    </div>
  );
};

const CameraButton = ({
  canToggle,
  isCameraEnabled,
  onToggle,
}: {
  readonly canToggle: boolean;
  readonly isCameraEnabled: boolean;
  readonly onToggle: () => void;
}) => {
  const { t } = useAgentTranslation();
  const label = isCameraEnabled
    ? t('voice.cameraOff.accessibilityLabel', 'Turn camera off')
    : t('voice.cameraOn.accessibilityLabel', 'Turn camera on');
  return (
    <button
      aria-label={label}
      aria-pressed={isCameraEnabled}
      className="str-agents__voice-controls__button str-agents__voice-controls__button--camera"
      disabled={!canToggle}
      onClick={onToggle}
      title={label}
      type="button"
    >
      {isCameraEnabled ? <IconCamera /> : <IconCameraOff />}
    </button>
  );
};

const ChatButton = ({
  badge,
  disabled,
  onOpen,
}: {
  readonly badge: number;
  readonly disabled: boolean;
  readonly onOpen: () => void;
}) => {
  const { t } = useAgentTranslation();
  const badgeId = useId();
  const label = t('voice.openChat.accessibilityLabel', 'Open chat');
  return (
    <button
      {...(badge > 0 ? { 'aria-describedby': badgeId } : {})}
      aria-label={label}
      className="str-agents__voice-controls__button str-agents__voice-controls__button--chat"
      disabled={disabled}
      onClick={onOpen}
      title={label}
      type="button"
    >
      <IconChatFill />
      {badge > 0 && (
        <span className="str-agents__voice-controls__badge" id={badgeId}>
          {badge}
        </span>
      )}
    </button>
  );
};
