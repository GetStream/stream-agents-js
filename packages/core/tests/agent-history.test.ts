import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import {
  type AgentHistoryItem,
  type AgentHistoryList,
  AgentHistoryState,
  type AgentHistoryStateOptions,
  type Schemas,
  StreamAgents,
} from '../src/index.js';
import { settle, useFakeClock } from './clock.js';
import { type Reply, TestRouter } from './router.js';

const QUERY = '/v1/agents/sessions/query';

/** A stored conversation, answered last on the `day` of January it is given. */
function session(
  id: string,
  day = 1,
  over: {
    [Key in keyof Schemas['Session']]?: Schemas['Session'][Key] | undefined;
  } = {},
): Schemas['Session'] {
  // An `undefined` in `over` leaves the field out of the JSON the router sends.
  return {
    id,
    call_id: '',
    call_type: '',
    user_id: 'jlahey',
    agent_id: 'docs',
    state: 'ended',
    modality: 'text',
    created_at: '2026-01-01T00:00:00Z',
    last_response_at: new Date(Date.UTC(2026, 0, day)).toISOString(),
    conversation_id: `agent:${id}`,
    title: id,
    ...over,
  } as Schemas['Session'];
}

function page(items: Schemas['Session'][], next?: string): Reply {
  return {
    body: {
      items,
      has_more: next !== undefined,
      ...(next === undefined ? {} : { next_cursor: next }),
    } satisfies Schemas['SessionPage'],
  };
}

const failure: Reply = {
  status: 400,
  body: {
    error: {
      message: 'no',
      type: 'invalid_request',
      code: 'bad_request',
      doc_url: 'https://getstream.io/agents/docs/api/errors/#bad_request',
    },
  },
};

/** The `$q` a query was sent with, if it was a search. */
function searchedFor(body: unknown): string | undefined {
  return (body as { filter: { text?: { $q: string } } }).filter.text?.$q;
}

/** A reply held back until the test lets it go. */
function held(): { reply: Promise<Reply>; answer: (reply: Reply) => void } {
  let answer: (reply: Reply) => void = () => undefined;
  const reply = new Promise<Reply>((resolve) => {
    answer = resolve;
  });
  return { reply, answer };
}

async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 500 && !done(); i++) {
    await settle();
  }
  assert.ok(done(), 'it never happened');
}

