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
    history.setSearch('');
    assert.deepEqual(ids(), ['2', '1']);

    await history.reload();
    await history.loadMore();
  });
});
