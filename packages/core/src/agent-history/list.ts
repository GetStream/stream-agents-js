import { StateStore } from '@stream-io/state-store';

import { ListReader, NOTHING, type Source } from './reader.js';
import type {
  AgentHistoryFilter,
  AgentHistoryListOptions,
  AgentHistoryListValue,
} from './types.js';

const SEARCH_PAUSE_MS = 300;

/**
 * Some of a history's conversations: those a search finds, those a filter leaves, or both. A
 * history makes it with `createList`, and any number of them can be open at once.
 *
 * ```ts
 * const refunds = history.createList({ query: "refund" });
 * const { items, status } = refunds.state.getLatestValue();
 * refunds.setQuery("refund march");
 * refunds.close();
 * ```
 *
 * The history's own list is not touched by it. Conversations are renamed, pinned and deleted
 * through the history, which shows in every list of it. With neither a query nor a filter a list
 * is `idle`: it has nothing and reads nothing. Every method reports a failure through `error` and
 * `status`, never by throwing.
 */
export class AgentHistoryList {
  /** Everything it shows, as one value. */
  readonly state: StateStore<AgentHistoryListValue>;
  private readonly reader: ListReader;
  private query: string;
  private filter: AgentHistoryFilter | undefined;

  constructor(source: Source, options: AgentHistoryListOptions) {
    const { filter, query = '', reloadsWithHistory } = options;
    this.query = query;
    this.filter = filter;
    this.state = new StateStore<AgentHistoryListValue>(
      Object.freeze({ ...NOTHING, query, filter, isSearching: false }),
    );
    this.reader = new ListReader(
      source,
      () => this.state.getLatestValue(),
      (changes) =>
        this.state.next(
          Object.freeze({
            ...this.state.getLatestValue(),
            ...changes,
            query: this.query,
            filter: this.filter,
            isSearching: this.reader.isSearching,
          }),
        ),
      reloadsWithHistory,
    );
    this.ask();
  }

  /**
   * Searches for `query` once typing pauses, showing what there was until it is answered. A blank
   * one takes the search away at once.
   */
  setQuery(query: string): void {
    if (query !== this.query) {
      this.query = query;
      this.ask(query.trim() ? SEARCH_PAUSE_MS : 0);
    }
  }

  /**
   * Reads for another filter at once, or for none, showing what there was until it is answered.
   * One equal to the last changes nothing.
   */
  setFilter(filter: AgentHistoryFilter | undefined): void {
    if (JSON.stringify(filter) !== JSON.stringify(this.filter)) {
      this.filter = filter;
      this.ask();
    }
  }

  /**
   * Reads the list again, as many conversations as are loaded, keeping it meanwhile. That is how
   * a conversation it has not found before gets into it. One made with `reloadsWithHistory` is
   * read again whenever the history is, as when a reply ends.
   */
  reload(): Promise<void> {
    return this.reader.reload();
  }

  /** Reads the next page, unless the list is being read again or has no more. */
  loadMore(): Promise<void> {
    return this.reader.loadMore();
  }

  /** Stops following. Answers under way are ignored. The history closes its lists as it closes. */
  close(): void {
    this.reader.close();
  }

  private ask(pauseMs?: number): void {
    const query = this.query.trim();
    this.reader.ask(
      query || this.filter ? { query, filter: this.filter } : undefined,
      pauseMs,
    );
  }
}
