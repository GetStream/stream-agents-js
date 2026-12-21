import { useStateStore } from '@stream-io/state-store/react-bindings';

import type { AgentSessionState } from '../../agent-session/state.js';
import type { AgentSessionStateValue } from '../../agent-session/types.js';
import type { MessageComposerState } from '../composer/state.js';

const sessionShown = ({
  connection,
  hasMessages,
  isOffline,
}: AgentSessionStateValue) => ({
  connection,
  hasMessages,
  isOffline,
});

/** What a whole conversation's view shows, and what its buttons do. */
export type AgentSessionView = ReturnType<typeof sessionShown> & {
  /**
   * What fills the view: the session opening with nothing to show yet, the session that could not
   * open, or the conversation, with the composer.
   */
  readonly body: 'connecting' | 'failed' | 'conversation';
  /** Whether the session is opening, over a conversation that already shows. */
  readonly connecting: boolean;
  /** Tries the session again after it failed or went offline. */
  readonly retry: () => void;
};

/** What `AgentSessionView` decides for `state`, whatever the platform draws: which body shows. */
export function useAgentSessionView(
  state: AgentSessionState,
): AgentSessionView {
  const shown = useStateStore(state.state, sessionShown);
  const connecting = shown.connection.kind === 'connecting';
  return {
    ...shown,
    body:
      connecting && !shown.hasMessages
        ? 'connecting'
        : shown.connection.kind === 'failed'
          ? 'failed'
          : 'conversation',
    connecting,
    retry: () => state.retry(),
  };
}

/**
 * Asks a starter's prompt at once, as a card's `actionTitle` button does: with the reasoning effort
 * of the way to ask picked in `composerState`.
 */
export const sendSuggestion = (
  state: AgentSessionState,
  composerState: MessageComposerState<{ id: string }>,
  prompt: string,
): void => {
  state.createResponse(prompt, {
    reasoningEffort:
      composerState.getSnapshot().selectedChatOption?.reasoningEffort,
  });
};
