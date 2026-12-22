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
import { useState } from 'react';

const listedIn = ({
  items,
}: AgentHistoryStateValue | AgentHistoryListValue) => ({ items });

/** A title as words to search for: a quote or a minus means something else in a search. */
const wordsOf = (title: string | undefined) => title?.replace(/["-]/g, ' ');

/**
 * What the history says of the conversation `id` names: its title, or undefined until it is known,
 * and whether it has gone from the list: it was deleted, or, more rarely, a refresh left it out.
 * `found` is the one last opened from a search of the sidebar, if the list had not loaded it. A
 * list of its own, by its title, then follows it, for a rename or a delete to show here too.
 */
export function useOpenConversation(
  history: AgentHistoryState | undefined,
  id: string | undefined,
  found: AgentHistoryItem | undefined,
): { title: string | undefined; isGone: boolean } {
  const isFound = found !== undefined && found.id === id;
  const list = useAgentHistoryList(history, {
    query: isFound ? wordsOf(found.title) : undefined,
  });
  const loaded = useStateStore(history?.state, listedIn)?.items ?? [];
  const followed = useStateStore(list?.state, listedIn)?.items ?? [];
  const listed = [...loaded, ...followed].find((each) => each.id === id);
  const [last, setLast] = useState<AgentHistoryItem>();
  if (listed && listed !== last) setLast(listed);
  const item = listed ?? [last, found].find((each) => each?.id === id);
  return {
    title: item && (item.title ?? 'New conversation'),
    isGone: !listed && last !== undefined && last.id === id,
  };
}
