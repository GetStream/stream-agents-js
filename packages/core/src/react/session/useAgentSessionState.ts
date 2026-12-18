import { useEffect, useRef, useState } from 'react';

import { AgentSessionState } from '../../agent-session/state.js';
import { type AgentSessionStateOptions } from '../../agent-session/types.js';
import { useAgentOwner } from '../hooks/agent-owner.js';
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
 * The state is the same one for as long as `agent` and its signed-in user are:
 * `client.agent(name)` gives the same handle each time, and another client or another user
 * signed in with `setUser` makes another state. Pass undefined while signed out. The options are
 * read when it is made, but for `sessionId`, which it follows: another id moves the same state to
 * that conversation, as `switchTo` does, and undefined to a new one, as `reset` does. A
 * "New chat" button or a history list can call `reset()` or `switchTo(sessionId)` on the state
 * itself. Either way it keeps whatever watches it, such as the composer and what was typed:
 *
 * ```tsx
 * const state = useAgentSessionState(agent, { startsImmediately: false });
 * <button onClick={() => state?.reset()}>New chat</button>
 * ```
 */
export function useAgentSessionState(
  agent: AgentHandle | undefined,
  options: AgentSessionStateOptions = {},
): AgentSessionState | undefined {
  const owner = useAgentOwner(agent);
  const [made, setMade] = useState<{
    owner: object;
    agent: AgentHandle;
    state: AgentSessionState;
  }>();
  // Read when the state is made, not followed: a new options object each render changes nothing.
  const latestOptions = useRef(options);
  latestOptions.current = options;
  /** The `sessionId` the state shown follows: the one it was made with, then each one moved to. */
  const followed = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!agent) return;
    const created = AgentSessionState.create(agent, latestOptions.current);
    followed.current = latestOptions.current.sessionId;
    setMade({ owner, agent, state: created });
    return () => {
      // Shows nothing of a closed conversation while the next one is made.
      setMade((shown) => (shown?.state === created ? undefined : shown));
      void created.close();
    };
  }, [agent, owner]);
  // The state made for the agent or user before is still held for one render after either changes.
  const state =
    made?.owner === owner && made.agent === agent ? made.state : undefined;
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
