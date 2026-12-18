import { useEffect, useRef, useState } from 'react';

import { AgentSessionState } from '../../agent-session/state.js';
import { type AgentSessionStateOptions } from '../../agent-session/types.js';
import type { AgentHandle } from '../../resources/handle.js';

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
 * The state is the same one for as long as `agent` is: `client.agent(name)` gives the same
 * handle each time, so another client, as for another person, makes another state. The options
 * are read when it is made, but for `sessionId`, which it follows: another id moves the same
 * state to that conversation, as `switchTo` does, and undefined to a new one, as `reset` does.
 * A "New chat" button or a history list can call `reset()` or `switchTo(sessionId)` on the state
 * itself. Either way it keeps whatever watches it, such as the composer and what was typed:
 *
 * ```tsx
 * const state = useAgentSessionState(agent, { startsImmediately: false });
 * <button onClick={() => state?.reset()}>New chat</button>
 * ```
 *
 * The same client signed in as somebody else with `setUser` lets go of the conversation, whose
 * `connection` is then `closed` with `signed_out`: `reset()` starts one as them.
 */
export function useAgentSessionState(
  agent: AgentHandle | undefined,
  options: AgentSessionStateOptions = {},
): AgentSessionState | undefined {
  const [state, setState] = useState<AgentSessionState>();
  // Read when the state is made, not followed: a new options object each render changes nothing.
  const latestOptions = useRef(options);
  latestOptions.current = options;
  /** The `sessionId` the state shown follows: the one it was made with, then each one moved to. */
  const followed = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!agent) return;
    const created = AgentSessionState.create(agent, latestOptions.current);
    followed.current = latestOptions.current.sessionId;
    setState(created);
    return () => {
      // Shows nothing of a closed conversation while the next one is made.
      setState((shown) => (shown === created ? undefined : shown));
      void created.close();
    };
  }, [agent]);
  const { sessionId } = options;
  useEffect(() => {
    if (!state || sessionId === followed.current) return;
    followed.current = sessionId;
    // A failure shows in the state's `connection`; one closed meanwhile has nothing to move.
    void (
      sessionId === undefined ? state.reset() : state.switchTo(sessionId)
    ).catch(() => undefined);
  }, [state, sessionId]);
  return state;
}
