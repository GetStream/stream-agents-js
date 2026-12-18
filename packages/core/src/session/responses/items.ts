import type { StreamAgents } from '../../client/client.js';
import type { Schemas } from '../../client/client.js';
import { UnnamedTurnError } from '../../errors/index.js';

/** How many items are read per request while unwinding. */
const ITEM_PAGE = 200;

/**
 * The things one turn was made of, in the order they happened.
 *
 * Read rather than watched: this is what the backend wrote down, so it is the same whether
 * the conversation is still going or ended last week. Deltas are not here — a hundred
 * fragments of one sentence are the sentence — so a caller who wants to watch words arrive
 * reads `session.events()` and a caller who wants the shape of a turn reads this.
 */
export class Items {
  private readonly client: StreamAgents;
  private readonly sessionId: string;
  /** Empty for every turn in the session, set for one response's own items. */
  private readonly responseId: string;
  /** Set on one turn's items, whose empty `responseId` names no turn rather than every one. */
  private readonly turn: boolean;

  constructor(
    client: StreamAgents,
    sessionId: string,
    responseId = '',
    turn = false,
  ) {
    this.client = client.forSession();
    this.sessionId = sessionId;
    this.responseId = responseId;
    this.turn = turn;
  }

  /**
   * Yields every item, oldest first, fetching a page at a time.
   *
   * Paging is inside rather than outside because a conversation's length is not something
   * the caller chose: `for await (const item of session.responses.items.unwind())` reads a
   * turn or a thousand the same way.
   */
  async *unwind(
    options: { limit?: number } = {},
  ): AsyncGenerator<Schemas['AgentResponseItem']> {
    const limit = Math.min(options.limit ?? ITEM_PAGE, 1000);
    let cursor: string | undefined;
    while (true) {
      const page = await this.list({ limit, ...(cursor ? { cursor } : {}) });
      for (const item of page.items) {
        yield item;
      }
      if (!page.has_more || !page.next_cursor) {
        return;
      }
      cursor = page.next_cursor;
    }
  }

  /**
   * One page of items, for a caller doing its own paging.
   *
   * Fails with `UnnamedTurnError` for a turn the router gave no id.
   */
  async list(
    options: { limit?: number; cursor?: string } = {},
  ): Promise<Schemas['AgentResponseItemPage']> {
    // Without this, the request leaves response_id out and reads every turn in the session:
    // the whole conversation passed off as this turn's, or nothing at all for an incognito one.
    if (this.turn && !this.responseId) {
      throw new UnnamedTurnError();
    }
    return this.client.get('/v1/agents/sessions/{id}/responses/items', {
      path: { id: this.sessionId },
      query: {
        ...(this.responseId ? { response_id: this.responseId } : {}),
        limit: options.limit,
        cursor: options.cursor,
      },
    });
  }

  /** Everything in one array, for a conversation short enough to hold. */
  async all(): Promise<readonly Schemas['AgentResponseItem'][]> {
    const collected: Schemas['AgentResponseItem'][] = [];
    for await (const item of this.unwind()) {
      collected.push(item);
    }
    return collected;
  }
}
