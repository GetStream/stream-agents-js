import type { AgentHistoryItem } from '../../agent-history/types.js';

/** A part of the history list, which the view names. */
export type HistoryGroupKey = 'pinned' | 'today' | 'previous7Days' | 'earlier';

/** The conversations of one part of the list, in the order they are shown. */
export type HistoryGroup = {
  readonly key: HistoryGroupKey;
  readonly items: readonly AgentHistoryItem[];
};

const KEYS: readonly HistoryGroupKey[] = [
  'pinned',
  'today',
  'previous7Days',
  'earlier',
];

/**
 * `items` as a history list groups them, in their own order and without empty groups. A pinned
 * one is only in `pinned`. The others go by the calendar days of the device from `now` back to
 * when each was last active: `previous7Days` is 1 to 7 days back. One dated after today, as
 * with a clock that is off, is in `today`.
 */
export function historyGroups(
  items: readonly AgentHistoryItem[],
  now: Date = new Date(),
): readonly HistoryGroup[] {
  const today = dayOf(now);
  const keyOf = (item: AgentHistoryItem): HistoryGroupKey => {
    if (item.isPinned) {
      return 'pinned';
    }
    const back = today - dayOf(item.lastActiveAt);
    return back <= 0 ? 'today' : back <= 7 ? 'previous7Days' : 'earlier';
  };
  return KEYS.map((key) => ({
    key,
    items: items.filter((item) => keyOf(item) === key),
  })).filter((group) => group.items.length > 0);
}

/**
 * The device's calendar day of `date`, as a count of days. Counted in UTC, where each day is as
 * long as the next: the device's own has 23 or 25 hours as summer time starts or ends.
 */
function dayOf(date: Date): number {
  return (
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000
  );
}
