import type { Schemas } from '../client/client.js';
import type { AgentHandle } from '../resources/handle.js';
import type { SessionSort } from '../resources/sessions/types.js';
import type { Conversations } from './conversations.js';
import type {
  AgentHistoryFilter,
  AgentHistoryItem,
  AgentHistoryListValue,
} from './types.js';

const PAGE_SIZE = 50;
/** The most rows the router answers one query with. */
const MAX_LIMIT = 200;
const SORT: readonly SessionSort[] = [
  { field: 'pinned' },
  { field: 'last_message_at' },
];

/** What any list shows, the history's own included. */
export type Shown = Pick<
  AgentHistoryListValue,
  'error' | 'hasMore' | 'isLoadingMore' | 'items' | 'status'
>;

export const NOTHING: Shown = Object.freeze({
  items: Object.freeze([]),
  status: 'idle',
  error: undefined,
  hasMore: false,
  isLoadingMore: false,
});

/** Which conversations a list is of: every one with a blank query and no filter. */
export type Question = {
  readonly query: string;
  readonly filter: AgentHistoryFilter | undefined;
};

/** Where a history's lists read from, and what they read into. */
export type Source = {
  /** None for a preview, whose lists are found among the conversations there are. */
  readonly agent: AgentHandle | undefined;
  readonly conversations: Conversations;
  readonly pageSize: number | undefined;
};

/** Which conversations were read, how many rows they took, and where the next page starts. */
type Listed = {
  readonly ids: readonly string[];
  /** Rows read, those left out of `ids` included. */
  readonly rows: number;
  readonly cursor: string | undefined;
};

/** Reads one list of a history's conversations, a page at a time. */
export class ListReader {
  /** Whether what is shown does not answer the question yet. */
  isSearching = false;
  private readonly source: Source;
  private readonly pageSize: number;
  private readonly value: () => Shown;
  private readonly publish: (changes: Partial<Shown>) => void;
  private question: Question | undefined;
  /** `question` as text, to tell one from another. */
  private key: string | undefined;
  /** What was read, and the `key` it answers. */
  private listed: (Listed & { readonly key: string | undefined }) | undefined;
  /** The number of the read under way. An answer to any other one is dropped. */
  private reading: number | undefined;
  /** Whether what was read is to be replaced, so that it gets no more pages. */
  private isReplacing = false;
  /** The latest `loadMore`, answered again while it is under way. */
  private loadingMore: Promise<void> | undefined;
  private pause: ReturnType<typeof setTimeout> | undefined;
  private isClosed: boolean;
  private readonly reloadsWithHistory: boolean;

  /**
   * `value` is what is shown, which `publish` changes. With `reloadsWithHistory` it is read again
   * whenever the history's own list is.
   */
  constructor(
    source: Source,
    value: () => Shown,
    publish: (changes: Partial<Shown>) => void,
    reloadsWithHistory = false,
  ) {
    this.source = source;
    this.pageSize = Math.min(MAX_LIMIT, source.pageSize ?? PAGE_SIZE);
    this.value = value;
    this.publish = publish;
    this.reloadsWithHistory = reloadsWithHistory;
    this.isClosed = source.conversations.isClosed;
    source.conversations.follow(this);
  }

  /** Reads for `question`, after a pause if one is given, or for nothing without one. */
  ask(question: Question | undefined, pauseMs = 0): void {
    if (this.isClosed) {
      return;
    }
    const key = question && JSON.stringify(question);
    if (key === this.key) {
      this.publish({});
      return;
    }
    clearTimeout(this.pause);
    this.question = question;
    this.key = key;
    this.reading = undefined;
    if (!question) {
      this.listed = undefined;
      this.isSearching = false;
      this.publish(NOTHING);
      return;
    }
    if (!this.source.agent) {
      const ids = this.source.conversations.titled(question.query);
      this.show({ ids, rows: ids.length, cursor: undefined });
      return;
    }
    this.isReplacing = true;
    this.isSearching = true;
    this.publish({
      isLoadingMore: false,
      status: this.listed ? 'ready' : 'loading',
    });
    const start = () => {
      if (question === this.question && !this.reading && !this.isClosed) {
        void this.read(question);
      }
    };
    if (pauseMs > 0) {
      this.pause = setTimeout(start, pauseMs);
    } else {
      // Not before this turn is over: a query and a filter changed together are one read.
      void Promise.resolve().then(start);
    }
  }

  reload(): Promise<void> {
    if (this.isClosed || !this.question || !this.source.agent) {
      return Promise.resolve();
    }
    clearTimeout(this.pause);
    const { status } = this.value();
    this.publish({
      isLoadingMore: false,
      status: status === 'failed' ? 'loading' : status,
    });
    return this.read(this.question);
  }

  /** The history is being read again. */
  onHistoryReload(): void {
    // Without a read since the question changed, one is about to begin.
    if (this.reloadsWithHistory && this.reading !== undefined) {
      void this.reload();
    }
  }

