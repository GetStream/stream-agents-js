import {
  type ReactElement,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Modal, Platform, StyleSheet, Text } from 'react-native';

import { useAgentTranslation } from '../i18n';
import { Dialog, DialogButton, dialogDescription } from '../internal/Dialog';
import { MicrophoneLargeIcon } from '../internal/icons/CallIcons';
import { useAgentTheme } from '../theme/context';
import { askForMicrophone, isMicrophoneUndecided } from './callAudio';

export type VoicePermission = {
  /**
   * Asks for the microphone before a call, where it was not decided yet: the dialog says what it
   * is for, and its Continue shows the system's question. Resolves whether to go on to the call:
   * `false` once the person said no. A microphone refused earlier goes on, and `VoiceView` then
   * says that the call needs it.
   */
  readonly ensure: () => Promise<boolean>;
  /** The dialog. Render it over the chat. */
  readonly dialog: ReactElement;
};

/**
 * Asks for the microphone over the chat, before the call's screen opens.
 *
 * ```tsx
 * const { dialog, ensure } = useVoicePermission();
 * const startVoice = async () => {
 *   if (await ensure()) setCallShown(true);
 * };
 * ```
 */
export const useVoicePermission = ({
  title,
}: {
  /** Who the person is about to talk to. "Assistant" by default. */
  readonly title?: string | undefined;
} = {}): VoicePermission => {
  const { t } = useAgentTranslation();
  const { colors, voice } = useAgentTheme();
  const [isShown, setIsShown] = useState(false);
  const isBusy = useRef(false);
  const answer = useRef<((allowed: boolean) => void) | undefined>(undefined);
  const allowed = useRef(false);

  const finish = useCallback(() => {
    isBusy.current = false;
    answer.current?.(allowed.current);
    answer.current = undefined;
  }, []);
  useEffect(
    () => () => {
      allowed.current = false;
      finish();
    },
    [finish],
  );

  const ensure = useCallback(async () => {
    if (isBusy.current) return false;
    isBusy.current = true;
    const undecided = await isMicrophoneUndecided().catch(() => false);
    if (!undecided) {
      isBusy.current = false;
      return true;
    }
    return new Promise<boolean>((resolve) => {
      allowed.current = false;
      answer.current = resolve;
      setIsShown(true);
    });
  }, []);

  const close = (isAllowed: boolean) => {
    allowed.current = isAllowed;
    setIsShown(false);
    // iOS presents nothing over a modal still going away: `onDismiss` goes on there.
    if (Platform.OS !== 'ios') finish();
  };
  const isAsking = useRef(false);
  const ask = async () => {
    if (isAsking.current) return;
    isAsking.current = true;
    const isAllowed = await askForMicrophone().catch(() => false);
    isAsking.current = false;
    close(isAllowed);
  };

  const dialog = (
    <Modal
      animationType="fade"
      navigationBarTranslucent
      onDismiss={finish}
      onRequestClose={() => close(false)}
      statusBarTranslucent
      transparent
      visible={isShown}
    >
      <Dialog
        actions={
          <DialogButton
            kind="primary"
            label={t('voice.permission.continue.label', 'Continue')}
            look={voice}
            onPress={() => void ask()}
          />
        }
        backdropTestID="ai-voice-permission-backdrop"
        cancelLabel={t('voice.permission.notNow.label', 'Not now')}
        icon={<MicrophoneLargeIcon color={colors.textTertiary} />}
        look={voice}
        onCancel={() => close(false)}
        style={styles.dialog}
        title={t('voice.permission.title', 'Talk to {{ name }}', {
          name: title ?? t('voice.call.assistant.title', 'Assistant'),
        })}
      >
        <Text
          style={[
            dialogDescription,
            { color: colors.textSecondary },
            voice?.dialogDescription,
          ]}
        >
          {t(
            'voice.permission.description',
            'Allow microphone access so the agent can hear you. Audio is only used during the call.',
          )}
        </Text>
      </Dialog>
    </Modal>
  );
  return { dialog, ensure };
};

const styles = StyleSheet.create({
  dialog: {
    boxShadow: '0 20px 32px rgba(0, 0, 0, 0.14), 0 6px 12px rgba(0, 0, 0, 0.1)',
  },
});
