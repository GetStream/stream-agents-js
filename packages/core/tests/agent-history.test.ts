import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import {
  AgentHistoryState,
  StreamAgents,
  type AgentHistoryStateOptions,
  type Schemas,
} from '../src/index.js';
import { settle, useFakeClock } from './clock.js';
import { TestRouter, type Reply } from './router.js';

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

  it('searches once typing pauses', async (t) => {
    router.serve('POST', QUERY, (request) =>
      searchedFor(request.body)
        ? page([session('older', 2), session('newer', 3)])
        : page([session('a')]),
    );
    await read();
    const clock = useFakeClock(t);

    history.setSearch('a');
    await clock.advance(200);
    history.setSearch('ab');
    await clock.advance(200);
    assert.equal(bodies().length, 1);
    // Without letting the answer in, so what shows before it can be checked.
    clock.tick(100);

    assert.equal(value().search, 'ab');
    assert.equal(value().searched, '');
    await until(() => value().searched === 'ab');
    assert.deepEqual(bodies().slice(1), [
      { filter: { agent: 'docs', text: { $q: 'ab' } }, limit: 50 },
    ]);
    assert.deepEqual(ids(), ['newer', 'older']);
  });

  it('restores the list at once as the search is cleared', async (t) => {
    router.serve('POST', QUERY, (request) =>
      searchedFor(request.body)
        ? page([session('found')])
        : page([session('a')], 'c2'),
    );
    await read();
    const clock = useFakeClock(t);
    history.setSearch('f');
    await clock.advance(300);
    await until(() => value().searched === 'f');

    history.setSearch('');

    assert.deepEqual(ids(), ['a']);
    assert.equal(value().searched, '');
    assert.equal(value().hasMore, true);
    assert.equal(bodies().length, 2);
  });

  it('rereads the restored list if a refresh was asked for while searching', async (t) => {
    let listed = [session('a')];
    router.serve('POST', QUERY, (request) =>
      searchedFor(request.body) ? page([session('found')]) : page(listed),
    );
    await read();
    const clock = useFakeClock(t);
    history.setSearch('f');
    await clock.advance(300);
    await until(() => value().searched === 'f');
    listed = [session('b', 2), session('a')];
    await history.reload();
    assert.deepEqual(ids(), ['found']);

    history.setSearch('');
    assert.deepEqual(ids(), ['a']);
    await until(() => ids().length === 2);

    assert.deepEqual(ids(), ['b', 'a']);
  });

  it('shows only the latest read', async (t) => {
    const slow = held();
    router.serve('POST', QUERY, (request) => {
      const text = searchedFor(request.body);
      if (text === 'a') {
        return slow.reply;
      }
      return page([session(text ?? 'all')]);
    });
    await read();
    const clock = useFakeClock(t);

    history.setSearch('a');
    await clock.advance(300);
    history.setSearch('ab');
    await clock.advance(300);
    await until(() => value().searched === 'ab');
    slow.answer(page([session('a')]));
    await clock.advance(100);

    assert.deepEqual(ids(), ['ab']);
    assert.equal(value().searched, 'ab');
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

  /** Serves `found` to a search, and `listed()` to a plain query. */
  function serveSearchable(listed: () => Reply | Promise<Reply>): void {
    router.serve('POST', QUERY, (request) =>
      searchedFor(request.body) ? page([session('found')]) : listed(),
    );
  }

  it('does not lose a refresh that a search overtook', async (t) => {
    const slow = held();
    let plain = 0;
    serveSearchable(() => {
      plain += 1;
      if (plain === 1) {
        return page([session('a')]);
      }
      return plain === 2 ? slow.reply : page([session('b', 2), session('a')]);
    });
    await read();
    const clock = useFakeClock(t);

    const refreshing = history.reload();
    await until(() => plain === 2);
    history.setSearch('f');
    await clock.advance(300);
    await until(() => value().searched === 'f');
    slow.answer(page([session('b', 2), session('a')]));
    await refreshing;
    history.setSearch('');
    await until(() => ids().length === 2);

    assert.deepEqual(ids(), ['b', 'a']);
  });

  it('rereads as many rows as it read, those left out included', async (t) => {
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
      if (searchedFor(request.body)) {
        return page([session('found')]);
      }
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
    const clock = useFakeClock(t);
    history.setSearch('f');
    await clock.advance(300);
    await until(() => value().searched === 'f');
    history.setSearch('');
    await history.reload();

    assert.deepEqual(limits(), [2, 2, 2, 6, 6, 2, 6]);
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

  it('fails a search that fails, until it is read again, changed or cleared', async (t) => {
    let isDown = true;
    router.serve('POST', QUERY, (request) => {
      const text = searchedFor(request.body);
      if (!text) {
        return page([session('a')]);
      }
      return isDown ? failure : page([session(text)]);
    });
    await read();
    const clock = useFakeClock(t);
    const search = async (text: string) => {
      history.setSearch(text);
      await clock.advance(300);
    };

    await search('f');
    await until(() => value().status === 'failed');
    assert.ok(value().error);
    // The list there was, and what it answers.
    assert.deepEqual(ids(), ['a']);
    assert.equal(value().searched, '');

    isDown = false;
    const retrying = history.reload();
    assert.equal(value().status, 'loading');
    await retrying;
    assert.equal(value().status, 'ready');
    assert.deepEqual(ids(), ['f']);

    isDown = true;
    await search('g');
    await until(() => value().status === 'failed');
    isDown = false;
    await search('h');
    await until(() => value().searched === 'h');
    assert.equal(value().status, 'ready');

    isDown = true;
    await search('i');
    await until(() => value().status === 'failed');
    history.setSearch('');
    assert.equal(value().status, 'ready');
    assert.deepEqual(ids(), ['a']);
  });

  it('keeps a failed search’s error, loading no more of the list behind it', async (t) => {
    router.serve('POST', QUERY, (request) =>
      searchedFor(request.body) ? failure : page([session('a')], 'c2'),
    );
    await read();
    const clock = useFakeClock(t);
    history.setSearch('f');
    await clock.advance(300);
    await until(() => value().error !== undefined);

    await history.loadMore();

    assert.ok(value().error);
    assert.equal(bodies().length, 2);
  });

  it('reads the list after a search typed during the first read is cleared', async (t) => {
    const slow = held();
    let plain = 0;
    serveSearchable(() => (++plain === 1 ? slow.reply : page([session('a')])));
    history = AgentHistoryState.create(api.agent('docs'));
    await until(() => plain === 1);
    const clock = useFakeClock(t);
    history.setSearch('f');
    await clock.advance(300);
    await until(() => value().searched === 'f');

    history.setSearch('');
    assert.equal(value().status, 'loading');
    assert.deepEqual(ids(), []);
    await until(() => value().status === 'ready');
    slow.answer(page([session('stale')]));
    await clock.advance(100);

    assert.deepEqual(ids(), ['a']);
  });

  it('drops the answer of a search cleared while it was under way', async (t) => {
    const slow = held();
    router.serve('POST', QUERY, (request) =>
      searchedFor(request.body) ? slow.reply : page([session('a')]),
    );
    await read();
    const clock = useFakeClock(t);
    history.setSearch('f');
    await clock.advance(300);
    await until(() => bodies().length === 2);

    history.setSearch('');
    slow.answer(page([session('found')]));
    await clock.advance(100);

    assert.deepEqual(ids(), ['a']);
    assert.equal(value().searched, '');
  });

  it('counts a blank search as answered by the whole list', async (t) => {
    serveSearchable(() => page([session('a')], 'c2'));
    await read();
    const clock = useFakeClock(t);

    history.setSearch('  ');
    assert.equal(value().searched, '  ');
    history.setSearch('f');
    await clock.advance(300);
    await until(() => value().searched === 'f');
    history.setSearch(' ');
    assert.equal(value().searched, ' ');
    await history.reload();
    assert.equal(value().searched, ' ');
    await history.loadMore();

    assert.equal(value().searched, ' ');
    assert.deepEqual(bodies().slice(2).map(searchedFor), [
      undefined,
      undefined,
    ]);
    assert.deepEqual(limits().slice(2), [50, 50]);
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

  it('sends no search once closed during the pause', async (t) => {
    router.serve('POST', QUERY, page([session('a')]));
    await read();
    const clock = useFakeClock(t);
    history.setSearch('f');

    history.close();
    await clock.advance(500);

    assert.equal(bodies().length, 1);
  });

  it('filters a preview by title at once, with no agent behind it', async () => {
    const item = (id: string, title: string, isPinned = false) => ({
      id,
      title,
      isPinned,
      lastActiveAt: new Date('2026-01-01T00:00:00Z'),
    });
    history = AgentHistoryState.preview({
      items: [item('1', 'Billing'), item('2', 'Refunds', true)],
    });
    assert.equal(value().status, 'ready');
    assert.deepEqual(ids(), ['2', '1']);

    history.setSearch('bill');
    assert.deepEqual(ids(), ['1']);
    assert.equal(value().searched, 'bill');
    history.setSearch('  ');
    assert.deepEqual(ids(), ['2', '1']);
    assert.equal(value().searched, '  ');

    await history.reload();
    await history.loadMore();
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
      assert.ok(value().error);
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
      assert.ok(value().error);
    });

    it('counts a delete of a conversation already gone as done', async () => {
      router.serve('POST', QUERY, page([session('a', 2), session('b', 1)]));
      router.serve('DELETE', path('a'), { ...failure, status: 404 });
      await read();

      assert.equal(await history.delete('a'), true);
      assert.deepEqual(ids(), ['b']);
      assert.equal(value().error, undefined);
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
      assert.equal(value().error, undefined);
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

    it('keeps a change made during a search once it is cleared', async (t) => {
      const slow = held();
      router.serve('POST', QUERY, (request) =>
        searchedFor(request.body)
          ? page([session('b', 2), session('c', 1)])
          : page([session('a', 3), session('b', 2), session('c', 1)]),
      );
      router.serve('PATCH', path('b'), { body: session('b') });
      router.serve('DELETE', path('c'), () => slow.reply);
      await read();
      const clock = useFakeClock(t);
      history.setSearch('f');
      await clock.advance(300);
      await until(() => value().searched === 'f');

      assert.equal(await history.rename('b', 'Refunds'), true);
      const deleting = history.delete('c');
      assert.deepEqual(titles(), ['Refunds']);
      history.setSearch('');
      assert.deepEqual(titles(), ['a', 'Refunds']);
      slow.answer(refusal);
      await deleting;

      assert.deepEqual(titles(), ['a', 'Refunds', 'c']);
      assert.equal(bodies().length, 2);
    });

    it('clears a refused change’s error with one that succeeds, not a failed read’s', async () => {
      router.serve('POST', QUERY, (_, calls) =>
        calls === 0 ? page([session('a')]) : failure,
      );
      router.serve('PATCH', path('a'), (_, calls) =>
        calls === 0 ? refusal : { body: session('a') },
      );
      await read();
      await history.rename('a', 'Refunds');
      assert.ok(value().error);
      await history.rename('a', 'Refunds');
      assert.equal(value().error, undefined);

      history.close();
      await read();
      assert.equal(value().status, 'failed');
      assert.equal(await history.rename('a', 'Refunds'), true);
      assert.ok(value().error);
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

    it('changes a preview with nothing behind it', async () => {
      const item = (id: string, title: string, day: number) => ({
        id,
        title,
        isPinned: false,
        lastActiveAt: new Date(Date.UTC(2026, 0, day)),
      });
      history = AgentHistoryState.preview({
        items: [item('1', 'Billing', 3), item('2', 'Bills', 2)],
      });

      history.setSearch('bill');
      assert.equal(await history.setPinned('2', true), true);
      assert.deepEqual(ids(), ['2', '1']);
      assert.equal(await history.delete('1'), true);
      assert.deepEqual(ids(), ['2']);
      history.setSearch('');
      assert.equal(await history.rename('2', 'Refunds'), true);
      assert.deepEqual(titles(), ['Refunds']);
      history.setSearch('ref');

      assert.deepEqual(titles(), ['Refunds']);
      assert.equal(value().items[0]?.isPinned, true);
      assert.equal(router.received.length, 0);
    });
  });
});
