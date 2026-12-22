import type { AgentHistoryItem } from './types.js';

/** A change of one conversation, shown before the server has answered it. */
export type Change = {
  readonly id: string;
  /** What it sets, or undefined for a conversation deleted. */
  readonly to:
    Partial<Pick<AgentHistoryItem, 'title' | 'isPinned'>> | undefined;
  /** The latest read begun by when the server had made it. Those that begin later have it. */
  madeAt?: number;
};

/** What is told of the conversations: one list of them. */
interface Follower {
  /** Some of them have changed. */
  refresh(): void;
  /** The history's own list is being read again. */
  onHistoryReload(): void;
  close(): void;
}

/**
 * The conversations of one history, by id: what the server said of each, and the changes laid
 * over that. Its lists hold only ids, so what one of them reads, and every change, shows in all.
 */
export class Conversations {
  /** What the server said of each, and the number of the read that did. */
  private readonly said = new Map<
    string,
    { readonly item: AgentHistoryItem; readonly read: number }
  >();
  /**
   * The changes of each, oldest first. What the server said is kept apart from them, so a refused
   * one is undone by leaving it out.
   */
  private readonly changes = new Map<string, readonly Change[]>();
  private readonly followers = new Set<Follower>();
  private reads = 0;
  private closed = false;

  get isClosed(): boolean {
    return this.closed;
  }

  follow(follower: Follower): void {
    this.followers.add(follower);
  }

  unfollow(follower: Follower): void {
    this.followers.delete(follower);
  }

  /** Closes every list of them, and those made later. */
  close(): void {
    this.closed = true;
    [...this.followers].forEach((follower) => follower.close());
  }

  /** The number of a read that begins now, higher than any before it. */
  startRead(): number {
    return ++this.reads;
  }

  /** Takes what `read` said, but not over what a read that began later did. */
  add(items: readonly AgentHistoryItem[], read: number): void {
    for (const item of items) {
      if (read >= (this.said.get(item.id)?.read ?? 0)) {
        this.said.set(item.id, { item, read });
      }
    }
  }

  /** Has every list show the conversations as they now are. */
  refresh(): void {
    [...this.followers].forEach((follower) => follower.refresh());
  }

  /** Has the lists that are read again with the history's own be so. */
  reloadLists(): void {
    [...this.followers].forEach((follower) => follower.onHistoryReload());
  }

  /** Those of `ids` that aren't deleted, pinned first and then newest first. */
  items(ids: Iterable<string>): readonly AgentHistoryItem[] {
    return Object.freeze(
      [...ids]
        .flatMap((id) => this.item(id) ?? [])
        .sort(
          (a, b) =>
            Number(b.isPinned) - Number(a.isPinned) ||
            b.lastActiveAt.getTime() - a.lastActiveAt.getTime(),
        ),
    );
  }

  /** The ids of all that have `text` in their title, in either case. */
  titled(text: string): string[] {
    const wanted = text.toLowerCase();
    return this.items(this.said.keys())
      .filter(({ title }) => (title ?? '').toLowerCase().includes(wanted))
      .map(({ id }) => id);
  }

  /** Shows a change, to be kept with `keep` or undone with `undo`. */
  change(id: string, to: Change['to']): Change {
    const change: Change = { id, to };
    this.changes.set(id, [...(this.changes.get(id) ?? []), change]);
    this.refresh();
    return change;
  }

  /** The server has made `change`. */
  keep(change: Change): void {
    change.madeAt = this.reads;
    this.refresh();
  }

  /** The server has refused `change`. */
  undo(change: Change): void {
    const others = this.changes.get(change.id)?.filter((one) => one !== change);
    this.changes.set(change.id, others ?? []);
    this.refresh();
  }

  /** One of them with its changes, or undefined once it is deleted. */
  private item(id: string): AgentHistoryItem | undefined {
    const said = this.said.get(id);
    if (!said) {
      return undefined;
    }
    let { item } = said;
    const laid: Change[] = [];
    for (const change of this.changes.get(id) ?? []) {
      // One already in what the server said is laid over it again only after an earlier change of
      // the same field, which would otherwise show in place of it.
      const isIn = change.madeAt !== undefined && change.madeAt < said.read;
      if (isIn && !laid.some((earlier) => overrides(earlier, change))) {
        continue;
      }
      if (!change.to) {
        return undefined;
      }
      laid.push(change);
      item = Object.freeze({ ...item, ...change.to });
    }
    return item;
  }
}

/** Whether `earlier` sets a field that `later` does. */
function overrides(earlier: Change, later: Change): boolean {
  const set = earlier.to ?? {};
  return Object.keys(later.to ?? {}).some((field) => field in set);
}
