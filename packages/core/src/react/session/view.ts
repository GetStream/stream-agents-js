import { useStateStore } from '@stream-io/state-store/react-bindings';
import { useState } from 'react';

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

const sessionHeld = ({ session }: AgentSessionStateValue) => ({
  hasSession: session !== undefined,
});

/** What a whole conversation's view shows, and what its buttons do. */
export type AgentSessionView = ReturnType<typeof sessionShown> & {
  /**
   * What fills the view: the session opening with nothing to show yet, the session that could not
   * open, or the conversation, with the composer. An empty conversation that shows stays while its
   * session opens, or could not, as when it is opened while its first question is written.
   */
  readonly body: 'connecting' | 'failed' | 'conversation';
  /**
   * Whether the session is opening again, over messages that already show. Not while a new
   * conversation opens its first one: its first question shows that it is on its way.
   */
  readonly connecting: boolean;
  /** Tries the session again after it failed or went offline. */
  readonly retry: () => void;
};

/** What `AgentSessionView` decides for `state`, whatever the platform draws: which body shows. */
export function useAgentSessionView(
  state: AgentSessionState,
): AgentSessionView {
  const shown = useStateStore(state.state, sessionShown);
  const { hasSession } = useStateStore(state.state, sessionHeld);
  const { connection, hasMessages } = shown;
  const connecting = connection.kind === 'connecting';
  const { conversation } = state;
  const [entered, setEntered] = useState<object>();
  const staysEmpty =
    !hasMessages && entered !== undefined && entered === conversation;
  const body = staysEmpty
    ? 'conversation'
    : connecting && !hasMessages
      ? 'connecting'
      : connection.kind === 'failed'
        ? 'failed'
        : 'conversation';
  if (body === 'conversation' && entered !== conversation) {
    setEntered(conversation);
  }
  return {
    ...shown,
    body,
    connecting: connecting && hasMessages && hasSession,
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
