import { StateStore } from '@stream-io/state-store';

import type { Schemas } from '../client/client.js';
import { RouterError } from '../errors/index.js';
import type { AgentHandle } from '../resources/handle.js';
import type { Sessions } from '../resources/sessions/sessions.js';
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

/** A change of one conversation, shown before the server has answered it. */
type Change = {
  readonly id: string;
  /** What it sets, or undefined for a conversation deleted. */
  readonly to:
    Partial<Pick<AgentHistoryItem, 'title' | 'isPinned'>> | undefined;
  /** Whether the server has made it. */
  done: boolean;
};

/**
 * An agent's past conversations as a history list shows them: read a page at a time, searched
 * by the server, refreshed with `reload()`, and renamed, pinned or deleted.
 *
 * ```ts
 * const history = AgentHistoryState.create(client.agent("support"));
 * const { items, status } = history.state.getLatestValue();
 * history.setSearch("refund");
 * await history.rename(items[0]!.id, "Refund for March");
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
  /** The list without a search, shown again as the search is cleared. */
  private unsearched: Listed | undefined;
  /** What the search shown found. */
  private found: Listed | undefined;
  /**
   * The changes laid over both lists as they are shown, oldest first. The lists themselves hold
   * only what the server said, so a refused change is undone by leaving it out.
   */
  private changes: readonly Change[] = [];
  /** Whether a refresh was asked for that `unsearched` does not have yet. */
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
    const cursor = this.listed?.cursor;
    const behind = this.replacing || this.query !== this.shownQuery;
    if (!this.agent || this.closed || behind || !cursor) {
      return Promise.resolve();
    }
    this.loadingMore = this.readMore(cursor);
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

  /**
   * Gives a conversation another title, trimmed; a blank one is not sent. Like every change it
   * shows at once and is undone if refused. True once the server has made it.
   */
  async rename(id: string, title: string): Promise<boolean> {
    const trimmed = title.trim();
    return (
      trimmed !== '' &&
      this.change(id, { title: trimmed }, (sessions) =>
        sessions.update(id, { title: trimmed }),
      )
    );
  }

  /** Pins a conversation to the top, or unpins it. True once the server has made it. */
  setPinned(id: string, pinned: boolean): Promise<boolean> {
    return this.change(id, { isPinned: pinned }, (sessions) =>
      pinned ? sessions.pin(id) : sessions.unpin(id),
    );
  }

  /**
   * Deletes a conversation for good. True once the server has done so, or says there is no
   * such conversation (404), which is what deleting it wanted.
   */
  delete(id: string): Promise<boolean> {
    return this.change(id, undefined, (sessions) =>
      sessions.delete(id).catch((error: unknown) => {
        if (!(error instanceof RouterError && error.status === 404)) {
          throw error;
        }
      }),
    );
  }

  /** Stops following. Answers under way are ignored, and no change is sent any more. */
  close(): void {
    this.closed = true;
    this.reads += 1;
    clearTimeout(this.pause);
    if (this.state.getLatestValue().isLoadingMore) {
      this.publish({ isLoadingMore: false });
    }
  }

  /**
   * Reads the list for `query` from the start, as many rows as are loaded, replacing what is
   * shown once answered.
   */
  private async read(): Promise<void> {
    const ticket = this.startRead();
    const query = this.query;
    const { status } = this.state.getLatestValue();
    const loaded = query === this.shownQuery ? (this.listed?.rows ?? 0) : 0;
    this.replacing = true;
    this.publish({
      isLoadingMore: false,
      status: status === 'failed' ? 'loading' : status,
    });
    try {
      const listed = await this.fetch(ticket, query, loaded);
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
        this.publish({ status: this.statusOnceFailed(), error });
      }
    }
  }

  private async readMore(cursor: string): Promise<void> {
    const ticket = this.startRead();
    const query = this.shownQuery;
    this.publish({ isLoadingMore: true });
    try {
      const listed = await this.fetch(ticket, query, 0, cursor);
      if (listed) {
        this.show(query, {
          items: joined(this.listed?.items ?? [], listed.items),
          rows: (this.listed?.rows ?? 0) + listed.rows,
          cursor: listed.cursor,
        });
      }
    } catch (error) {
      if (ticket === this.reads) {
        this.publish({
          isLoadingMore: false,
          status: this.statusOnceFailed(),
          error,
        });
      }
    }
  }

  /** The status after a read that failed: `ready` only over rows that answer what it was for. */
  private statusOnceFailed(
    items = this.state.getLatestValue().items,
  ): 'ready' | 'failed' {
    return this.query === this.shownQuery && items.length > 0
      ? 'ready'
      : 'failed';
  }

  /**
   * The ticket of a new read, after which no earlier one shows. Changes already made are in its
   * answer, so they are forgotten. One is kept while an earlier change of the same field is
   * still unanswered, which would otherwise show over it. A delete needs no keeping, and no
   * change shows over one: there is no row left to change.
   */
  private startRead(): number {
    this.changes = this.changes.filter(
      (change, at) =>
        !change.done ||
        this.changes
          .slice(0, at)
          .some((earlier) => !earlier.done && overrides(earlier, change)),
    );
    return ++this.reads;
  }

  /**
   * The next conversations that can be opened, from `cursor` on: a page of them, or as many as
   * take `wanted` rows, which may be more than the router answers at once. It reads past pages
   * that have none. Undefined once a later read has replaced this one.
   */
  private async fetch(
    ticket: number,
    query: string,
    wanted: number,
    cursor?: string,
  ): Promise<Listed | undefined> {
    const { sessions } = this.agent!;
    let items: readonly AgentHistoryItem[] = [];
    let next = cursor;
    let rows = 0;
    for (;;) {
      const limit = Math.min(MAX_LIMIT, Math.max(this.pageSize, wanted - rows));
      const from = next ? { limit, cursor: next } : { limit };
      const page = query
        ? await sessions.search(query, from)
        : await sessions.query({ sort: SORT, ...from });
      if (ticket !== this.reads) {
        return undefined;
      }
      rows += page.items.length;
      items = joined(items, page.items.flatMap(itemsOf));
      next = page.has_more ? page.next_cursor : undefined;
      if ((items.length > 0 && rows >= wanted) || !next) {
        return { items, rows, cursor: next };
      }
    }
  }

  /** Publishes what was read for `query`. */
  private show(query: string, listed: Listed): void {
    this.shownQuery = query;
    if (query) {
      this.found = listed;
    } else {
      this.unsearched = listed;
    }
    this.applyDone();
    const { search } = this.state.getLatestValue();
    this.publish({
      items: this.items(),
      // A blank search typed since is answered by the whole list.
      searched: query || (search.trim() ? '' : search),
      status: 'ready',
      error: undefined,
      hasMore: listed.cursor !== undefined,
      isLoadingMore: false,
    });
  }

  /** The list shown, as the server said it. */
  private get listed(): Listed | undefined {
    return this.shownQuery ? this.found : this.unsearched;
  }

  /** The items to show: those of the list shown, with the changes laid over them. */
  private items(): readonly AgentHistoryItem[] {
    return changed(this.listed?.items ?? [], this.changes);
  }

  /** Shows a change, then sends it: kept once made, undone once refused. */
  private async change(
    id: string,
    to: Change['to'],
    send: (sessions: Sessions) => Promise<unknown>,
  ): Promise<boolean> {
    if (this.closed) {
      return false;
    }
    const change: Change = { id, to, done: false };
    this.changes = [...this.changes, change];
    this.publish({ items: this.items() });
    try {
      if (this.agent) {
        await send(this.agent.sessions);
      }
    } catch (error) {
      this.changes = this.changes.filter((one) => one !== change);
      const { status } = this.state.getLatestValue();
      // A read that failed while there was nothing to show no longer hides what is back.
      this.publishAnswer(
        status === 'failed'
          ? { error, status: this.statusOnceFailed(this.items()) }
          : { error },
      );
      return false;
    }
    change.done = true;
    this.applyDone();
    // A failed list goes on saying why.
    const { status } = this.state.getLatestValue();
    this.publishAnswer(status === 'failed' ? {} : { error: undefined });
    return true;
  }

  private publishAnswer(
    changes: Partial<Pick<AgentHistoryStateValue, 'error' | 'status'>>,
  ): void {
    if (!this.closed) {
      this.publish({ items: this.items(), ...changes });
    }
  }

  /**
   * Writes the changes made into both lists. All of them, in order: a read under way may bring
   * the conversations as they were, and an earlier change may be answered after a later one.
   */
  private applyDone(): void {
    const done = this.changes.filter((change) => change.done);
    const apply = (listed: Listed | undefined) =>
      listed && { ...listed, items: changed(listed.items, done) };
    this.unsearched = apply(this.unsearched);
    this.found = apply(this.found);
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
    this.shownQuery = '';
    const listed = this.unsearched;
    this.publish({
      items: this.items(),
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
    this.shownQuery = wanted;
    this.found = {
      items: items.filter((item) => item.title?.toLowerCase().includes(wanted)),
      rows: items.length,
      cursor: undefined,
    };
    this.publish({ items: this.items(), searched: text });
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

/** Whether `earlier`, shown again, would undo what `later` set. */
function overrides(earlier: Change, later: Change): boolean {
  const set = earlier.to;
  return (
    earlier.id === later.id &&
    set !== undefined &&
    Object.keys(later.to ?? {}).some((field) => field in set)
  );
}

/** `items` with `changes` made to them, in order. */
function changed(
  items: readonly AgentHistoryItem[],
  changes: readonly Change[],
): readonly AgentHistoryItem[] {
  return changes.reduce(
    (now, { id, to }) =>
      to
        ? now.map((item) =>
            item.id === id ? Object.freeze({ ...item, ...to }) : item,
          )
        : now.filter((item) => item.id !== id),
    items,
  );
}

/** `items` with the `next` page of them, by id: one that moved between pages is there once. */
function joined(
  items: readonly AgentHistoryItem[],
  next: readonly AgentHistoryItem[],
): readonly AgentHistoryItem[] {
  return [
    ...new Map([...items, ...next].map((item) => [item.id, item])).values(),
  ];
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
