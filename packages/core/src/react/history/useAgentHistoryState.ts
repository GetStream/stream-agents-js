import { useEffect, useRef, useState } from 'react';

import { AgentHistoryState } from '../../agent-history/state.js';
import type { AgentHistoryStateOptions } from '../../agent-history/types.js';
// A type only: the value would bring Stream Chat to an app that lists without it.
import type { AgentSessionState } from '../../agent-session/state.js';
import type { AgentHandle } from '../../resources/handle.js';
import { useAgentOwner } from '../hooks/agent-owner.js';
import { isAnswering } from '../internal/status.js';

/**
 * The history of `agent`'s conversations for as long as the component is mounted: made in an
 * effect and closed when the component goes. Undefined until it is made, and while `agent` is.
 *
 * ```tsx
 * const conversation = useAgentSessionState(agent);
 * const history = useAgentHistoryState(agent, { conversation });
 * ```
 *
 * The state is the same one for as long as `agent` and its signed-in user are, as with
 * `useAgentSessionState`. `pageSize` is read when it is made. `conversation`, the one on screen,
 * is followed: the list is read again as each of its replies ends, which is when a new
 * conversation appears in it and gets its title.
 */
export function useAgentHistoryState(
  agent: AgentHandle | undefined,
  options: AgentHistoryStateOptions & {
    readonly conversation?: AgentSessionState | undefined;
  } = {},
): AgentHistoryState | undefined {
  const owner = useAgentOwner(agent);
  const [made, setMade] = useState<{
    owner: object;
    agent: AgentHandle;
    state: AgentHistoryState;
  }>();
  // Read when the state is made, not followed: a new options object each render changes nothing.
  const latestOptions = useRef(options);
  latestOptions.current = options;
  useEffect(() => {
    if (!agent) return;
    const created = AgentHistoryState.create(agent, latestOptions.current);
    setMade({ owner, agent, state: created });
    return () => {
      // Shows nothing of a closed history while the next one is made.
      setMade((shown) => (shown?.state === created ? undefined : shown));
      created.close();
    };
  }, [agent, owner]);
  // The state made for the agent or user before is still held for one render after either changes.
  const state =
    made?.owner === owner && made.agent === agent ? made.state : undefined;
  const { conversation } = options;
  useEffect(() => {
    if (!state) return;
    return conversation?.state.subscribeWithSelector(
      ({ status }) => ({ answering: isAnswering(status) }),
      ({ answering }, before) => {
        if (before?.answering && !answering) {
          void state.reload();
        }
      },
    );
  }, [state, conversation]);
  return state;
}