describe('the agent history', () => {
  let router: TestRouter;
  let api: StreamAgents;
  let history: AgentHistoryState;

  beforeEach(async () => {
    router = await TestRouter.start();
    api = new StreamAgents({ url: router.url, customerId: 'local' });
  });

  afterEach(async () => {
    history.close();
    await router.stop();
  });

  const value = () => history.state.getLatestValue();
  const ids = () => value().items.map((item) => item.id);
  const bodies = () => router.requestsTo('POST', QUERY).map((one) => one.body);

  /** Makes the history and waits for its first read to be over. */
  async function read(options?: AgentHistoryStateOptions): Promise<void> {
    history = AgentHistoryState.create(api.agent('docs'), options);
    await until(() => value().status !== 'loading');
  }

  it('reads pinned first, then newest', async () => {
    router.serve(
      'POST',
      QUERY,
      page([
        session('old', 2),
        session('pinned', 1, { pinned_at: '2026-01-01T00:00:00Z' }),
        session('new', 3),
      ]),
    );

    history = AgentHistoryState.create(api.agent('docs'));
    assert.equal(value().status, 'loading');
    await until(() => value().status === 'ready');

    assert.deepEqual(bodies(), [
      {
        filter: { agent: 'docs' },
        sort: [{ field: 'pinned' }, { field: 'last_message_at' }],
        limit: 50,
      },
    ]);
    assert.deepEqual(ids(), ['pinned', 'new', 'old']);
    assert.deepEqual(
      value().items.map((item) => item.isPinned),
      [true, false, false],
    );
    assert.equal(value().hasMore, false);
  });

  it('dates a conversation by its last response, else by when it began', async () => {
    router.serve(
      'POST',
      QUERY,
      page([
        session('answered', 5),
        session('unanswered', 1, {
          last_response_at: undefined,
          created_at: '2026-01-03T00:00:00Z',
          title: undefined,
        }),
      ]),
    );

    await read();

    assert.deepEqual(value().items, [
      {
        id: 'answered',
        title: 'answered',
        isPinned: false,
        lastActiveAt: new Date('2026-01-05T00:00:00Z'),
      },
      {
        id: 'unanswered',
        title: undefined,
        isPinned: false,
        lastActiveAt: new Date('2026-01-03T00:00:00Z'),
      },
    ]);
  });

  it('leaves out sessions without a conversation, and reads on past a page of only those', async () => {
    router.serve('POST', QUERY, (_, calls) =>
      calls === 0
        ? page([session('call', 2, { conversation_id: undefined })], 'c2')
        : page([session('chat')]),
    );

    await read();

    assert.equal(bodies().length, 2);
    assert.equal((bodies()[1] as { cursor: string }).cursor, 'c2');
    assert.equal(value().items.length, 1);
  });

  it('loads more once at a time, without a conversation twice', async () => {
    router.serve('POST', QUERY, (_, calls) =>
      calls === 0
        ? page([session('a', 3), session('b', 2)], 'c2')
        : page([session('b', 2), session('c', 1)]),
    );
    await read();
    assert.equal(value().hasMore, true);

    const first = history.loadMore();
    const second = history.loadMore();
    assert.equal(value().isLoadingMore, true);
    await Promise.all([first, second]);

    assert.equal(bodies().length, 2);
    assert.equal((bodies()[1] as { cursor: string }).cursor, 'c2');
    assert.deepEqual(ids(), ['a', 'b', 'c']);
    assert.equal(value().isLoadingMore, false);
    assert.equal(value().hasMore, false);
  });

  it('keeps the very same items when a page or a refresh fails', async () => {
    router.serve('POST', QUERY, (_, calls) =>
      calls === 0 ? page([session('a')], 'c2') : failure,
    );
    await read();
    const { items } = value();

    // Other ones would have whoever loads more as the list changes ask for the page again.
    await history.loadMore();
    assert.ok(value().error);
    assert.equal(value().items, items);
    await history.reload();
    assert.equal(value().items, items);
    assert.equal(value().hasMore, true);
  });

  it('drops more of a list since replaced', async () => {
    const more = held();
    router.serve('POST', QUERY, (_, calls) => {
      if (calls === 1) {
        return more.reply;
      }
      return page([session('a')], 'c2');
    });
    await read();

    const loading = history.loadMore();
    await until(() => bodies().length === 2);
    await history.reload();
    assert.equal(value().isLoadingMore, false);
    more.answer(page([session('stale')]));
    await loading;

    assert.deepEqual(ids(), ['a']);
    assert.equal(value().hasMore, true);
  });

  it('keeps what is shown while refreshing, and rereads as many', async () => {
    const rows = (from: number, count: number) =>
      Array.from({ length: count }, (_, i) => session(`s${from + i}`));
    router.serve('POST', QUERY, (_, calls) =>
      calls === 0 ? page(rows(0, 50), 'c2') : page(rows(50, 30)),
    );
    await read();
    await history.loadMore();
    assert.equal(value().items.length, 80);

    const refreshing = history.reload();
    assert.equal(value().status, 'ready');
    assert.equal(value().items.length, 80);
    await refreshing;

    assert.equal((bodies()[2] as { limit: number }).limit, 80);
  });

  it('says why a first read failed, and recovers', async () => {
    router.serve('POST', QUERY, (_, calls) =>
      calls === 0 ? failure : page([session('a')]),
    );

    await read();
    assert.equal(value().status, 'failed');
    assert.ok(value().error);
    await history.reload();

    assert.equal(value().status, 'ready');
    assert.equal(value().error, undefined);
    assert.deepEqual(ids(), ['a']);
  });

  it('keeps the list when a refresh fails', async () => {
    router.serve('POST', QUERY, (_, calls) =>
      calls === 0 ? page([session('a')]) : failure,
    );
    await read();

    await history.reload();

    assert.equal(value().status, 'ready');
    assert.ok(value().error);
    assert.deepEqual(ids(), ['a']);
  });

  it('ignores answers once closed', async () => {
    const slow = held();
    router.serve('POST', QUERY, () => slow.reply);
    history = AgentHistoryState.create(api.agent('docs'));
    await until(() => bodies().length === 1);
    const before = value();

    history.close();
    slow.answer(page([session('a')]));
    await history.reload();
    for (let i = 0; i < 5; i++) {
      await settle();
    }

    assert.equal(value(), before);
    assert.equal(bodies().length, 1);
  });

  const limits = () =>
    bodies().map((body) => (body as { limit: number }).limit);

  it('rereads as many rows as it read, those left out included', async () => {
    const mixed = (name: string) => [
      session(name),
      session(`${name}-call`, 1, { conversation_id: undefined }),
    ];
    const calls = [
      session('call-1', 1, { conversation_id: undefined }),
      session('call-2', 1, { conversation_id: undefined }),
    ];
    router.serve('POST', QUERY, (request) => {
      const { cursor, limit } = request.body as {
        cursor?: string;
        limit: number;
      };
      if (limit > 2) {
        return page([...calls, ...mixed('a'), ...mixed('b')], 'c4');
      }
      if (!cursor) {
        return page(calls, 'c2');
      }
      return cursor === 'c2' ? page(mixed('a'), 'c3') : page(mixed('b'), 'c4');
    });
    await read({ pageSize: 2 });
    await history.loadMore();

    await history.reload();
    await history.reload();

    assert.deepEqual(limits(), [2, 2, 2, 6, 6]);
  });

  it('asks for no more than 200 at once', async () => {
    router.serve(
      'POST',
      QUERY,
      page(
        Array.from({ length: 200 }, (_, i) => session(`s${i}`)),
        'c2',
      ),
    );
    await read({ pageSize: 500 });

    await history.loadMore();
    await history.reload();

    assert.deepEqual(limits(), [200, 200, 200, 200]);
  });

  it('keeps every loaded conversation as it rereads more than 200', async () => {
    const all = Array.from({ length: 260 }, (_, i) => session(`s${i}`));
    router.serve('POST', QUERY, (request) => {
      const { cursor, limit } = request.body as {
        cursor?: string;
        limit: number;
      };
      const from = Number(cursor ?? 0);
      const to = from + limit;
      return page(
        all.slice(from, to),
        to < all.length ? String(to) : undefined,
      );
    });
    await read({ pageSize: 120 });
    await history.loadMore();
    assert.equal(ids().length, 240);

    all.unshift(session('new', 2));
    await history.reload();

    assert.deepEqual(limits(), [120, 120, 200, 120]);
    assert.equal(ids()[0], 'new');
    assert.equal(ids().length, 261);
    assert.equal(value().hasMore, false);
  });

  it('shows a conversation once that moved between the pages of a reread', async () => {
    const all = Array.from({ length: 400 }, (_, i) => session(`s${i}`));
    router.serve('POST', QUERY, (request, calls) => {
      const from = Number((request.body as { cursor?: string }).cursor ?? 0);
      // Between the two pages of the reread, the last row of the first one goes down.
      const shift = calls === 3 ? 1 : 0;
      return page(all.slice(from - shift, from + 200), String(from + 200));
    });
    await read({ pageSize: 200 });
    await history.loadMore();

    await history.reload();

    assert.equal(ids().length, 400);
    assert.equal(new Set(ids()).size, 400);
  });

  it('keeps the list and its next page when loading more fails', async () => {
    router.serve('POST', QUERY, (_, calls) => {
      if (calls === 1) {
        return failure;
      }
      return calls === 0 ? page([session('a', 2)], 'c2') : page([session('b')]);
    });
    await read();

    await history.loadMore();
    assert.equal(value().isLoadingMore, false);
    assert.equal(value().status, 'ready');
    assert.ok(value().error);
    assert.equal(value().hasMore, true);
    assert.deepEqual(ids(), ['a']);
    await history.loadMore();

    assert.deepEqual(ids(), ['a', 'b']);
    assert.equal(value().error, undefined);
  });

  it('fails when a refresh or a next page fails with nothing to show', async () => {
    router.serve('POST', QUERY, (_, calls) =>
      calls === 0 ? page([]) : failure,
    );
    await read();
    await history.reload();
    assert.equal(value().status, 'failed');

    history.close();
    router.serve('DELETE', '/v1/agents/sessions/a', { status: 204 });
    router.serve('POST', QUERY, (_, calls) =>
      calls === 0 ? page([session('a')], 'c2') : failure,
    );
    await read();
    assert.equal(await history.delete('a'), true);
    assert.equal(value().status, 'ready');
    await history.loadMore();
    assert.equal(value().status, 'failed');
    assert.equal(value().hasMore, true);
  });

  it('is not left loading more once closed', async () => {
    const slow = held();
    router.serve('POST', QUERY, (_, calls) =>
      calls === 0 ? page([session('a')], 'c2') : slow.reply,
    );
    await read();
    const loading = history.loadMore();

    history.close();
    assert.equal(value().isLoadingMore, false);
    slow.answer(page([session('b')]));
    await loading;

    assert.deepEqual(ids(), ['a']);
  });

  describe('changed', () => {
    const refusal: Reply = { ...failure, status: 500 };
    const done: Reply = { status: 204 };
    const titles = () => value().items.map((item) => item.title);
    const path = (id: string) => `/v1/agents/sessions/${id}`;
    const patches = (id: string) =>
      router.requestsTo('PATCH', path(id)).map((one) => one.body);

    it('renames at once, and puts the title back when refused', async () => {
      const slow = held();
      router.serve('POST', QUERY, page([session('a')]));
      router.serve('PATCH', path('a'), () => slow.reply);
      await read();

      const renaming = history.rename('a', 'Refunds');
      assert.deepEqual(titles(), ['Refunds']);
      slow.answer(refusal);

      assert.equal(await renaming, false);
      assert.deepEqual(titles(), ['a']);
      assert.ok(value().changeError);
      assert.equal(value().error, undefined);
      assert.equal(value().status, 'ready');
    });

    it('trims a title, and sends no blank one', async () => {
      router.serve('POST', QUERY, page([session('a')]));
      router.serve('PATCH', path('a'), { body: session('a') });
      await read();

      assert.equal(await history.rename('a', '  '), false);
      assert.deepEqual(patches('a'), []);
      assert.deepEqual(titles(), ['a']);
      assert.equal(await history.rename('a', ' Refunds '), true);

      assert.deepEqual(patches('a'), [{ title: 'Refunds' }]);
      assert.deepEqual(titles(), ['Refunds']);
    });

    it('moves a pinned conversation to the top, and back when refused', async () => {
      const slow = held();
      router.serve('POST', QUERY, page([session('a', 2), session('b', 1)]));
      router.serve('PATCH', path('b'), (_, calls) =>
        calls === 0 ? slow.reply : { body: session('b') },
      );
      await read();

      const pinning = history.setPinned('b', true);
      assert.deepEqual(ids(), ['b', 'a']);
      assert.equal(value().items[0]?.isPinned, true);
      slow.answer(refusal);
      assert.equal(await pinning, false);
      assert.deepEqual(ids(), ['a', 'b']);

      assert.equal(await history.setPinned('b', true), true);
      assert.deepEqual(ids(), ['b', 'a']);
      assert.equal(await history.setPinned('b', false), true);
      assert.deepEqual(ids(), ['a', 'b']);
      assert.deepEqual(patches('b'), [
        { pinned: true },
        { pinned: true },
        { pinned: false },
      ]);
    });

    it('deletes at once, and puts it back in its place when refused', async () => {
      const slow = held();
      router.serve(
        'POST',
        QUERY,
        page([session('a', 3), session('b', 2), session('c', 1)]),
      );
      router.serve('DELETE', path('b'), (_, calls) =>
        calls === 0 ? slow.reply : done,
      );
      await read();

      const deleting = history.delete('b');
      assert.deepEqual(ids(), ['a', 'c']);
      slow.answer(refusal);
      assert.equal(await deleting, false);
      assert.deepEqual(ids(), ['a', 'b', 'c']);

      assert.equal(await history.delete('b'), true);
      assert.deepEqual(ids(), ['a', 'c']);
    });

    it('shows a conversation whose delete is refused, though a refresh failed meanwhile', async () => {
      const slow = held();
      router.serve('POST', QUERY, (_, calls) =>
        calls === 0 ? page([session('a')]) : failure,
      );
      router.serve('DELETE', path('a'), () => slow.reply);
      await read();

      const deleting = history.delete('a');
      await history.reload();
      assert.equal(value().status, 'failed');
      slow.answer(refusal);
      assert.equal(await deleting, false);
      assert.deepEqual([value().status, ids()], ['ready', ['a']]);
      assert.ok(value().changeError);
    });

    it('counts a delete of a conversation already gone as done', async () => {
      router.serve('POST', QUERY, page([session('a', 2), session('b', 1)]));
      router.serve('DELETE', path('a'), { ...failure, status: 404 });
      await read();

      assert.equal(await history.delete('a'), true);
      assert.deepEqual(ids(), ['b']);
      assert.equal(value().changeError, undefined);
    });

    it('keeps a change over a refresh that began before it', async () => {
      const slow = held();
      const rows = [session('a', 3), session('b', 2)];
      router.serve('POST', QUERY, (_, calls) => {
        if (calls === 1) {
          return slow.reply;
        }
        return calls === 0
          ? page(rows)
          : page([session('b', 2, { title: 'elsewhere' })]);
      });
      router.serve('DELETE', path('a'), done);
      router.serve('PATCH', path('b'), { body: session('b') });
      await read();

      const refreshing = history.reload();
      await until(() => bodies().length === 2);
      assert.equal(await history.delete('a'), true);
      assert.equal(await history.rename('b', 'Refunds'), true);
      slow.answer(page(rows));
      await refreshing;
      assert.deepEqual(titles(), ['Refunds']);

      await history.reload();
      assert.deepEqual(titles(), ['elsewhere']);
    });

    it('keeps a change under way over a page added meanwhile', async () => {
      const slow = held();
      router.serve('POST', QUERY, (_, calls) =>
        calls === 0
          ? page([session('a', 3), session('b', 2)], 'c2')
          : page([session('b', 2), session('c', 1)]),
      );
      router.serve('PATCH', path('b'), () => slow.reply);
      await read();

      const renaming = history.rename('b', 'Refunds');
      await history.loadMore();
      assert.deepEqual(titles(), ['a', 'Refunds', 'c']);
      slow.answer(refusal);
      await renaming;

      assert.deepEqual(titles(), ['a', 'b', 'c']);
    });

    it('shows what a later read said once a change is refused', async () => {
      const slow = held();
      router.serve('POST', QUERY, (_, calls) =>
        page([session('a', 1, { title: calls === 0 ? 'old' : 'newer' })]),
      );
      router.serve('PATCH', path('a'), () => slow.reply);
      await read();

      const renaming = history.rename('a', 'Refunds');
      await history.reload();
      assert.deepEqual(titles(), ['Refunds']);
      slow.answer(refusal);
      await renaming;

      assert.deepEqual(titles(), ['newer']);
    });

    it('keeps a later change of the same conversation when the first is refused', async () => {
      const first = held();
      const second = held();
      router.serve('POST', QUERY, page([session('a', 2), session('b', 1)]));
      router.serve('PATCH', path('b'), (_, calls) =>
        calls === 0 ? first.reply : second.reply,
      );
      await read();

      const renaming = history.rename('b', 'first');
      await until(() => patches('b').length === 1);
      const again = history.rename('b', 'second');
      const pinning = history.setPinned('b', true);
      first.answer(refusal);
      assert.equal(await renaming, false);
      assert.deepEqual(titles(), ['second', 'a']);
      second.answer({ body: session('b') });

      assert.deepEqual(await Promise.all([again, pinning]), [true, true]);
      assert.deepEqual(titles(), ['second', 'a']);
      assert.equal(value().changeError, undefined);
    });

    it('ends at the later of two titles, though the first is answered last', async () => {
      const first = held();
      router.serve('POST', QUERY, (_, calls) =>
        page([session('a', 1, { title: calls === 0 ? 'a' : 'second' })]),
      );
      router.serve('PATCH', path('a'), (_, calls) =>
        calls === 0 ? first.reply : { body: session('a') },
      );
      await read();

      const renaming = history.rename('a', 'first');
      await until(() => patches('a').length === 1);
      await history.rename('a', 'second');
      await history.reload();
      assert.deepEqual(titles(), ['second']);
      first.answer({ body: session('a') });

      assert.equal(await renaming, true);
      assert.deepEqual(titles(), ['second']);
    });

    it('forgets a title a later read has, though a pin is still unanswered', async () => {
      const slow = held();
      router.serve('POST', QUERY, (_, calls) =>
        page([session('a', 1, { title: calls === 0 ? 'a' : 'elsewhere' })]),
      );
      router.serve('PATCH', path('a'), (_, calls) =>
        calls === 0 ? slow.reply : { body: session('a') },
      );
      await read();

      const pinning = history.setPinned('a', true);
      await until(() => patches('a').length === 1);
      await history.rename('a', 'Refunds');
      await history.reload();
      assert.deepEqual(titles(), ['elsewhere']);
      slow.answer({ body: session('a') });

      assert.equal(await pinning, true);
      assert.deepEqual(titles(), ['elsewhere']);
    });

    it('says why a change was refused until one is made, whatever is read', async () => {
      router.serve('POST', QUERY, page([session('a')]));
      router.serve('PATCH', path('a'), (_, calls) =>
        calls === 0 ? refusal : { body: session('a') },
      );
      await read();

      await history.rename('a', 'Refunds');
      await history.reload();
      assert.ok(value().changeError);
      await history.rename('a', 'Refunds');

      assert.equal(value().changeError, undefined);
    });

    it('changes nothing once closed, and publishes no answer', async () => {
      const slow = held();
      router.serve('POST', QUERY, page([session('a')]));
      router.serve('PATCH', path('a'), () => slow.reply);
      await read();
      const renaming = history.rename('a', 'Refunds');
      await until(() => patches('a').length === 1);

      history.close();
      const before = value();
      assert.equal(await history.setPinned('a', true), false);
      assert.equal(await history.delete('a'), false);
      slow.answer({ body: session('a') });

      assert.equal(await renaming, true);
      assert.equal(value(), before);
      assert.equal(patches('a').length, 1);
      assert.equal(router.requestsTo('DELETE', path('a')).length, 0);
    });
  });

  describe('with lists of its own', () => {
    const done: Reply = { status: 204 };
    const path = (id: string) => `/v1/agents/sessions/${id}`;
    const filters = () =>
      bodies().map((body) => (body as { filter: unknown }).filter);
    const shown = (list: AgentHistoryList) => list.state.getLatestValue();
    const idsOf = (list: AgentHistoryList) =>
      shown(list).items.map((item) => item.id);
    const titlesOf = (list: AgentHistoryList) =>
      shown(list).items.map((item) => item.title);
    const answered = (...lists: AgentHistoryList[]) =>
      until(() => lists.every((list) => !shown(list).isSearching));

    /** Serves `all` to a plain query, and to one with a text those whose title has it. */
    function serve(all: () => Schemas['Session'][]): void {
      router.serve('POST', QUERY, (request) => {
        const text = searchedFor(request.body);
        return page(all().filter((one) => !text || one.title?.includes(text)));
      });
    }

    it('reads several at once, its own list untouched', async () => {
      serve(() => [session('refund', 3), session('trip', 2), session('a')]);
      await read();
      const before = value();

      const refunds = history.createList({ query: 'refund' });
      const trips = history.createList({ query: 'trip' });
      assert.equal(shown(refunds).status, 'loading');
      assert.equal(shown(refunds).isSearching, true);
      await answered(refunds, trips);

      assert.deepEqual(idsOf(refunds), ['refund']);
      assert.deepEqual(idsOf(trips), ['trip']);
      assert.equal(shown(trips).status, 'ready');
      assert.equal(value(), before);
      assert.deepEqual(bodies().slice(1), [
        { filter: { agent: 'docs', text: { $q: 'refund' } }, limit: 50 },
        { filter: { agent: 'docs', text: { $q: 'trip' } }, limit: 50 },
      ]);
    });

    it('filters, pinned first and then newest, and searches within the filter', async () => {
      serve(() => [
        session('old', 1),
        session('pinned', 1, { pinned_at: '2026-01-01T00:00:00Z' }),
        session('new', 3),
      ]);
      await read();
      const filter = { project_id: 'health' };

      const list = history.createList({ filter });
      await answered(list);
      assert.deepEqual(idsOf(list), ['pinned', 'new', 'old']);
      assert.deepEqual(bodies()[1], {
        filter: { agent: 'docs', project_id: 'health' },
        sort: [{ field: 'pinned' }, { field: 'last_message_at' }],
        limit: 50,
      });

      const both = history.createList({ filter, query: 'new' });
      await answered(both);
      assert.deepEqual(idsOf(both), ['new']);
      assert.deepEqual(bodies()[2], {
        filter: { agent: 'docs', project_id: 'health', text: { $q: 'new' } },
        limit: 50,
      });
    });

    it('asks nothing without a query and a filter', async (t) => {
      serve(() => [session('a')]);
      await read();
      const clock = useFakeClock(t);

      const list = history.createList();
      list.setQuery('  ');
      await list.reload();
      await list.loadMore();
      await clock.advance(500);
      assert.equal(shown(list).status, 'idle');
      assert.equal(shown(list).query, '  ');
      assert.equal(shown(list).isSearching, false);
      assert.equal(bodies().length, 1);

      list.setQuery('a');
      await clock.advance(300);
      await answered(list);
      assert.deepEqual(idsOf(list), ['a']);
      list.setQuery('');
      assert.equal(shown(list).status, 'idle');
      assert.deepEqual(idsOf(list), []);
      assert.equal(bodies().length, 2);
    });

    it('searches once typing pauses, showing what it had meanwhile', async (t) => {
      serve(() => [session('ab', 2), session('b')]);
      await read();
      const list = history.createList({ query: 'b' });
      await answered(list);
      const clock = useFakeClock(t);

      list.setQuery('a');
      await clock.advance(200);
      list.setQuery('ab');
      await clock.advance(200);
      assert.equal(bodies().length, 2);
      assert.equal(shown(list).query, 'ab');
      assert.equal(shown(list).status, 'ready');
      assert.equal(shown(list).isSearching, true);
      assert.deepEqual(idsOf(list), ['ab', 'b']);
      await clock.advance(100);
      await answered(list);

      assert.deepEqual(idsOf(list), ['ab']);
      assert.deepEqual(bodies().slice(2).map(searchedFor), ['ab']);
      // The same search but for its spaces, which the router takes no notice of.
      list.setQuery('ab ');
      await clock.advance(300);
      assert.equal(shown(list).query, 'ab ');
      assert.equal(shown(list).isSearching, false);
      assert.equal(bodies().length, 3);
    });

    it('reads another filter at once, with what is typed by then', async (t) => {
      serve(() => [session('a')]);
      await read();
      const list = history.createList({ filter: { project_id: 'health' } });
      await answered(list);
      const clock = useFakeClock(t);

      list.setQuery('a');
      list.setFilter({ project_id: 'billing' });
      assert.equal(shown(list).isSearching, true);
      await answered(list);
      await clock.advance(500);
      assert.deepEqual(filters().slice(2), [
        { agent: 'docs', project_id: 'billing', text: { $q: 'a' } },
      ]);

      // Equal to it, as one written out in a render is.
      list.setFilter({ project_id: 'billing' });
      assert.equal(shown(list).isSearching, false);
      list.setFilter(undefined);
      await answered(list);
      assert.deepEqual(filters().slice(3), [
        { agent: 'docs', text: { $q: 'a' } },
      ]);
      assert.equal(shown(list).filter, undefined);
    });

    it('sends one request for a query and a filter changed together', async () => {
      serve(() => [session('a')]);
      await read();
      const list = history.createList({ query: 'a' });
      await answered(list);

      list.setFilter({ project_id: 'health' });
      list.setQuery('');
      await answered(list);
      for (let i = 0; i < 5; i++) {
        await settle();
      }

      assert.deepEqual(filters().slice(2), [
        { agent: 'docs', project_id: 'health' },
      ]);
    });

    it('shows only the latest read', async (t) => {
      const slow = held();
      router.serve('POST', QUERY, (request) => {
        const text = searchedFor(request.body);
        return text === 'a' ? slow.reply : page([session(text ?? 'all')]);
      });
      await read();
      const list = history.createList({ query: 'a' });
      const clock = useFakeClock(t);

      list.setQuery('ab');
      await clock.advance(300);
      await answered(list);
      slow.answer(page([session('a')]));
      await clock.advance(100);
      assert.deepEqual(idsOf(list), ['ab']);

      list.setQuery('');
      await clock.advance(100);
      assert.deepEqual([shown(list).status, idsOf(list)], ['idle', []]);
    });

    it('loads more of each on its own, and none of what is being replaced', async (t) => {
      router.serve('POST', QUERY, (request) => {
        const { cursor } = request.body as { cursor?: string };
        const name = searchedFor(request.body) ?? 'all';
        return page([session(`${name}-${cursor ?? 'c1'}`)], cursor ? '' : 'c2');
      });
      await read();
      const list = history.createList({ query: 'a' });
      await answered(list);
      assert.equal(shown(list).hasMore, true);

      const more = list.loadMore();
      assert.equal(shown(list).isLoadingMore, true);
      assert.equal(value().isLoadingMore, false);
      await more;
      assert.deepEqual(idsOf(list), ['a-c1', 'a-c2']);
      assert.deepEqual(ids(), ['all-c1']);

      const clock = useFakeClock(t);
      list.setQuery('b');
      await list.loadMore();
      assert.equal(bodies().length, 3);
      await clock.advance(300);
      await answered(list);
      assert.deepEqual(idsOf(list), ['b-c1']);
      assert.deepEqual(limits().slice(3), [50]);
    });

    it('fails with nothing to show, until it is read again or asked something else', async (t) => {
      let isDown = false;
      router.serve('POST', QUERY, (request) =>
        isDown ? failure : page([session(searchedFor(request.body) ?? 'all')]),
      );
      await read();
      const list = history.createList({ query: 'a' });
      await answered(list);
      const clock = useFakeClock(t);
      const search = async (text: string) => {
        list.setQuery(text);
        await clock.advance(300);
        await answered(list);
      };

      isDown = true;
      await list.reload();
      assert.deepEqual([shown(list).status, idsOf(list)], ['ready', ['a']]);
      assert.ok(shown(list).error);

      await search('b');
      assert.deepEqual([shown(list).status, idsOf(list)], ['failed', []]);
      assert.ok(shown(list).error);
      assert.equal(value().error, undefined);

      isDown = false;
      const retrying = list.reload();
      assert.equal(shown(list).status, 'loading');
      assert.equal(shown(list).isSearching, false);
      await retrying;
      assert.deepEqual([shown(list).status, idsOf(list)], ['ready', ['b']]);
      assert.equal(shown(list).error, undefined);

      isDown = true;
      await search('c');
      isDown = false;
      await search('d');
      assert.deepEqual([shown(list).status, idsOf(list)], ['ready', ['d']]);
    });

    it('shows a change in every list at once, and undoes it in every one', async () => {
      const slow = held();
      serve(() => [session('refund', 2), session('ref', 1), session('a', 3)]);
      router.serve('PATCH', path('refund'), (_, calls) =>
        calls === 0 ? slow.reply : { body: session('refund') },
      );
      router.serve('DELETE', path('ref'), done);
      await read();
      const one = history.createList({ query: 'ref' });
      const two = history.createList({ query: 'refund' });
      await answered(one, two);

      const renaming = history.rename('refund', 'March');
      assert.deepEqual(titlesOf(one), ['March', 'ref']);
      assert.deepEqual(titlesOf(two), ['March']);
      assert.deepEqual(ids(), ['a', 'refund', 'ref']);
      slow.answer(failure);
      assert.equal(await renaming, false);
      assert.deepEqual(titlesOf(one), ['refund', 'ref']);
      assert.deepEqual(titlesOf(two), ['refund']);

      await history.setPinned('refund', true);
      assert.deepEqual(ids(), ['refund', 'a', 'ref']);
      assert.equal(shown(two).items[0]?.isPinned, true);
      await history.delete('ref');
      assert.deepEqual(idsOf(one), ['refund']);
      assert.deepEqual(ids(), ['refund', 'a']);
      assert.equal(bodies().length, 3);
    });

    it('shows a title that any of them read in every other', async () => {
      let title = '';
      router.serve('POST', QUERY, () => page([session('a', 1, { title })]));
      await read();
      const list = history.createList({ query: 'a' });
      const other = history.createList({ query: 'b' });
      await answered(list, other);
      const before = shown(other);
      await history.reload();
      // Nothing to show anew in a list, for a read that brought nothing new.
      assert.equal(shown(other), before);

      title = 'Weekend in Lisbon';
      await history.reload();
      assert.deepEqual(titlesOf(list), ['Weekend in Lisbon']);

      title = 'Lisbon';
      await list.reload();
      assert.equal(value().items[0]?.title, 'Lisbon');
      assert.deepEqual(titlesOf(other), ['Lisbon']);
    });

    it('takes a conversation from the read that began later, whichever is answered last', async () => {
      const slow = held();
      router.serve('POST', QUERY, (request, calls) => {
        if (searchedFor(request.body)) return slow.reply;
        return page([session('a', 1, { title: calls === 0 ? 'old' : 'new' })]);
      });
      await read();

      const list = history.createList({ query: 'a' });
      await until(() => bodies().length === 2);
      await history.reload();
      slow.answer(page([session('a', 1, { title: 'old' })]));
      await answered(list);

      assert.deepEqual(titlesOf(list), ['new']);
      assert.equal(value().items[0]?.title, 'new');
    });

    it('keeps a change over a read of another list that began before it', async () => {
      const slow = held();
      const rows = [session('a', 2), session('b', 1)];
      router.serve('POST', QUERY, (request) =>
        searchedFor(request.body) ? slow.reply : page(rows),
      );
      router.serve('PATCH', path('a'), { body: session('a') });
      router.serve('DELETE', path('b'), done);
      await read();
      const list = history.createList({ query: 'a' });
      await until(() => bodies().length === 2);

      await history.rename('a', 'Refunds');
      await history.delete('b');
      slow.answer(page(rows));
      await answered(list);

      assert.deepEqual(titlesOf(list), ['Refunds']);
      assert.deepEqual(ids(), ['a']);
    });

    it('reads a list again with the history if made to, once it has been read', async (t) => {
      let rows = [session('a', 1)];
      serve(() => rows);
      await read();
      const list = history.createList({ query: 'a', reloadsWithHistory: true });
      const other = history.createList({ query: 'a' });
      const idle = history.createList({ reloadsWithHistory: true });
      await answered(list, other);
      assert.equal(bodies().length, 3);

      rows = [session('ab', 2), session('a', 1)];
      await history.reload();
      await until(() => idsOf(list).length === 2);
      assert.deepEqual(idsOf(other), ['a']);
      assert.equal(shown(idle).status, 'idle');
      assert.equal(bodies().length, 5);

      // Half typed, it waits for the pause as ever.
      const clock = useFakeClock(t);
      list.setQuery('ab');
      await history.reload();
      assert.equal(bodies().length, 6);
      await clock.advance(300);
      await answered(list);
      assert.deepEqual(bodies().slice(6).map(searchedFor), ['ab']);

      list.close();
      await history.reload();
      assert.equal(bodies().length, 8);
    });

    it('ignores answers to a list once it is closed, the others going on', async (t) => {
      const slow = held();
      router.serve('POST', QUERY, (request) =>
        searchedFor(request.body) === 'a' ? slow.reply : page([session('b')]),
      );
      await read();
      const list = history.createList({ query: 'a' });
      const other = history.createList({ query: 'b' });
      const typed = history.createList();
      await answered(other);
      const clock = useFakeClock(t);
      typed.setQuery('b');
      const before = [shown(list), shown(typed)];

      list.close();
      typed.close();
      typed.setQuery('bb');
      typed.setFilter({ project_id: 'health' });
      slow.answer(page([session('a')]));
      await list.reload();
      await clock.advance(500);

      assert.deepEqual([shown(list), shown(typed)], before);
      assert.equal(bodies().length, 3);
      await other.reload();
      assert.equal(bodies().length, 4);
    });

    it('closes them with the history', async () => {
      serve(() => [session('a')]);
      await read();
      const list = history.createList({ query: 'a' });
      await answered(list);

      history.close();
      await list.reload();
      const late = history.createList({ query: 'a' });
      await settle();

      assert.equal(shown(late).status, 'idle');
      assert.equal(bodies().length, 2);
    });

    it('filters a preview by title at once, with no agent behind it', async () => {
      const item = (id: string, title: string, day: number) =>
        ({
          id,
          title,
          isPinned: false,
          lastActiveAt: new Date(Date.UTC(2026, 0, day)),
        }) satisfies AgentHistoryItem;
      history = AgentHistoryState.preview({
        items: [item('1', 'Billing', 3), item('2', 'Bills', 2)],
      });
      assert.equal(value().status, 'ready');

      const list = history.createList({ query: 'BILLS' });
      assert.deepEqual(idsOf(list), ['2']);
      list.setQuery('bill');
      assert.equal(shown(list).isSearching, false);
      assert.deepEqual(idsOf(list), ['1', '2']);
      assert.equal(await history.setPinned('2', true), true);
      assert.deepEqual(idsOf(list), ['2', '1']);
      assert.equal(await history.delete('1'), true);
      assert.deepEqual(idsOf(list), ['2']);
      assert.equal(await history.rename('2', 'Refunds'), true);
      assert.deepEqual(ids(), ['2']);
      list.setQuery('ref');
      assert.deepEqual(titlesOf(list), ['Refunds']);

      await history.reload();
      await list.loadMore();
      assert.equal(router.received.length, 0);
    });
  });
});
