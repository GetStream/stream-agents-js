import { StateStore } from '@stream-io/state-store';

import { RouterError } from '../errors/index.js';
import type { AgentHandle } from '../resources/handle.js';
import type { Sessions } from '../resources/sessions/sessions.js';
import { Conversations, type Change } from './conversations.js';
import { AgentHistoryList } from './list.js';
import { ListReader, NOTHING, type Source } from './reader.js';
import type {
  AgentHistoryListOptions,
  AgentHistoryStateOptions,
  AgentHistoryStateValue,
} from './types.js';

/**
 * An agent's past conversations as a history list shows them: read a page at a time, refreshed
 * with `reload()`, and renamed, pinned or deleted.
 *
 * ```ts
 * const history = AgentHistoryState.create(client.agent("support"));
 * const { items, status } = history.state.getLatestValue();
 * await history.rename(items[0]!.id, "Refund for March");
 *
 * const refunds = history.createList({ query: "refund" });
 * history.close();
 * ```
 *
 * `state` is always of every conversation. A search or a filter is a list of its own, made with
 * `createList`, and a change shows in all of them. A conversation that cannot be opened again,
 * having no channel, is left out. Every method reports a failure through the state, never by
 * throwing.
 */
export class AgentHistoryState {
  /** Everything it shows, as one value. */
  readonly state: StateStore<AgentHistoryStateValue>;
  private readonly source: Source;
  private readonly reader: ListReader;

  private constructor(
    agent: AgentHandle | undefined,
    options: AgentHistoryStateOptions = {},
  ) {
    this.source = {
      agent,
      conversations: new Conversations(),
      pageSize: options.pageSize,
    };
    this.state = new StateStore<AgentHistoryStateValue>(
      Object.freeze({ ...NOTHING, status: 'loading', changeError: undefined }),
    );
    this.reader = new ListReader(
      this.source,
      () => this.state.getLatestValue(),
      // Never `idle`, for it is always of every conversation.
      (changes) => this.publish(changes as Partial<AgentHistoryStateValue>),
    );
  }

  /** The history of `agent`'s conversations, which it starts reading at once. */
  static create(
    agent: AgentHandle,
    options: AgentHistoryStateOptions = {},
  ): AgentHistoryState {
    const history = new AgentHistoryState(agent, options);
    history.readAll();
    return history;
  }

  /**
   * A history with no agent behind it, for a component's story, a test or a design review: it
   * shows `value`. Its lists find those of its conversations with the query in their title, and
   * take no notice of a filter.
   */
  static preview(
    value: Partial<AgentHistoryStateValue> = {},
  ): AgentHistoryState {
    const history = new AgentHistoryState(undefined);
    history.source.conversations.add(value.items ?? [], 0);
    history.readAll();
    const { items } = history.state.getLatestValue();
    history.publish({ ...value, items });
    return history;
  }

  /**
   * A list of the conversations that `query` finds, that `filter` leaves, or both, which it starts
   * reading at once. It is open until it or the history is closed.
   */
  createList(options: AgentHistoryListOptions = {}): AgentHistoryList {
    return new AgentHistoryList(this.source, options);
  }

  /**
   * Reads its own list again, as many conversations as are loaded, keeping it meanwhile. The
   * others show what that says of the conversations they have, and those made with
   * `reloadsWithHistory` are read again too.
   */
  reload(): Promise<void> {
    this.source.conversations.reloadLists();
    return this.reader.reload();
  }

  /** Reads the next page, unless the list is being read again or has no more. */
  loadMore(): Promise<void> {
    return this.reader.loadMore();
  }

  /**
   * Gives a conversation another title, trimmed; a blank one is not sent. Like every change it
   * shows at once, in every list, and is undone if refused. True once the server has made it.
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

  /**
   * Stops following, and closes every list made with `createList`. Answers under way are ignored,
   * and no change is sent any more.
   */
  close(): void {
    this.source.conversations.close();
  }

  private readAll(): void {
    this.reader.ask({ query: '', filter: undefined });
  }

  /** Shows a change, then sends it: kept once made, undone once refused. */
  private async change(
    id: string,
    to: Change['to'],
    send: (sessions: Sessions) => Promise<unknown>,
  ): Promise<boolean> {
    const { agent, conversations } = this.source;
    if (conversations.isClosed) {
      return false;
    }
    const change = conversations.change(id, to);
    try {
      if (agent) {
        await send(agent.sessions);
      }
    } catch (error) {
      conversations.undo(change);
      this.answered(error);
      return false;
    }
    conversations.keep(change);
    this.answered(undefined);
    return true;
  }

  private answered(changeError: unknown): void {
    const isNews = changeError !== this.state.getLatestValue().changeError;
    if (isNews && !this.source.conversations.isClosed) {
      this.publish({ changeError });
    }
  }

  private publish(changes: Partial<AgentHistoryStateValue>): void {
    this.state.next(
      Object.freeze({ ...this.state.getLatestValue(), ...changes }),
    );
  }
}
