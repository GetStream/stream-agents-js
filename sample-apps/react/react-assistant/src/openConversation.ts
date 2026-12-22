import type {
  AgentHistoryItem,
  AgentHistoryState,
  AgentHistoryStateValue,
} from '@stream-io/stream-agents';
import { useStateStore } from '@stream-io/stream-agents/react';
import { useState } from 'react';

type Listed = Pick<AgentHistoryStateValue, 'items' | 'searched'>;

/** The open conversation, as the history last listed it. */
interface Seen {
  readonly item: AgentHistoryItem;
  /** The search it was listed for. */
  readonly searched: string;
  /** Whether it has gone from that same list since, as when it is deleted. */
  readonly isGone: boolean;
}

const NONE: Listed = { items: [], searched: '' };

const listedIn = ({ items, searched }: AgentHistoryStateValue): Listed => ({
  items,
  searched,
});

/**
 * What the history says of the conversation `id` names: its title, or undefined until it has been
 * listed, and whether it has gone from the list it was in: it was deleted, or, more rarely, a
 * refresh left it out. Another search leaving it out changes neither.
 */
export function useOpenConversation(
  history: AgentHistoryState | undefined,
  id: string | undefined,
): { title: string | undefined; isGone: boolean } {
  const listed = useStateStore(history?.state, listedIn) ?? NONE;
  const [last, setLast] = useState<Seen>();
  const seen = seenNow(last, id, listed);
  if (seen !== last) setLast(seen);
  return {
    title: seen && (seen.item.title ?? 'New conversation'),
    isGone: seen?.isGone ?? false,
  };
}

/** `last` once `listed` is shown: the same object while that says nothing new. */
export function seenNow(
  last: Seen | undefined,
  id: string | undefined,
  { items, searched }: Listed,
): Seen | undefined {
  const item = items.find((each) => each.id === id);
  if (item) {
    return last?.item === item && last.searched === searched && !last.isGone
      ? last
      : { item, searched, isGone: false };
  }
  if (last?.item.id !== id) return undefined;
  return last && !last.isGone && last.searched === searched
    ? { ...last, isGone: true }
    : last;
}
