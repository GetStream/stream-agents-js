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

/** Items as read, and where the next page starts. */
type Listed = {
  readonly items: readonly AgentHistoryItem[];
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
  /** The search the latest read was for, which `state.searched` follows once it answers. */
  private query = '';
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
    this.pageSize = options.pageSize ?? PAGE_SIZE;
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
    history.unsearched = { items, cursor: undefined };
    return history;
  }

  /** Reads the list shown again, as many conversations as are loaded, keeping it meanwhile. */
  reload(): Promise<void> {
    if (!this.agent || this.closed) {
      return Promise.resolve();
    }
    this.stale = this.query !== '';
    return this.read();
  }

  /** Reads the next page, unless the list is being read again or has no more. */
  loadMore(): Promise<void> {
    if (this.state.getLatestValue().isLoadingMore) {
      return this.loadingMore ?? Promise.resolve();
    }
    if (!this.agent || this.closed || this.replacing || !this.cursor) {
      return Promise.resolve();
    }
    this.loadingMore = this.readMore(this.cursor);
    return this.loadingMore;
  }

  /** Searches for `text` once typing pauses. A blank `text` shows the whole list at once. */
  setSearch(text: string): void {
    if (this.closed || text === this.state.getLatestValue().search) {
      return;
    }
    clearTimeout(this.pause);
    this.publish({ search: text });
    const query = text.trim() ? text : '';
    if (!this.agent) {
      this.filter(query);
    } else if (!query) {
      this.clearSearch();
    } else {
      this.pause = setTimeout(() => {
        this.query = query;
        void this.read();
      }, SEARCH_PAUSE_MS);
    }
  }

  /** Stops following. Answers under way are ignored. */
  close(): void {
    this.closed = true;
    this.reads += 1;
    clearTimeout(this.pause);
  }

  /** Reads the list for `query` from the start, replacing what is shown once answered. */
  private async read(): Promise<void> {
    const ticket = ++this.reads;
    const query = this.query;
    const { items, searched, status } = this.state.getLatestValue();
    const loaded = query === searched ? items.length : 0;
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
    const { searched } = this.state.getLatestValue();
    this.publish({ isLoadingMore: true });
    try {
      const listed = await this.fetch(ticket, searched, this.pageSize, cursor);
      if (listed) {
        // By id, so a conversation that moved between pages is not shown twice.
        const byId = new Map(
          [...this.state.getLatestValue().items, ...listed.items].map(
            (item) => [item.id, item],
          ),
        );
        this.show(searched, {
          items: [...byId.values()],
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
    for (;;) {
      const from = next ? { limit, cursor: next } : { limit };
      const page = query
        ? await sessions.search(query, from)
        : await sessions.query({ sort: SORT, ...from });
      if (ticket !== this.reads) {
        return undefined;
      }
      const items = page.items.flatMap(itemsOf);
      next = page.has_more ? page.next_cursor : undefined;
      if (items.length > 0 || !next) {
        return { items, cursor: next };
      }
    }
  }

  /** Publishes what was read for `query`. */
  private show(query: string, listed: Listed): void {
    this.cursor = listed.cursor;
    if (!query) {
      this.unsearched = listed;
      this.stale = false;
    }
    this.publish({
      items: listed.items,
      searched: query,
      status: 'ready',
      error: undefined,
      hasMore: listed.cursor !== undefined,
      isLoadingMore: false,
    });
  }

  private clearSearch(): void {
    // Cleared before the pause was over: the list was never replaced.
    if (!this.query) {
      return;
    }
    this.query = '';
    this.reads += 1;
    this.replacing = false;
    const listed = this.unsearched;
    this.cursor = listed?.cursor;
    this.publish({
      items: listed?.items ?? [],
      searched: '',
      status: listed ? 'ready' : 'loading',
      hasMore: listed?.cursor !== undefined,
      isLoadingMore: false,
    });
    if (!listed || this.stale) {
      void this.read();
    }
  }

  /** A preview's search, over the items it was made with. */
  private filter(query: string): void {
    const wanted = query.toLowerCase();
    const items = this.unsearched?.items ?? [];
    this.publish({
      items: query
        ? items.filter((item) => item.title?.toLowerCase().includes(wanted))
        : items,
      searched: query,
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
