import { useStateStore } from '@stream-io/state-store/react-bindings';
import { useState } from 'react';

import type { AgentSessionState } from '../../agent-session/state.js';
import type { AgentSessionStateValue } from '../../agent-session/types.js';
import type { MessageComposerState } from '../composer/state.js';
import type { SessionFailure } from './failure.js';

const sessionShown = ({
  connection,
  hasMessages,
  isOffline,
}: AgentSessionStateValue) => ({
  connection,
  hasMessages,
  isOffline,
});

const sessionHeld = ({ session, status }: AgentSessionStateValue) => ({
  hasSession: session !== undefined,
  error: status.kind === 'error' ? status.message : undefined,
});

/** What a whole conversation's view shows, and what its buttons do. */
export type AgentSessionView = ReturnType<typeof sessionShown> & {
  /**
   * What fills the view: the session opening with nothing to show yet, the session that could not
   * open with nothing to show either, or the conversation, with the composer. A conversation that
   * shows stays while its session opens, or could not: its messages, or an empty one, as when it is
   * opened while its first question is written.
   */
  readonly body: 'connecting' | 'failed' | 'conversation';
  /**
   * Whether the session is opening again, over messages that already show. Not while a new
   * conversation opens its first one: its first question shows that it is on its way.
   */
  readonly connecting: boolean;
  /**
   * Why the session could not open, to say over a conversation that shows. Undefined while the
   * error under the conversation says the same, as for a question that failed for it, and while
   * the device is offline.
   */
  readonly failure: SessionFailure | undefined;
  /** Tries the session again after it failed or went offline, whatever else failed beside it. */
  readonly retry: () => void;
};

/** What `AgentSessionView` decides for `state`, whatever the platform draws: which body shows. */
export function useAgentSessionView(
  state: AgentSessionState,
): AgentSessionView {
  const shown = useStateStore(state.state, sessionShown);
  const { error, hasSession } = useStateStore(state.state, sessionHeld);
  const { connection, hasMessages, isOffline } = shown;
  const connecting = connection.kind === 'connecting';
  const { conversation } = state;
  const [entered, setEntered] = useState<object>();
  const stays =
    hasMessages || (entered !== undefined && entered === conversation);
  const body = stays
    ? 'conversation'
    : connecting
      ? 'connecting'
      : connection.kind === 'failed'
        ? 'failed'
        : 'conversation';
  if (body === 'conversation' && entered !== conversation) {
    setEntered(conversation);
  }
  const failure =
    body === 'conversation' &&
    connection.kind === 'failed' &&
    !isOffline &&
    error !== connection.message
      ? connection
      : undefined;
  return {
    ...shown,
    body,
    connecting: connecting && hasMessages && hasSession,
    failure,
    // The state's own `retry` tries what else failed first, such as older messages.
    retry: () => (failure ? state.open() : state.retry()),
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