  loadMore(): Promise<void> {
    if (this.value().isLoadingMore) {
      return this.loadingMore ?? Promise.resolve();
    }
    const cursor = this.listed?.cursor;
    if (this.isClosed || this.isReplacing || !this.question || !cursor) {
      return Promise.resolve();
    }
    this.loadingMore = this.readMore(this.question, cursor);
    return this.loadingMore;
  }

  /** Shows the conversations read as they now are. */
  refresh(): void {
    const items = this.items();
    const { items: before, status } = this.value();
    if (!this.listed || isSame(items, before)) {
      return;
    }
    // A read that failed with nothing to show no longer hides what is back.
    const isBack = status === 'failed' && items.length > 0;
    this.publish(isBack ? { items, status: 'ready' } : { items });
  }

  close(): void {
    this.isClosed = true;
    this.reading = undefined;
    clearTimeout(this.pause);
    this.source.conversations.unfollow(this);
    if (this.value().isLoadingMore) {
      this.publish({ isLoadingMore: false });
    }
  }

  /**
   * Reads for `question` from the start, as many rows as are loaded, replacing what is shown once
   * answered.
   */
  private async read(question: Question): Promise<void> {
    const reading = this.startRead();
    this.isReplacing = true;
    const isAgain = this.listed?.key === this.key;
    const wanted = isAgain ? (this.listed?.rows ?? 0) : 0;
    try {
      const listed = await this.fetch(reading, question, wanted);
      if (listed) {
        this.show(listed);
      }
    } catch (error) {
      if (reading === this.reading) {
        this.isReplacing = false;
        this.isSearching = false;
        // What there was answers something else.
        this.listed = isAgain ? this.listed : undefined;
        this.fail(error);
      }
    }
  }

  private async readMore(question: Question, cursor: string): Promise<void> {
    const reading = this.startRead();
    this.publish({ isLoadingMore: true });
    try {
      const next = await this.fetch(reading, question, 0, cursor);
      if (next) {
        this.show({
          ids: [...new Set([...(this.listed?.ids ?? []), ...next.ids])],
          rows: (this.listed?.rows ?? 0) + next.rows,
          cursor: next.cursor,
        });
      }
    } catch (error) {
      if (reading === this.reading) {
        this.fail(error);
      }
    }
  }

  private startRead(): number {
    this.reading = this.source.conversations.startRead();
    return this.reading;
  }

  /**
   * The next conversations that can be opened, from `cursor` on: a page of them, or as many as
   * take `wanted` rows, which may be more than the router answers at once. It reads past pages
   * that have none. Undefined once a later read has replaced this one.
   */
  private async fetch(
    reading: number,
    { filter, query }: Question,
    wanted: number,
    cursor?: string,
  ): Promise<Listed | undefined> {
    const { agent, conversations } = this.source;
    const { sessions } = agent!;
    const found = new Map<string, AgentHistoryItem>();
    let next = cursor;
    let rows = 0;
    for (;;) {
      const from = {
        limit: Math.min(MAX_LIMIT, Math.max(this.pageSize, wanted - rows)),
        ...(filter && { filter }),
        ...(next && { cursor: next }),
      };
      const page = query
        ? await sessions.search(query, from)
        : await sessions.query({ sort: SORT, ...from });
      if (reading !== this.reading) {
        return undefined;
      }
      rows += page.items.length;
      page.items.flatMap(itemsOf).forEach((item) => found.set(item.id, item));
      next = page.has_more ? page.next_cursor : undefined;
      if ((found.size > 0 && rows >= wanted) || !next) {
        conversations.add([...found.values()], reading);
        return { ids: [...found.keys()], rows, cursor: next };
      }
    }
  }

  /** Shows what was read for the question, and what it says of them in every other list. */
  private show(listed: Listed): void {
    this.listed = { ...listed, key: this.key };
    this.isReplacing = false;
    this.isSearching = false;
    this.publish({
      items: this.items(),
      status: 'ready',
      error: undefined,
      hasMore: listed.cursor !== undefined,
      isLoadingMore: false,
    });
    this.source.conversations.refresh();
  }

  private fail(error: unknown): void {
    const { items: before } = this.value();
    const now = this.items();
    // The same ones as long as they say the same: a view asks for more as they change.
    const items = isSame(now, before) ? before : now;
    this.publish({
      items,
      status: items.length > 0 ? 'ready' : 'failed',
      error,
      hasMore: this.listed?.cursor !== undefined,
      isLoadingMore: false,
    });
  }

  private items(): readonly AgentHistoryItem[] {
    return this.source.conversations.items(this.listed?.ids ?? []);
  }
}

/** Whether two lists say the same, in the same order. */
function isSame(
  items: readonly AgentHistoryItem[],
  others: readonly AgentHistoryItem[],
): boolean {
  return (
    items.length === others.length &&
    items.every((item, at) => {
      const other = others[at]!;
      return (
        item === other ||
        (item.id === other.id &&
          item.title === other.title &&
          item.isPinned === other.isPinned &&
          item.lastActiveAt.getTime() === other.lastActiveAt.getTime())
      );
    })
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
