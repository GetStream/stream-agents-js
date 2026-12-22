import { useEffect, useRef, useState } from 'react';

import { AgentHistoryState } from '../../agent-history/state.js';
import type { AgentHistoryStateOptions } from '../../agent-history/types.js';
// A type only: the value would bring Stream Chat to an app that lists without it.
import type { AgentSessionState } from '../../agent-session/state.js';
import type { AgentHandle } from '../../resources/handle.js';
import { useAgentOwner } from '../hooks/agent-owner.js';
import { isAnswering } from '../internal/status.js';
import { titleWaits, type TitleWaits } from './titleWaits.js';

/**
 * The history of `agent`'s conversations for as long as the component is mounted: made in an
 * effect and closed when the component goes. Undefined until it is made, and while `agent` is.
 *
 * ```tsx
 * const conversation = useAgentSessionState(agent, { startsImmediately: false });
 * const history = useAgentHistoryState(agent, { conversation });
 * ```
 *
 * With `startsImmediately` false a visit that asks nothing leaves no empty conversation in the
 * list. Call `conversation.open()` after a `switchTo`, to show what was said in it at once.
 *
 * The state is the same one for as long as `agent` and its signed-in user are, as with
 * `useAgentSessionState`. `pageSize` is read when it is made. `conversation`, the one on screen,
 * is followed: the list is read again as each of its replies ends, or as it is left during one.
 * The router titles a new conversation a little after that, up to half a minute later, and the
 * list is read a few times more until the title is there, whichever conversation is open by then.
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
    titles: TitleWaits;
  }>();
  // Read when the state is made, not followed: a new options object each render changes nothing.
  const latestOptions = useRef(options);
  latestOptions.current = options;
  useEffect(() => {
    if (!agent) return;
    const created = AgentHistoryState.create(agent, latestOptions.current);
    const titles = titleWaits(created);
    setMade({ owner, agent, state: created, titles });
    return () => {
      // Shows nothing of a closed history while the next one is made.
      setMade((shown) => (shown?.state === created ? undefined : shown));
      // Before the effect below is cleaned up, so going away is not taken for leaving a reply.
      titles.close();
      created.close();
    };
  }, [agent, owner]);
  // The state made for the agent or user before is still held for one render after either changes.
  const shown =
    made?.owner === owner && made.agent === agent ? made : undefined;
  const titles = shown?.titles;
  const { conversation } = options;
  useEffect(() => {
    if (!titles || !conversation) return;
    /** What it is doing, as last heard. */
    let last: { id: string | undefined; answering: boolean } | undefined;
    const unsubscribe = conversation.state.subscribeWithSelector(
      ({ session, status }) => ({
        id: session?.id,
        answering: isAnswering(status),
      }),
      (now, before) => {
        last = now;
        if (!before?.answering) return;
        // Its first id is a session opening. Another one, or none, is the conversation left.
        const isLeft = before.id !== undefined && now.id !== before.id;
        if (isLeft || !now.answering) {
          titles.start(isLeft ? before.id : now.id);
        }
      },
    );
    return () => {
      unsubscribe();
      if (last?.answering && last.id !== undefined) {
        titles.start(last.id);
      }
    };
  }, [titles, conversation]);
  return shown?.state;
}
