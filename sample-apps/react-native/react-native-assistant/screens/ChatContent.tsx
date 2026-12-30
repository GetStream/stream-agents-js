import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
  useReducedMotion,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { AgentSessionStateValue } from '@stream-io/stream-agents/chat';
import { useStateStore } from '@stream-io/stream-agents/react';
import {
  type AgentSessionComponentFactory,
  AgentSessionView,
  AIReplyActionsView,
  aiUIActionJSON,
  AIUIHost,
  isAnswering,
  MessageComposer,
  type MessageComposerProps,
  type MessageListActions,
  thinkHarderChatOption,
  useAgentTranslation,
} from '@stream-io/stream-agents-react-native';
import { createA2UIRenderer } from '@stream-io/stream-agents-react-native/a2ui';
import { useDrawerStatus } from 'expo-router/drawer';

import type { Conversation } from '../agent/conversation';
import { useSuggestions } from '../components/Starters';
import { AnsweringContext, tripComponents } from '../components/TripComponents';
import { useVoiceMode, VoiceMode, VoiceModeBar } from '../components/VoiceMode';
import { useAppContext } from '../contexts/AppContext';

const Composer = (props: MessageComposerProps) => {
  const { composerState, state } = props;
  const { startsWriting } = useAppContext();
  const { startCall } = useVoiceMode();
  const { t } = useAgentTranslation();
  const chatOptions = useMemo(() => [thinkHarderChatOption(t)], [t]);

  // Once the drawer it was asked for in has closed, which hides the keyboard.
  const drawer = useDrawerStatus();
  const takesFocus = useRef(startsWriting);
  useEffect(() => {
    if (!takesFocus.current || drawer !== 'closed') return;
    const frame = requestAnimationFrame(() => {
      takesFocus.current = false;
      composerState?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [composerState, drawer]);

  // A new conversation opens its session while its first question is written, as that can take
  // seconds. One never asked anything is deleted once it is left.
  useEffect(
    () =>
      composerState?.subscribe(() => {
        const { connection } = state.state.getLatestValue();
        if (connection.kind === 'idle' && composerState.getSnapshot().text) {
          state.open();
        }
      }),
    [composerState, state],
  );

  return (
    <MessageComposer
      {...props}
      chatOptions={chatOptions}
      onStartVoice={startCall}
    />
  );
};

const EmptyState = () => (
  <View pointerEvents="none">
    <Text style={styles.emptyText}>What can I help with ?</Text>
  </View>
);

// Any reply can be written again and any question edited: the router keeps the earlier versions,
// and a ‹ i/n › switcher under each shows them. Replies can be rated, copied and shared.
const ACTIONS: MessageListActions = ['regenerate', 'rate', 'edit'];

const COMPONENTS: Partial<AgentSessionComponentFactory> = {
  EmptyView: EmptyState,
  MessageComposer: Composer,
  ReplyActions: AIReplyActionsView,
  TopBar: VoiceModeBar,
};

const answeringSelector = ({ status }: AgentSessionStateValue) => ({
  answering: isAnswering(status),
});

/** The open conversation, as its `AgentSessionState` has it. */
const OpenConversation = ({ conversation }: { conversation: Conversation }) => {
  const { state } = conversation;
  const suggestions = useSuggestions();

  // The UI the agent writes for its replies, in A2UI, with the trip planner's own components. One
  // host per conversation, for as long as it shows, so what a reply's UI holds survives scrolling.
  // What the person does in it goes to the agent as their next message.
  const [ui] = useState(
    () =>
      new AIUIHost({
        components: tripComponents,
        renderers: [createA2UIRenderer()],
        send: (action) => {
          if (isAnswering(state.state.getLatestValue().status)) {
            throw new Error('The agent is still answering');
          }
          state.createResponse(action.label, {
            uiAction: aiUIActionJSON(action),
          });
        },
        // What the person did didn't reach the agent, so they can do it again.
        onError: (error) =>
          Alert.alert(
            "Couldn't send that",
            error instanceof Error ? error.message : String(error),
          ),
      }),
  );
  const { answering } = useStateStore(state.state, answeringSelector);

  return (
    <AnsweringContext.Provider value={answering}>
      <VoiceMode conversation={conversation}>
        <AgentSessionView
          actions={ACTIONS}
          componentFactory={COMPONENTS}
          state={state}
          suggestions={suggestions}
          ui={ui}
        />
      </VoiceMode>
    </AnsweringContext.Provider>
  );
};

export const ChatContent = () => {
  const { conversation, failure } = useAppContext();
  const { bottom } = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();

  if (!conversation) {
    return (
      <View style={styles.emptyContainer}>
        {failure ? (
          <Text style={styles.failureText}>{failure}</Text>
        ) : (
          <ActivityIndicator />
        )}
      </View>
    );
  }

  return (
    <Animated.View
      key={conversation.key}
      style={[styles.wrapper, { paddingBottom: bottom }]}
      entering={reduceMotion ? undefined : FadeIn.duration(200)}
      exiting={reduceMotion ? undefined : FadeOut.duration(200)}
    >
      <OpenConversation conversation={conversation} />
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  wrapper: { flex: 1, backgroundColor: '#fcfcfc' },
  emptyContainer: {
    flex: 1,
    width: '100%',
    backgroundColor: 'transparent',
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyText: { fontSize: 24, fontWeight: 'bold' },
  failureText: {
    color: '#B00020',
    fontSize: 15,
    paddingHorizontal: 24,
    textAlign: 'center',
  },
});
