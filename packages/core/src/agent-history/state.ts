import { StateStore } from '@stream-io/state-store';

import type { Schemas } from '../client/client.js';
import type { AgentHandle } from '../resources/handle.js';
import type { SessionSort } from '../resources/sessions/types.js';
import type {
  AgentHistoryItem,
  AgentHistoryStateOptions,
  AgentHistoryStateValue,
} from './types.js';

const PAGE_SIZE = 50;
/** The most rows the router answers one query with. */
const MAX_LIMIT = 200;
const SEARCH_PAUSE_MS = 300;
const SORT: readonly SessionSort[] = [
  { field: 'pinned' },
  { field: 'last_message_at' },
];
const EMPTY: AgentHistoryStateValue = Object.freeze({
  items: Object.freeze([]),
  status: 'loading',
  error: undefined,
  search: '',
  searched: '',
  hasMore: false,
  isLoadingMore: false,
});

/** Items as read, how many rows they took, and where the next page starts. */
type Listed = {
  readonly items: readonly AgentHistoryItem[];
  /** Rows read, those left out of `items` included. */
  readonly rows: number;
  readonly cursor: string | undefined;
};

/**
 * An agent's past conversations as a history list shows them: read a page at a time, searched
 * by the server, and refreshed with `reload()`.
 *
 * ```ts
 * const history = AgentHistoryState.create(client.agent("support"));
 * const { items, status } = history.state.getLatestValue();
 * history.setSearch("refund");
 * history.close();
 * ```
 *
 * A conversation that cannot be opened again, having no channel, is left out. Every method
 * reports a failure through `error` and `status`, never by throwing.
 */
export class AgentHistoryState {
  /** Everything it shows, as one value. */
  readonly state: StateStore<AgentHistoryStateValue>;
  private readonly agent: AgentHandle | undefined;
  private readonly pageSize: number;
  /** The number of the latest read. An answer to an earlier one is dropped. */
  private reads = 0;
  /** Whether a read that replaces the list is under way. */
  private replacing = false;
  /** The latest `loadMore`, answered again while it is under way. */
  private loadingMore: Promise<void> | undefined;
  /** The search the latest read was for. */
  private query = '';
  /** The search the list shown answers, `''` for none or a blank one. */
  private shownQuery = '';
  /** How many rows the list shown took to read. */
  private rows = 0;
  /** Where the next page of the list shown starts. */
  private cursor: string | undefined;
  /** The list without a search, shown again as the search is cleared. */
  private unsearched: Listed | undefined;
  /** Whether a refresh was asked for while searching, so `unsearched` is behind. */
  private stale = false;
  private pause: ReturnType<typeof setTimeout> | undefined;
  private closed = false;

  private constructor(
    agent: AgentHandle | undefined,
    value: AgentHistoryStateValue,
    options: AgentHistoryStateOptions = {},
  ) {
    this.agent = agent;
    this.pageSize = Math.min(MAX_LIMIT, options.pageSize ?? PAGE_SIZE);
    this.state = new StateStore(value);
  }

  /** The history of `agent`'s conversations, which it starts reading at once. */
  static create(
    agent: AgentHandle,
    options: AgentHistoryStateOptions = {},
  ): AgentHistoryState {
    const history = new AgentHistoryState(agent, EMPTY, options);
    void history.read();
    return history;
  }

  /**
   * A history with no agent behind it, for a component's story, a test or a design review: it
   * shows `value`, and searching filters its items by title.
   */
  static preview(
    value: Partial<AgentHistoryStateValue> = {},
  ): AgentHistoryState {
    const items = sorted(value.items ?? []);
    const history = new AgentHistoryState(
      undefined,
      Object.freeze({ ...EMPTY, status: 'ready', ...value, items }),
    );
    history.unsearched = { items, rows: items.length, cursor: undefined };
    return history;
  }

  /** Reads the list shown again, as many conversations as are loaded, keeping it meanwhile. */
  reload(): Promise<void> {
    if (!this.agent || this.closed) {
      return Promise.resolve();
    }
    this.stale = true;
    return this.read();
  }

  /**
   * Reads the next page, unless the list is being read again or has no more. After a search
   * that failed it does nothing, until `reload()` or another search.
   */
  loadMore(): Promise<void> {
    if (this.state.getLatestValue().isLoadingMore) {
      return this.loadingMore ?? Promise.resolve();
    }
    const behind = this.replacing || this.query !== this.shownQuery;
    if (!this.agent || this.closed || behind || !this.cursor) {
      return Promise.resolve();
    }
    this.loadingMore = this.readMore(this.cursor);
    return this.loadingMore;
  }

  /**
   * Searches for `text` once typing pauses. A blank `text` shows the whole list at once, which
   * answers it: `searched` is then `text` too.
   */
  setSearch(text: string): void {
    if (this.closed || text === this.state.getLatestValue().search) {
      return;
    }
    clearTimeout(this.pause);
    this.publish({ search: text });
    if (!this.agent) {
      this.filter(text);
    } else if (!text.trim()) {
      this.clearSearch(text);
    } else {
      this.pause = setTimeout(() => {
        this.query = text;
        void this.read();
      }, SEARCH_PAUSE_MS);
    }
  }

  /** Stops following. Answers under way are ignored. */
  close(): void {
    this.closed = true;
    this.reads += 1;
    clearTimeout(this.pause);
    if (this.state.getLatestValue().isLoadingMore) {
      this.publish({ isLoadingMore: false });
    }
  }

