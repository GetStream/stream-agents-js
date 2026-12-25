import type { AgentSessionState } from '@stream-io/stream-agents/chat';
import {
  type MessageListActions,
  type SuggestionItem,
  useAgentSessionView,
} from '@stream-io/stream-agents/react';
import { useState } from 'react';
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { MessageComposerState } from '../composer/MessageComposerState';
import { useStarters } from '../composer/useStarters';
import type { AIUIHost } from '../generative-ui/AIUIHost';
import { useBottomSafeArea } from '../internal/hooks/useBottomSafeArea';
import type { ReplyMarkdownOptions } from '../message/ReplyMarkdown';
import {
  keyboardOverlapOf,
  useKeyboardFrame,
} from './chat-list/useKeyboardOverlap';
import { type AgentSessionComponentFactory } from './component-factory/types';
import { ComponentFactoryProvider } from './component-factory/context';
import { useComponentFactory } from './component-factory/defaults';

export type AgentSessionViewProps = {
  /** The conversation it shows and writes in. */
  readonly state: AgentSessionState;
  /**
   * Shows the UI the agent writes for its replies in place of their text, with the renderers of
   * the formats it writes. Keep one host per conversation, for as long as it shows.
   */
  readonly ui?: AIUIHost | undefined;
  /**
   * Starters offered under the greeting while the conversation is empty, as a stack of cards that
   * opens into a list of them all. Picking one, or its button, puts what it asks in the composer, to
   * send or change, and raises the keyboard. They step aside while the composer holds
   * something, and come back once it is empty again.
   */
  readonly suggestions?: readonly SuggestionItem[] | undefined;
  /** Whether passive tool call rows show. Approvals and sign-ins show either way. True by default. */
  readonly showToolCalls?: boolean | undefined;
  /** What the person can do with the messages, such as `["regenerate", "rate", "edit"]`: none by default. */
  readonly actions?: MessageListActions | undefined;
  /** How replies show their Markdown, such as what a link pressed opens. */
  readonly markdown?: ReplyMarkdownOptions | undefined;
  /** The views to change. The rest are `DefaultAgentSessionComponentFactory`'s. */
  readonly componentFactory?: Partial<AgentSessionComponentFactory> | undefined;
  readonly style?: StyleProp<ViewStyle> | undefined;
};

const NO_SUGGESTIONS: readonly SuggestionItem[] = [];

/** The `ConnectingView` over a conversation, in the room the composer and the keyboard leave. */
const ConnectingOverlay = ({ bottomInset }: { bottomInset: number }) => {
  const { ConnectingView } = useComponentFactory();
  const keyboard = useKeyboardFrame();
  const offset = useBottomSafeArea();
  const lift = useAnimatedStyle(() => ({
    paddingBottom: bottomInset + keyboardOverlapOf(keyboard.value, offset),
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, lift]}
      testID="ai-session-connecting"
    >
      <ConnectingView />
    </Animated.View>
  );
};

const SessionBody = ({
  actions,
  markdown,
  showToolCalls = true,
  state,
  style,
  suggestions = NO_SUGGESTIONS,
  ui,
}: AgentSessionViewProps) => {
  const factory = useComponentFactory();
  // One composer for the list and the composer: editing a question fills it, as does a starter.
  const [composerState] = useState(() => new MessageComposerState());
  const starters = useStarters(composerState, suggestions);
  const [composerHeight, setComposerHeight] = useState(0);
  const {
    body: shows,
    connecting,
    connection,
    failure,
    hasMessages,
    isOffline,
    retry,
  } = useAgentSessionView(state);
  const body = (() => {
    if (shows === 'connecting') {
      return <factory.ConnectingView />;
    }
    if (shows === 'failed' && connection.kind === 'failed') {
      return (
        <factory.ConnectionFailedView failed={connection} onRetry={retry} />
      );
    }
    return (
      <>
        {isOffline ? <factory.OfflineBanner onRetry={retry} /> : null}
        {failure ? (
          <factory.ConnectionFailedBanner failed={failure} onRetry={retry} />
        ) : null}
        <View style={styles.content}>
          <factory.MessageList
            actions={actions}
            bottomInset={composerHeight}
            composerState={composerState}
            markdown={markdown}
            showToolCalls={showToolCalls}
            state={state}
            suggestionsView={
              suggestions.length > 0 ? (
                <factory.SuggestionsView {...starters} />
              ) : undefined
            }
            ui={ui}
          />
          {connecting ? (
            <ConnectingOverlay bottomInset={composerHeight} />
          ) : null}
          <View
            onLayout={(event) =>
              setComposerHeight(event.nativeEvent.layout.height)
            }
            pointerEvents="box-none"
            style={styles.composer}
          >
            <factory.MessageComposer
              composerState={composerState}
              state={state}
            />
          </View>
        </View>
      </>
    );
  })();
  return (
    <View style={[styles.session, style]} testID="ai-session">
      <factory.TopBar hasMessages={hasMessages} />
      {body}
    </View>
  );
};

/**
 * A conversation with an agent, whole: its messages, the composer, and what shows while the
 * session opens, fails or is offline. The counterpart of iOS's `AgentSessionView`. It needs
 * react-native-keyboard-controller's `KeyboardProvider` above it: the list makes room for the
 * keyboard, and the composer rides it.
 *
 * ```tsx
 * const state = useAgentSessionState(agent);
 * return state ? <AgentSessionView state={state} /> : null;
 * ```
 */
export const AgentSessionView = ({
  componentFactory,
  ...props
}: AgentSessionViewProps) => {
  // A new state owns a fresh draft, dictation flow and row caches, including
  // for previews and conversations that have no server id yet.
  const [view, setView] = useState({ state: props.state, key: 0 });
  if (view.state !== props.state) {
    setView({ state: props.state, key: view.key + 1 });
  }
  return (
    <ComponentFactoryProvider componentFactory={componentFactory}>
      <SessionBody key={view.key} {...props} />
    </ComponentFactoryProvider>
  );
};

const styles = StyleSheet.create({
  composer: { bottom: 0, end: 0, position: 'absolute', start: 0 },
  content: { flex: 1 },
  session: { flex: 1 },
});
