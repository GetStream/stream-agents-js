import { useEffect, useRef, useState } from 'react';

import type { AgentHistoryList } from '../../agent-history/list.js';
import type { AgentHistoryState } from '../../agent-history/state.js';
import type { AgentHistoryListOptions } from '../../agent-history/types.js';

/**
 * A list of some of the conversations of `history`, those `query` finds, `filter` leaves, or both,
 * for as long as the component is mounted: made in an effect and closed when the component goes.
 * Undefined until it is made, and while `history` is.
 *
 * ```tsx
 * const history = useAgentHistoryState(agent, { conversation });
 * const health = useAgentHistoryList(history, { filter: { project_id: "health" } });
 * const refunds = useAgentHistoryList(history, { query: "refund" });
 * ```
 *
 * The list is the same one for as long as `history` is, and follows `query` and `filter` as they
 * change: a query once typing pauses, a filter at once. `filter` can be written out in the render.
 * With neither the list is `idle` and reads nothing. `reloadsWithHistory` is read when it is made.
 */
export function useAgentHistoryList(
  history: AgentHistoryState | undefined,
  { filter, query = '', reloadsWithHistory }: AgentHistoryListOptions = {},
): AgentHistoryList | undefined {
  const [made, setMade] = useState<{
    history: AgentHistoryState;
    list: AgentHistoryList;
  }>();
  const latest = useRef<AgentHistoryListOptions>({});
  latest.current = { filter, query, reloadsWithHistory };
  useEffect(() => {
    if (!history) return;
    const list = history.createList(latest.current);
    setMade({ history, list });
    return () => {
      setMade((shown) => (shown?.list === list ? undefined : shown));
      list.close();
    };
  }, [history]);
  // The list of the history before is still held for one render after it changes.
  const list = made?.history === history ? made?.list : undefined;
  const filterKey = JSON.stringify(filter);
  useEffect(() => {
    list?.setFilter(latest.current.filter);
  }, [list, filterKey]);
  useEffect(() => {
    list?.setQuery(query);
  }, [list, query]);
  return list;
}
