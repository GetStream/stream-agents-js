import { useState } from 'react';

import type {
  AgentHistoryItem,
  AgentHistoryListValue,
  AgentHistoryState,
  AgentHistoryStateValue,
} from '@stream-io/stream-agents';
import {
  useAgentHistoryList,
  useStateStore,
} from '@stream-io/stream-agents/react';

const listedIn = ({
  items,
}: AgentHistoryStateValue | AgentHistoryListValue) => ({ items });

/** A title as words to search for: a quote or a minus means something else in a search. */
const wordsOf = (title: string | undefined) => title?.replace(/["-]/g, ' ');

/**
 * What the history has of the conversation `id` names, or undefined while it is not in there.
 * `found` is the one last opened, which a search may have found beyond the list's loaded pages. A
 * list of its own, by its title, then follows it, for a rename or a pin to show here too.
 */
export const useOpenItem = (
  history: AgentHistoryState | undefined,
  id: string | undefined,
  found: AgentHistoryItem | undefined,
): AgentHistoryItem | undefined => {
  const loaded = useStateStore(history?.state, listedIn)?.items ?? [];
  const isBeyond =
    found !== undefined &&
    found.id === id &&
    !loaded.some((each) => each.id === id);
  const list = useAgentHistoryList(history, {
    query: isBeyond ? wordsOf(found.title) : undefined,
  });
  const followed = useStateStore(list?.state, listedIn)?.items ?? [];
  const listed = [...loaded, ...followed].find((each) => each.id === id);
  const [last, setLast] = useState<AgentHistoryItem>();
  if (listed && listed !== last) setLast(listed);
  return listed ?? [last, found].find((each) => each && each.id === id);
};
