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
   * Starters offered while the conversation and the composer are empty, and the person isn't
   * dictating. Picking one puts what it asks in the composer, with focus, to send as it is or
   * change first.
   */
  readonly suggestions?: readonly SuggestionItem[] | undefined;
  /** Whether passive tool call rows show. Approvals and sign-ins show either way. True by default. */
  readonly showToolCalls?: boolean | undefined;
  /** What the person can do with the messages, such as `["regenerate", "rate", "edit"]`: none by default. */
  readonly actions?: MessageListActions | undefined;
  /** The views to change. The rest are `DefaultAgentSessionComponentFactory`'s. */
  readonly componentFactory?: Partial<AgentSessionComponentFactory> | undefined;
  readonly className?: string | undefined;
};

const NO_STARTERS: readonly SuggestionItem[] = [];

const SessionBody = ({
  actions,
  className,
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
    hasMessages,
    isOffline,
    retry,
  } = useAgentSessionView(state);
  // Starters, while the conversation is empty: a pick goes into the composer. (Dictation puts
  // them away too, in the stylesheet: it is the composer's own.)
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
    if (shows === 'connecting') {
      return <factory.ConnectingView />;
    }
    if (connection.kind === 'failed') {
      return (
        <factory.ConnectionFailedView failed={connection} onRetry={retry} />
      );
    }
    return (
      <>
        {isOffline && <factory.OfflineBanner onRetry={retry} />}
        <div className="str-agents__session__content">
          <factory.MessageList
            actions={actions}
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
                  opens="down"
                />
              ) : undefined
            }
            ui={ui}
          />
          {connecting && (
            <div className="str-agents__session__overlay">
              <factory.ConnectingView />
            </div>
          )}
        </div>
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
