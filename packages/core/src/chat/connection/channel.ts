import { StateStore } from '@stream-io/state-store';
import { agentsLoggerSystem, described } from '../../logger.js';
import { isMessage, shownInChannel, sorted, taken } from './channel-state.js';
import { type ChatConnection } from './connection.js';
import { ChatRequestError } from './errors.js';
import type {
  ChatChannelState,
  ChatEvent,
  ChatMessage,
  Listener,
  Subscription,
} from './types.js';

const logger = agentsLoggerSystem.getLogger('agents:stream');

/**
 * One channel of a `ChatConnection`: its messages in `state`, read with `watch` and
 * `loadOlder`, and kept current by the socket while the channel is watched.
 */
export class ChatChannel {
  readonly type: string;
  readonly id: string;
  readonly cid: string;
  readonly state = new StateStore<ChatChannelState>({
    messages: [],
    hasOlder: false,
    initialized: false,
  });

  private readonly connection: ChatConnection;
  private readonly handlers = new Map<string, Set<Listener>>();
  /** Events that arrived while a read was on its way, played again over what it brings. */
  private readonly reads = new Set<ChatEvent[]>();
  /** Bumped by each read of the latest page, so an older one that lands after it is dropped. */
  private generation = 0;
  private pageSize = 30;
  private active = 0;
  private disposed = false;
  private readonly failedListeners = new Set<(error: Error) => void>();

  constructor(connection: ChatConnection, type: string, id: string) {
    this.connection = connection;
    this.type = type;
    this.id = id;
    this.cid = `${type}:${id}`;
  }

  /** Whether a page of the channel has been read. */
  get initialized(): boolean {
    return this.state.getLatestValue().initialized;
  }

  /** @internal A refusal ends this connection. A reader needs another channel to continue. */
  onRefused(failed: (error: Error) => void): () => void {
    return this.connection.state.subscribe((state) => {
      if (state.kind === 'closed' && state.reason === 'refused') {
        failed(state.cause ?? new Error('Stream Chat refused the connection'));
      }
    });
  }

  /**
   * Calls `handler` with each event of `type` of this channel, just before `state` takes it in,
   * so whoever reads both hears of a change before it is published.
   */
  on(type: string, handler: Listener): Subscription {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(handler);
    return { unsubscribe: () => set.delete(handler) };
  }

  /**
   * Marks the channel as on screen until the returned function is called: it is read again each
   * time the socket comes back. `failed` hears of such a read that failed.
   */
  activate(failed?: (error: Error) => void): () => void {
    this.active += 1;
    if (failed) {
      this.failedListeners.add(failed);
    }
    let done = false;
    return () => {
      if (done) {
        return;
      }
      done = true;
      this.active -= 1;
      if (failed) {
        this.failedListeners.delete(failed);
      }
    };
  }

  /** Reads the latest page and follows the channel's events from now on. */
  async watch(limit: number = this.pageSize): Promise<void> {
    this.pageSize = limit;
    const generation = ++this.generation;
    const messages = await this.read({ limit }, true);
    if (generation !== this.generation || !messages || this.disposed) {
      return;
    }
    // Published once, with what arrived meanwhile taken in, so nothing shows the page without it.
    this.state.next(
      messages.missed.reduce(taken, {
        messages: messages.page,
        hasOlder: messages.fetched >= limit,
        initialized: true,
      }),
    );
  }

  /** Reads the page before the oldest message held. */
  async loadOlder(limit: number = this.pageSize): Promise<void> {
    const oldest = this.state.getLatestValue().messages[0]?.id;
    if (!oldest) {
      return this.watch(limit);
    }
    const generation = this.generation;
    const messages = await this.read({ limit, id_lt: oldest }, false);
    if (generation !== this.generation || !messages || this.disposed) {
      return;
    }
    const state = this.state.getLatestValue();
    const ids = new Set(state.messages.map(({ id }) => id));
    this.state.next(
      messages.missed.reduce(taken, {
        ...state,
        messages: [
          ...messages.page.filter(({ id }) => !ids.has(id)),
          ...state.messages,
        ],
        hasOlder: messages.fetched >= limit,
      }),
    );
  }

  /** Drops the messages `ids` from what is held, as a rewind hides them. */
  removeMessages(ids: Iterable<string>): void {
    const dropped = new Set(ids);
    const { messages } = this.state.getLatestValue();
    const kept = messages.filter(({ id }) => !dropped.has(id));
    if (kept.length !== messages.length) {
      this.state.partialNext({ messages: kept });
    }
  }

  /** @internal Lets go of the channel: it takes in nothing more, and is never read again. */
  dispose(): void {
    this.disposed = true;
    this.generation += 1;
  }

  /** @internal Reads the channel again after the socket came back, if it is on screen. */
  recover(): void {
    if (this.active === 0 || this.disposed) {
      return;
    }
    this.watch().catch((cause: unknown) => {
      const error = cause instanceof Error ? cause : new Error(String(cause));
      for (const failed of [...this.failedListeners]) {
        failed(error);
      }
    });
  }

  /** @internal One event of this channel from the socket. */
  received(event: ChatEvent): void {
    if (this.disposed) {
      return;
    }
    for (const read of this.reads) {
      read.push(event);
    }
    for (const type of [event.type, '*']) {
      for (const listener of [...(this.handlers.get(type) ?? [])]) {
        try {
          listener(event);
        } catch (cause) {
          logger.warn(`a chat channel listener threw (${described(cause)})`);
        }
      }
    }
    this.apply(event);
  }

  private async read(
    messages: { limit: number; id_lt?: string },
    watch: boolean,
  ): Promise<
    | { page: ChatMessage[]; fetched: number; missed: readonly ChatEvent[] }
    | undefined
  > {
    const missed: ChatEvent[] = [];
    this.reads.add(missed);
    try {
      const answer = await this.connection.post(
        `/api/v2/chat/channels/${encodeURIComponent(this.type)}/${encodeURIComponent(this.id)}/query`,
        { state: true, watch, presence: false, messages },
        { watch },
      );
      if (!Array.isArray(answer['messages'])) {
        throw new ChatRequestError(
          200,
          undefined,
          'Stream Chat sent a channel without its messages',
        );
      }
      const fetched = (answer['messages'] as unknown[]).filter(isMessage);
      return {
        page: sorted(fetched.filter(shownInChannel)),
        fetched: fetched.length,
        missed,
      };
    } finally {
      this.reads.delete(missed);
    }
  }

  /** Takes `event` in, publishing what it changed. */
  private apply(event: ChatEvent): void {
    const state = this.state.getLatestValue();
    const next = taken(state, event);
    if (next !== state) {
      this.state.next(next);
    }
  }
}
