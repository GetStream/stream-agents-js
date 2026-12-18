import { useEffect, useState } from 'react';

import { AgentSessionState } from '../../agent-session/state.js';
import { type AgentSessionStateOptions } from '../../agent-session/types.js';
import type { AgentHandle } from '../../resources/handle.js';

/** What `useAgentSessionState` takes beside `AgentSessionState.create`'s options. */
export type UseAgentSessionStateOptions = AgentSessionStateOptions & {
  /**
   * Starts a fresh conversation in place whenever its value changes, closing the one before:
   * for a "New chat" button or another signed-in user without unmounting the component.
   */
  readonly resetKey?: unknown;
};

/**
 * A conversation with `agent` for as long as the component is mounted: made in an effect and
 * closed when the component goes, so React's Strict Mode, which runs effects twice, leaves no
 * session open behind it. Undefined until it is made, and while `agent` is.
 *
 * ```tsx
 * function Conversation() {
 *   const state = useAgentSessionState(client.agent("support"));
 *   return state ? <AgentSessionView state={state} /> : null;
 * }
 * ```
 *
 * A new conversation starts when the agent's name, `options.sessionId` or `options.resetKey`
 * changes, the old one closed: `client.agent()` makes a new handle on every call, so the handle
 * itself doesn't count. The other options are read when the conversation is made.
 */
export function useAgentSessionState(
  agent: AgentHandle | undefined,
  options: UseAgentSessionStateOptions = {},
): AgentSessionState | undefined {
  const [state, setState] = useState<AgentSessionState>();
  const name = agent?.name;
  const { resetKey, ...stateOptions } = options;
  const { sessionId } = stateOptions;
  useEffect(() => {
    if (!agent) return;
    const created = AgentSessionState.create(agent, stateOptions);
    setState(created);
    return () => {
      // Shows nothing of a closed conversation while the next one is made.
      setState((shown) => (shown === created ? undefined : shown));
      void created.close();
    };
    // Only what names or resets the conversation makes another: the handle and the options are
    // new objects on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, sessionId, resetKey]);
  return state;
}