  /** Reads the list for `query` from the start, replacing what is shown once answered. */
  private async read(): Promise<void> {
    const ticket = ++this.reads;
    const query = this.query;
    const { status } = this.state.getLatestValue();
    const loaded = query === this.shownQuery ? this.rows : 0;
    this.replacing = true;
    this.publish({
      isLoadingMore: false,
      status: status === 'failed' ? 'loading' : status,
    });
    try {
      const listed = await this.fetch(
        ticket,
        query,
        Math.min(MAX_LIMIT, Math.max(this.pageSize, loaded)),
      );
      if (listed) {
        this.replacing = false;
        // Only a whole read catches `unsearched` up, not a page added by `loadMore`.
        if (!query) {
          this.stale = false;
        }
        this.show(query, listed);
      }
    } catch (error) {
      if (ticket === this.reads) {
        this.replacing = false;
        const shown = this.state.getLatestValue().status === 'ready';
        this.publish({ status: shown ? 'ready' : 'failed', error });
      }
    }
  }

  private async readMore(cursor: string): Promise<void> {
    const ticket = ++this.reads;
    const query = this.shownQuery;
    this.publish({ isLoadingMore: true });
    try {
      const listed = await this.fetch(ticket, query, this.pageSize, cursor);
      if (listed) {
        // By id, so a conversation that moved between pages is not shown twice.
        const byId = new Map(
          [...this.state.getLatestValue().items, ...listed.items].map(
            (item) => [item.id, item],
          ),
        );
        this.show(query, {
          items: [...byId.values()],
          rows: this.rows + listed.rows,
          cursor: listed.cursor,
        });
      }
    } catch (error) {
      if (ticket === this.reads) {
        this.publish({ isLoadingMore: false, error });
      }
    }
  }

  /**
   * The next conversations that can be opened, from `cursor` on, reading past pages that have
   * none. Undefined once a later read has replaced this one.
   */
  private async fetch(
    ticket: number,
    query: string,
    limit: number,
    cursor?: string,
  ): Promise<Listed | undefined> {
    const { sessions } = this.agent!;
    let next = cursor;
    let rows = 0;
    for (;;) {
      const from = next ? { limit, cursor: next } : { limit };
      const page = query
        ? await sessions.search(query, from)
        : await sessions.query({ sort: SORT, ...from });
      if (ticket !== this.reads) {
        return undefined;
      }
      rows += page.items.length;
      const items = page.items.flatMap(itemsOf);
      next = page.has_more ? page.next_cursor : undefined;
      if (items.length > 0 || !next) {
        return { items, rows, cursor: next };
      }
    }
  }

  /** Publishes what was read for `query`. */
  private show(query: string, listed: Listed): void {
    this.shownQuery = query;
    this.rows = listed.rows;
    this.cursor = listed.cursor;
    if (!query) {
      this.unsearched = listed;
    }
    const { search } = this.state.getLatestValue();
    this.publish({
      items: listed.items,
      // A blank search typed since is answered by the whole list.
      searched: query || (search.trim() ? '' : search),
      status: 'ready',
      error: undefined,
      hasMore: listed.cursor !== undefined,
      isLoadingMore: false,
    });
  }

  private clearSearch(text: string): void {
    // Cleared before the pause was over: the list was never replaced.
    if (!this.query) {
      this.publish({ searched: text });
      return;
    }
    this.query = '';
    this.reads += 1;
    this.replacing = false;
    const listed = this.unsearched;
    this.shownQuery = '';
    this.rows = listed?.rows ?? 0;
    this.cursor = listed?.cursor;
    this.publish({
      items: listed?.items ?? [],
      searched: text,
      status: listed ? 'ready' : 'loading',
      hasMore: listed?.cursor !== undefined,
      isLoadingMore: false,
    });
    if (!listed || this.stale) {
      void this.read();
    }
  }

  /** A preview's search, over the items it was made with. */
  private filter(text: string): void {
    const wanted = text.trim().length > 0 ? text.toLowerCase() : '';
    const items = this.unsearched?.items ?? [];
    this.publish({
      items: wanted
        ? items.filter((item) => item.title?.toLowerCase().includes(wanted))
        : items,
      searched: text,
    });
  }

  private publish(changes: Partial<AgentHistoryStateValue>): void {
    this.state.next(
      Object.freeze({
        ...this.state.getLatestValue(),
        ...changes,
        ...(changes.items ? { items: sorted(changes.items) } : {}),
      }),
    );
  }
}

function sorted(
  items: readonly AgentHistoryItem[],
): readonly AgentHistoryItem[] {
  return Object.freeze(
    [...items].sort(
      (a, b) =>
        Number(b.isPinned) - Number(a.isPinned) ||
        b.lastActiveAt.getTime() - a.lastActiveAt.getTime(),
    ),
  );
}

/** The item of a session, or none for one with no conversation to open again. */
function itemsOf(session: Schemas['Session']): AgentHistoryItem[] {
  if (!session.conversation_id) {
    return [];
  }
  return [
    Object.freeze({
      id: session.id,
      title: session.title || undefined,
      isPinned: Boolean(session.pinned_at),
      lastActiveAt: new Date(session.last_response_at || session.created_at),
    }),
  ];
}
