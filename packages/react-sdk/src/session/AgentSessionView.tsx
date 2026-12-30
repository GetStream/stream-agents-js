import type { AgentSessionState } from '@stream-io/stream-agents/chat';
import {
  type MessageListActions,
  sendSuggestion,
  type SuggestionItem,
  useAgentSessionView,
} from '@stream-io/stream-agents/react';
import { useState } from 'react';

import { MessageComposerState } from '../composer/MessageComposerState.js';
import { useStarters } from '../composer/useStarters.js';
import type { AIUIHost } from '../generative-ui/AIUIHost.js';
import { cx } from '../internal/utils.js';
import { type AgentSessionComponentFactory } from './component-factory/types.js';
import { ComponentFactoryProvider } from './component-factory/context.js';
import { useComponentFactory } from './component-factory/defaults.js';

export type AgentSessionViewProps = {
  /** The conversation it shows and writes in. */
  readonly state: AgentSessionState;
  /**
   * Shows the UI the agent writes for its replies in place of their text, with the renderers of
   * the formats it writes. Keep one host per conversation, for as long as it shows.
   */
  readonly ui?: AIUIHost | undefined;
  /**
   * Starters offered while the conversation and the composer are empty. Picking one puts what it
   * asks in the composer, with focus, to send as it is or change first.
   */
  readonly suggestions?: readonly SuggestionItem[] | undefined;
  /** Whether passive tool call rows show. Approvals and sign-ins show either way. True by default. */
  readonly showToolCalls?: boolean | undefined;
  /** What the person can do with the messages, such as `["regenerate", "rate", "edit"]`: none by default. */
  readonly actions?: MessageListActions | undefined;
  /**
   * The agent's turn to open the conversation at, rather than at its end: such as the one a voice
   * call's `waitingInChat` names, as `VoiceView`'s `onOpenChat` gives it. The list goes there once
   * for each turn, when its reply shows.
   */
  readonly revealTurnId?: string | undefined;
  /** The views to change. The rest are `DefaultAgentSessionComponentFactory`'s. */
  readonly componentFactory?: Partial<AgentSessionComponentFactory> | undefined;
  readonly className?: string | undefined;
};

const NO_STARTERS: readonly SuggestionItem[] = [];

const SessionBody = ({
  actions,
  className,
  revealTurnId,
  showToolCalls = true,
  state,
  suggestions = [],
  ui,
}: AgentSessionViewProps) => {
  const factory = useComponentFactory();
  // The composer's, which a starter picked is put in.
  const [composerState] = useState(() => new MessageComposerState());
  const {
    body: shows,
    connecting,
    connection,
    failure,
    hasMessages,
    isOffline,
    retry,
  } = useAgentSessionView(state);
  // Starters, while the conversation is empty: a pick goes into the composer.
  const starters = useStarters(
    composerState,
    hasMessages ? NO_STARTERS : suggestions,
  );
  // Whether the starters are open as a list, which the top bar can close. Starters that step aside
  // go back on their stack.
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  if (suggestionsOpen && starters.suggestions.length === 0) {
    setSuggestionsOpen(false);
  }
  const body = (() => {
    if (shows === 'failed' && connection.kind === 'failed') {
      return (
        <factory.ConnectionFailedView failed={connection} onRetry={retry} />
      );
    }
    const opens = shows === 'connecting';
    return (
      <>
        {!opens && isOffline && <factory.OfflineBanner onRetry={retry} />}
        {failure && (
          <factory.ConnectionFailedBanner failed={failure} onRetry={retry} />
        )}
        <div className="str-agents__session__content">
          {opens ? (
            <factory.ConnectingView />
          ) : (
            <factory.MessageList
              actions={actions}
              revealTurnId={revealTurnId}
              showToolCalls={showToolCalls}
              state={state}
              // The starters sit under the greeting, and their list unfolds below them.
              suggestionsView={
                starters.suggestions.length > 0 ? (
                  <factory.SuggestionsView
                    {...starters}
                    isExpanded={suggestionsOpen}
                    onExpandedChange={setSuggestionsOpen}
                    onSuggestionSend={(prompt) => {
                      setSuggestionsOpen(false);
                      sendSuggestion(state, composerState, prompt);
                    }}
                  />
                ) : undefined
              }
              ui={ui}
            />
          )}
          {connecting && (
            <div className="str-agents__session__overlay">
              <factory.ConnectingView />
            </div>
          )}
        </div>
        {/* Here while the session opens too: a question asked then is sent once it is ready. */}
        <factory.MessageComposer composerState={composerState} state={state} />
      </>
    );
  })();
  return (
    <div className={cx('str-agents', 'str-agents__session', className)}>
      <factory.TopBar
        closeSuggestions={() => setSuggestionsOpen(false)}
        hasMessages={hasMessages}
        suggestionsOpen={suggestionsOpen}
      />
      {body}
    </div>
  );
};

/**
 * A conversation with an agent, whole: its messages, the composer, and what shows while the
 * session opens, fails or is offline. The counterpart of iOS's `AgentSessionView`.
 *
 * ```tsx
 * const state = AgentSessionState.create(agent);
 * <AgentSessionView state={state} />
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
