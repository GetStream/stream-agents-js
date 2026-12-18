import { useEffect, useState } from 'react';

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
 * A new conversation starts when the client, signed-in user, agent name or `options.sessionId`
 * changes. The other options are read when the conversation is made. Pass undefined while
 * signed out, and supply a session id belonging to the current user when resuming.
 */
export function useAgentSessionState(
  agent: AgentHandle | undefined,
  options: AgentSessionStateOptions = {},
): AgentSessionState | undefined {
  const owner = useAgentOwner(agent);
  const [made, setMade] = useState<{
    owner: object;
    name: string;
    sessionId: string | undefined;
    state: AgentSessionState;
  }>();
  const name = agent?.name;
  const { sessionId } = options;
  useEffect(() => {
    if (!agent || name === undefined) return;
    const created = AgentSessionState.create(agent, options);
    setMade({ owner, name, sessionId, state: created });
    return () => {
      setMade(undefined);
      void created.close();
    };
    // Only what names the conversation makes another: the handle and the options are new objects
    // on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner, name, sessionId]);
  // The old effect still exists during the first render of the next conversation.
  return made?.owner === owner &&
    made.name === name &&
    made.sessionId === sessionId
    ? made.state
    : undefined;
}
