import { useEffect, useRef, useState } from 'react';

import { AgentHistoryState } from '../../agent-history/state.js';
import type { AgentHistoryStateOptions } from '../../agent-history/types.js';
// A type only: the value would bring Stream Chat to an app that lists without it.
import type { AgentSessionState } from '../../agent-session/state.js';
import type { AgentHandle } from '../../resources/handle.js';
import { useAgentOwner } from '../hooks/agent-owner.js';
import { isAnswering } from '../internal/status.js';

/** How long after a reply ends the list is read again for a title, which the router gives later. */
const TITLE_AFTER_MS = [2000, 5000, 10_000];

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
 * is followed: the list is read again as each of its replies ends. The router titles a new
 * conversation a little after that, so the list is read up to three times more, over 10 seconds,
 * until the title is there.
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
    if (!state || !conversation) return;
    let timers: ReturnType<typeof setTimeout>[] = [];
    const stopWaiting = () => timers.forEach(clearTimeout);
    const unsubscribe = conversation.state.subscribeWithSelector(
      ({ session, status }) => ({
        answering: isAnswering(status),
        id: session?.id,
      }),
      ({ answering, id }, before) => {
        stopWaiting();
        if (!before?.answering || answering) return;
        void state.reload();
        // Left while it was answered: the title of the one opened isn't on its way.
        if (id !== before.id) return;
        timers = TITLE_AFTER_MS.map((ms) =>
          setTimeout(() => {
            const { items } = state.state.getLatestValue();
            const item = items.find((each) => each.id === id);
            if (item && !item.title) {
              void state.reload();
            }
          }, ms),
        );
      },
    );
    return () => {
      unsubscribe();
      stopWaiting();
    };
  }, [state, conversation]);
  return state;
}
