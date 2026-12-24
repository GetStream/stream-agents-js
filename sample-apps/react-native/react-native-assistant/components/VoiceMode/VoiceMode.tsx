import {
  createContext,
  type PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  VoiceState,
  type VoiceStateValue,
} from '@stream-io/stream-agents/voice';
import {
  VoiceIndicator,
  type VoiceIndicatorProps,
  VoiceView,
  type VoiceViewFactory,
} from '@stream-io/stream-agents-react-native/voice';

import type { Conversation } from '../../agent/conversation';
import { useLiveUITurn, VoiceLiveUI } from './VoiceLiveUI';

/** The colors the glow takes while the person is talking. The agent's are the theme's. */
const PERSON_COLORS = ['#ff2626'];

/** Where the call is, for a subscription. */
const callShown = ({ isActive, isCallJoined, phase }: VoiceStateValue) => ({
  isActive,
  isCallJoined,
  phase,
});

/**
 * Talking to the agent, full screen, over the conversation that was open.
 *
 * Voice is started on the conversation's own session, so the agent joins its call with
 * everything said so far, and what is said on the call is written into the same channel: the
 * chat shows it once voice mode is closed. The session's socket stays open the whole time and
 * runs the phone's tools, and a tool that asks first asks here, on a card over the call. Stream's
 * `VoiceView` shows the conversation's `VoiceState`: the agent, the captions and what failed.
 */
const VoiceModeScreen = ({
  conversation,
  onClose,
}: {
  conversation: Conversation;
  onClose: () => void;
}) => {
  const { bottom, top } = useSafeAreaInsets();
  const [voice] = useState(() => VoiceState.forSession(conversation.state));
  const views = useMemo<Partial<VoiceViewFactory>>(
    () => ({
      Indicator: (props: VoiceIndicatorProps) => (
        <Stage conversation={conversation} {...props} />
      ),
      TopBar: () => <BackToChat onPress={onClose} />,
    }),
    [conversation, onClose],
  );

  useEffect(() => {
    // Over by itself, as when voice stops on another device or the agent leaves the call: back
    // to the chat. A call that could not be joined stays, saying why.
    let wasJoined = false;
    return voice.state.subscribeWithSelector(
      callShown,
      ({ isActive, isCallJoined, phase }) => {
        if (isCallJoined) wasJoined = true;
        if (wasJoined && !isActive && phase.kind !== 'failed') onClose();
      },
    );
  }, [onClose, voice]);

  // Closed any other way, such as by Android's back button: the call is hung up too.
  useEffect(() => () => voice.hangUp(), [voice]);

  return (
    <View style={[styles.screen, { paddingBottom: bottom, paddingTop: top }]}>
      <VoiceView
        autoStart
        camera
        listeningColors={PERSON_COLORS}
        onHangUp={onClose}
        viewFactory={views}
        voice={voice}
      />
    </View>
  );
};

/** The glow, and under it what the agent shows while it talks: the glow makes room for it. */
const Stage = ({
  conversation,
  ...props
}: VoiceIndicatorProps & { conversation: Conversation }) => {
  const live = useLiveUITurn(conversation);
  return (
    <View style={styles.stage}>
      <View style={live ? styles.smallGlow : styles.glow}>
        <VoiceIndicator {...props} />
      </View>
      {live ? <VoiceLiveUI session={live.session} turn={live.turn} /> : null}
    </View>
  );
};

/** The way back to the chat, over the call, which hangs up. */
const BackToChat = ({ onPress }: { onPress: () => void }) => (
  <View style={styles.topBar}>
    <Pressable
      accessibilityLabel="Back to chat"
      accessibilityRole="button"
      hitSlop={12}
      onPress={onPress}
      style={({ pressed }) => [styles.close, pressed && styles.pressed]}
    >
      <Text style={styles.closeText}>✕</Text>
    </Pressable>
  </View>
);

const OpenVoiceModeContext = createContext<() => void>(() => {});

/** Opens voice mode on the conversation of the `VoiceMode` above. */
export const useOpenVoiceMode = () => useContext(OpenVoiceModeContext);

/**
 * Voice mode on `conversation`, over the chat in it. It stays open whatever the chat shows, such as
 * a session that failed, which takes the composer and its voice button off the screen.
 */
export const VoiceMode = ({
  children,
  conversation,
}: PropsWithChildren<{ conversation: Conversation }>) => {
  const [isOpen, setIsOpen] = useState(false);
  const open = useCallback(() => setIsOpen(true), []);
  const close = useCallback(() => setIsOpen(false), []);

  return (
    <OpenVoiceModeContext.Provider value={open}>
      {children}
      <Modal animationType="slide" onRequestClose={close} visible={isOpen}>
        {isOpen ? (
          <VoiceModeScreen conversation={conversation} onClose={close} />
        ) : null}
      </Modal>
    </OpenVoiceModeContext.Provider>
  );
};

const styles = StyleSheet.create({
  close: {
    alignItems: 'center',
    backgroundColor: '#f2f2f2',
    borderRadius: 22,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  closeText: { color: '#000000', fontSize: 18, fontWeight: '600' },
  glow: { alignItems: 'center', alignSelf: 'stretch' },
  pressed: { opacity: 0.7 },
  screen: { backgroundColor: '#ffffff', flex: 1 },
  smallGlow: { alignItems: 'center', width: 220 },
  stage: { alignItems: 'center', alignSelf: 'stretch', gap: 8 },
  topBar: { alignItems: 'flex-end', paddingHorizontal: 16, paddingTop: 8 },
});
