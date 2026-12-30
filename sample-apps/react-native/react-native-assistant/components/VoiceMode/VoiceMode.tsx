import {
  createContext,
  type PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { VoiceState } from '@stream-io/stream-agents/voice';
import {
  useVoicePermission,
  VoiceCallBar,
  VoiceView,
} from '@stream-io/stream-agents-react-native/voice';

import type { Conversation } from '../../agent/conversation';

type VoiceModeValue = {
  /** Whether the call's screen covers the chat. */
  readonly isScreenOpen: boolean;
  /** Starts a call, asking for the microphone first. */
  readonly startCall: () => void;
  /** Shows the screen of the call under way. */
  readonly openScreen: () => void;
  readonly voice: VoiceState;
};

const VoiceModeContext = createContext<VoiceModeValue | undefined>(undefined);

/** Voice mode on the conversation of the `VoiceMode` above. */
export const useVoiceMode = () => {
  const value = useContext(VoiceModeContext);
  if (!value) throw new Error('useVoiceMode needs a VoiceMode above it');
  return value;
};

/** The call over the chat, once the person opened the chat from the call's screen. */
export const VoiceModeBar = () => {
  const { isScreenOpen, openScreen, voice } = useVoiceMode();
  return (
    <VoiceCallBar
      isVisible={!isScreenOpen}
      onOpenCall={openScreen}
      style={styles.bar}
      voice={voice}
    />
  );
};

/**
 * Talking to the agent on `conversation`, over the chat in it.
 *
 * Voice is started on the conversation's own session, so the agent joins its call with
 * everything said so far, and what is said on the call is written into the same channel. The
 * call's screen can be closed for the chat and opened again, and the call goes on meanwhile.
 */
export const VoiceMode = ({
  children,
  conversation,
}: PropsWithChildren<{ conversation: Conversation }>) => {
  const [voice] = useState(() => VoiceState.forSession(conversation.state));
  const [isScreenOpen, setIsScreenOpen] = useState(false);
  const { bottom, top } = useSafeAreaInsets();
  const { dialog, ensure } = useVoicePermission();

  const openScreen = useCallback(() => setIsScreenOpen(true), []);
  const closeScreen = useCallback(() => setIsScreenOpen(false), []);
  const startCall = useCallback(() => {
    void ensure().then((goOn) => {
      if (goOn) openScreen();
    });
  }, [ensure, openScreen]);

  // Another conversation is opened: the call was on this one.
  useEffect(() => () => voice.hangUp(), [voice]);

  // Android's back button goes to the chat, as its button does, once there is a call to go on.
  const goBack = () => {
    if (voice.state.getLatestValue().isCallJoined) {
      voice.markChatSeen();
    } else {
      voice.hangUp();
    }
    closeScreen();
  };

  const value = useMemo(
    () => ({ isScreenOpen, openScreen, startCall, voice }),
    [isScreenOpen, openScreen, startCall, voice],
  );

  return (
    <VoiceModeContext.Provider value={value}>
      {children}
      {dialog}
      <Modal
        animationType="slide"
        onRequestClose={goBack}
        visible={isScreenOpen}
      >
        <View
          style={[styles.screen, { paddingBottom: bottom, paddingTop: top }]}
        >
          <VoiceView
            autoStart
            camera
            onClose={closeScreen}
            onOpenChat={closeScreen}
            voice={voice}
          />
        </View>
      </Modal>
    </VoiceModeContext.Provider>
  );
};

const styles = StyleSheet.create({
  bar: { marginTop: 8 },
  screen: { backgroundColor: '#ffffff', flex: 1 },
});
