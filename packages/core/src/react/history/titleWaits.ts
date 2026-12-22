import type { AgentHistoryState } from '../../agent-history/state.js';

/** When the list is read again for a title, which the router gives within 30 seconds of a reply. */
const TITLE_AFTER_MS = [2000, 5000, 10_000, 30_000];

/** Reads a history again until the conversations just answered in have their titles. */
export interface TitleWaits {
  /** Reads it now, and waits for the title of `id`, in place of an earlier wait for it. */
  start(id: string | undefined): void;
  /** Ends every wait, and starts no more. */
  close(): void;
}

export function titleWaits(history: AgentHistoryState): TitleWaits {
  const waits = new Map<string, ReturnType<typeof setTimeout>[]>();
  let isClosed = false;
  const stop = (id: string) => waits.get(id)?.forEach(clearTimeout);
  const readFor = (id: string) => {
    const { error, items, searched } = history.state.getLatestValue();
    const item = items.find((each) => each.id === id);
    // During a search it is read whatever was found: the list without one is then read again
    // once shown, which may not have the title yet. After a failure the list may be from before
    // the reply. Otherwise one left out is not listed, as an incognito one, and gets no title.
    if (error !== undefined || searched.trim() || (item && !item.title)) {
      void history.reload();
    }
  };
  return {
    start(id) {
      if (isClosed) return;
      void history.reload();
      if (id === undefined) return;
      stop(id);
      waits.set(
        id,
        TITLE_AFTER_MS.map((ms) => setTimeout(() => readFor(id), ms)),
      );
    },
    close() {
      isClosed = true;
      [...waits.keys()].forEach(stop);
    },
  };
}
