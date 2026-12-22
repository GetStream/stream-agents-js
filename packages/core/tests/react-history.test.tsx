import assert from 'node:assert/strict';
import { afterEach, describe, it, mock, type TestContext } from 'node:test';
import { StrictMode } from 'react';

import { AgentSessionState } from '../src/agent-session/state.js';
import {
  type AgentSessionStateValue,
  type ThinkingStatus,
} from '../src/agent-session/types.js';
import {
  AgentHistoryState,
  StreamAgents,
  type AgentHistoryItem,
  type AgentHistoryListOptions,
  type AgentHistoryStateOptions,
} from '../src/index.js';
import {
  historyGroups,
  useAgentHistoryList,
  useAgentHistoryState,
} from '../src/react.js';
import { activeClock, settle, useFakeClock as fakeClock } from './clock.js';
import { hooked } from './hooked.js';
import { mounted } from './mounted.js';

/** A conversation last active at a time of the device's own zone. */
function item(
  id: string,
  lastActiveAt: Date,
  isPinned = false,
): AgentHistoryItem {
  return { id, title: id, isPinned, lastActiveAt };
}

const grouped = (items: readonly AgentHistoryItem[], now: Date) =>
  historyGroups(items, now).map((group) => [
    group.key,
    group.items.map(({ id }) => id),
  ]);

describe('historyGroups', () => {
  it('groups by calendar day', () => {
    const items = [
      item('pinned today', new Date(2026, 11, 22, 0, 10), true),
      item('pinned long ago', new Date(2025, 0, 1), true),
      item('clock ahead', new Date(2026, 11, 23, 9, 0)),
      item('after midnight', new Date(2026, 11, 22, 0, 10)),
      item('before midnight', new Date(2026, 11, 21, 23, 50)),
      item('seven days back', new Date(2026, 11, 15, 0, 0)),
      item('eight days back', new Date(2026, 11, 14, 23, 59)),
    ];

    assert.deepEqual(grouped(items, new Date(2026, 11, 22, 0, 30)), [
      ['pinned', ['pinned today', 'pinned long ago']],
      ['today', ['clock ahead', 'after midnight']],
      ['previous7Days', ['before midnight', 'seven days back']],
      ['earlier', ['eight days back']],
    ]);
  });

  it('leaves out empty groups', () => {
    const now = new Date(2026, 11, 22, 12);

    assert.deepEqual(grouped([], now), []);
    assert.deepEqual(grouped([item('old', new Date(2026, 0, 1))], now), [
      ['earlier', ['old']],
    ]);
  });

  it('counts a day of 23 or 25 hours, as summer time starts or ends, as a whole one', (t) => {
    const zone = process.env['TZ'];
    process.env['TZ'] = 'Europe/Amsterdam';
    t.after(() => {
      if (zone === undefined) {
        delete process.env['TZ'];
      } else {
        process.env['TZ'] = zone;
      }
    });
    // Clocks there went forward on 29 March 2026.
    const items = [
      item('yesterday', new Date(2026, 2, 29)),
      item('eight days back', new Date(2026, 2, 22)),
    ];

    assert.deepEqual(grouped(items, new Date(2026, 2, 30)), [
      ['previous7Days', ['yesterday']],
      ['earlier', ['eight days back']],
    ]);

    // And back on 25 October 2026.
    const autumn = [
      item('seven days back', new Date(2026, 9, 19)),
      item('eight days back', new Date(2026, 9, 18, 23, 59)),
    ];
    assert.deepEqual(grouped(autumn, new Date(2026, 9, 26)), [
      ['previous7Days', ['seven days back']],
      ['earlier', ['eight days back']],
    ]);
  });
});

describe('useAgentHistoryState', () => {
  afterEach(() => mock.restoreAll());

  const client = () =>
    new StreamAgents({ apiKey: 'test', userId: 'john', token: 'a' });

  /** Records each history the hook makes, what it was made with, and whether it was closed. */
  function recording() {
    const made: {
      state: AgentHistoryState;
      options: AgentHistoryStateOptions;
      closed: boolean;
    }[] = [];
    mock.method(
      AgentHistoryState,
      'create',
      (_: unknown, options: AgentHistoryStateOptions = {}) => {
        const state = AgentHistoryState.preview();
        const entry = { state, options, closed: false };
        mock.method(state, 'close', () => {
          entry.closed = true;
        });
        made.push(entry);
        return state;
      },
    );
    const open = () =>
      made.filter(({ closed }) => !closed).map(({ state }) => state);
    return { made, open };
  }

  it('makes one state per agent and user, and closes it on unmount', async () => {
    const { made, open } = recording();
    const api = client();
    const view = hooked(
      ({ name, pageSize }: { name: string | undefined; pageSize: number }) =>
        useAgentHistoryState(name === undefined ? undefined : api.agent(name), {
          pageSize,
        }),
      { name: undefined as string | undefined, pageSize: 20 },
    );
    assert.deepEqual([made.length, view.current], [0, undefined]);

    view.rerender({ name: 'support', pageSize: 20 });
    view.rerender({ name: 'support', pageSize: 30 });
    assert.equal(made.length, 1);
    assert.deepEqual(made[0]?.options, { pageSize: 20 });
    assert.equal(view.current, made[0]?.state);

    const next = view.results.length;
    view.rerender({ name: 'sales', pageSize: 30 });
    assert.equal(view.results[next], undefined);
    assert.deepEqual(open(), [view.current]);
    assert.deepEqual(made[1]?.options, { pageSize: 30 });

    await api.setUser('jane', 'b');
    await view.settle((state) => state === made[2]?.state);
    assert.deepEqual(open(), [view.current]);

    await view.unmount();
    assert.deepEqual(open(), []);
  });

  it('leaves one state open under Strict Mode, which runs its effect twice', async () => {
    const { made, open } = recording();
    const api = client();
    let shown: AgentHistoryState | undefined;
    function History() {
      shown = useAgentHistoryState(api.agent('support'));
      return null;
    }
    const view = mounted(
      <StrictMode>
        <History />
      </StrictMode>,
    );

    assert.equal(made.length, 2);
    assert.deepEqual(open(), [shown]);

    await view.unmount();
    assert.deepEqual(open(), []);
  });

  /** A client whose router counts the queries of the history and answers none with a row. */
  function counting() {
    const counted = { queries: 0 };
    const api = new StreamAgents({
      apiKey: 'test',
      userId: 'john',
      token: 'a',
      fetch: async () => {
        counted.queries += 1;
        return Response.json({ items: [], has_more: false });
      },
    });
    return { api, counted };
  }

  const streaming: ThinkingStatus = { kind: 'streaming' };
  const thinking: ThinkingStatus = { kind: 'thinking', label: undefined };
  const idle: ThinkingStatus = { kind: 'idle' };
  const failed: ThinkingStatus = {
    kind: 'error',
    message: 'no',
    cause: undefined,
    canRetry: false,
  };

  it('refreshes as a reply ends', async () => {
    const { api, counted } = counting();
    const conversation = AgentSessionState.preview();
    const view = hooked(
      () => useAgentHistoryState(api.agent('support'), { conversation }),
      {},
    );
    const after = async (status: ThinkingStatus) => {
      conversation.state.partialNext({ status });
      await settle();
      return counted.queries;
    };
    await view.settle(
      (state) => state?.state.getLatestValue().status === 'ready',
    );
    assert.equal(counted.queries, 1);

    assert.equal(await after(thinking), 1);
    assert.equal(await after(streaming), 1);
    conversation.state.partialNext({ messages: [] });
    assert.equal(await after({ ...streaming }), 1);
    assert.equal(await after(idle), 2);
    assert.equal(await after({ ...idle }), 2);

    assert.equal(await after(thinking), 2);
    assert.equal(await after(failed), 3);
    await view.unmount();
  });

  describe('waiting for a title', () => {
    type Router = {
      queries: number;
      /** The title it has given conversation `a` by now. */
      title: string | undefined;
      isDown: boolean;
    };
    type Shown = { conversation: AgentSessionState | undefined };

    /** A conversation in the session `id`, or in none yet, that is being answered. */
    function answered(id?: string) {
      const conversation = AgentSessionState.preview({ status: streaming });
      if (id) moveTo(conversation, id);
      return conversation;
    }

    function moveTo(
      conversation: AgentSessionState,
      id: string | undefined,
      status = conversation.state.getLatestValue().status,
    ) {
      const session = id && ({ id } as AgentSessionStateValue['session']);
      conversation.state.partialNext({ session: session || undefined, status });
    }

    /**
     * The history of a router that has `a`, untitled, with `conversation` on screen.
     */
    async function showing(t: TestContext, conversation = answered('a')) {
      const router: Router = { queries: 0, title: undefined, isDown: false };
      const api = new StreamAgents({
        apiKey: 'test',
        userId: 'john',
        token: 'a',
        fetch: async () => {
          router.queries += 1;
          if (router.isDown) return new Response('no', { status: 400 });
          const a = {
            id: 'a',
            conversation_id: 'agent:a',
            created_at: '2026-12-22T09:00:00Z',
            title: router.title,
          };
          return Response.json({ items: [a], has_more: false });
        },
      });
      const view = hooked(
        (shown: Shown) => useAgentHistoryState(api.agent('support'), shown),
        { conversation } as Shown,
      );
      await view.settle(
        (state) => state?.state.getLatestValue().status === 'ready',
      );
      const clock = fakeClock(t);
      const become = async (status: ThinkingStatus) => {
        conversation.state.partialNext({ status });
        await settle();
      };
      /** The queries made since the first, once `ms` more have passed. */
      const queriesAfter = async (ms: number) => {
        await clock.advance(ms, 500);
        return router.queries - 1;
      };
      /** Leaves the conversation on screen for another, with none between, as a keyed screen does. */
      const leaveFor = (next: AgentSessionState) => {
        view.rerender({ conversation: undefined });
        view.rerender({ conversation: next });
      };
      const title = () => view.current?.state.getLatestValue().items[0]?.title;
      return {
        api,
        become,
        conversation,
        leaveFor,
        queriesAfter,
        router,
        title,
        view,
      };
    }

    it('reads again until the router has titled the conversation', async (t) => {
      const { become, queriesAfter, router, title, view } = await showing(t);
      await become(idle);
      assert.equal(await queriesAfter(1500), 1);
      assert.equal(await queriesAfter(500), 2);
      router.title = 'Weekend in Lisbon';
      assert.equal(await queriesAfter(2500), 2);
      assert.equal(await queriesAfter(500), 3);
      assert.equal(title(), 'Weekend in Lisbon');

      assert.equal(await queriesAfter(60_000), 3);
      await view.unmount();
    });

    it('gives up after 30 seconds, all the router gives itself', async (t) => {
      const { become, queriesAfter, view } = await showing(t);
      await become(idle);
      assert.equal(await queriesAfter(10_000), 4);
      assert.equal(await queriesAfter(19_500), 4);
      assert.equal(await queriesAfter(500), 5);
      assert.equal(await queriesAfter(60_000), 5);
      await view.unmount();
    });

    it('reads once for a conversation with a title', async (t) => {
      const { become, queriesAfter, router, view } = await showing(t);
      router.title = 'Weekend in Lisbon';
      await become(idle);
      assert.equal(await queriesAfter(60_000), 1);
      await view.unmount();
    });

    it('reads once for a conversation that is not listed, as an incognito one', async (t) => {
      const { become, leaveFor, queriesAfter, view } = await showing(
        t,
        answered('incognito'),
      );
      await become(idle);
      assert.equal(await queriesAfter(60_000), 1);

      await become(streaming);
      leaveFor(AgentSessionState.preview());
      assert.equal(await queriesAfter(60_000), 2);
      await view.unmount();
    });

    it('waits on as another reply starts, and anew as it ends', async (t) => {
      const { become, queriesAfter, view } = await showing(t);
      await become(idle);
      assert.equal(await queriesAfter(3000), 2);
      await become(thinking);
      assert.equal(await queriesAfter(2000), 3);

      // The first wait's reads at 10 and 30 seconds go: four more follow this end.
      await become(idle);
      assert.equal(await queriesAfter(0), 4);
      assert.equal(await queriesAfter(60_000), 8);
      await view.unmount();
    });

    it('waits on for a conversation left once its reply had ended', async (t) => {
      const { become, leaveFor, queriesAfter, router, title, view } =
        await showing(t);
      await become(idle);
      assert.equal(await queriesAfter(1000), 1);
      leaveFor(AgentSessionState.preview());
      assert.equal(await queriesAfter(9000), 4);
      router.title = 'Weekend in Lisbon';
      assert.equal(await queriesAfter(60_000), 5);
      assert.equal(title(), 'Weekend in Lisbon');
      await view.unmount();
    });

    it('waits on for it as the same state moves to another', async (t) => {
      const { become, conversation, queriesAfter, view } = await showing(t);
      await become(idle);
      moveTo(conversation, undefined);
      moveTo(conversation, 'b');
      assert.equal(await queriesAfter(60_000), 5);
      await view.unmount();
    });

    it('waits for one left during its reply, as for one whose reply ended', async (t) => {
      const { become, conversation, leaveFor, queriesAfter, view } =
        await showing(t);
      const next = answered('b');
      leaveFor(next);
      assert.equal(await queriesAfter(0), 1);
      assert.equal(await queriesAfter(60_000), 5);

      // Heard no more once it is left.
      await become(idle);
      assert.equal(await queriesAfter(60_000), 5);

      // Each has a wait of its own: the one for `b`, not listed, reads just once.
      leaveFor(conversation);
      assert.equal(await queriesAfter(60_000), 6);
      await view.unmount();
    });

    for (const [how, move] of [
      ['a new one', (state) => moveTo(state, undefined, idle)],
      ['another, answered too', (state) => moveTo(state, 'b')],
      ['none, as it is closed', (state) => moveTo(state, undefined)],
    ] satisfies [string, (state: AgentSessionState) => void][]) {
      it(`waits for one left during its reply as its state moves to ${how}`, async (t) => {
        const { conversation, queriesAfter, view } = await showing(t);
        move(conversation);
        assert.equal(await queriesAfter(0), 1);
        assert.equal(await queriesAfter(60_000), 5);
        await view.unmount();
      });
    }

    it('waits once for one closed and taken away during its reply', async (t) => {
      const { conversation, queriesAfter, view } = await showing(t);
      moveTo(conversation, undefined);
      view.rerender({ conversation: undefined });
      assert.equal(await queriesAfter(0), 1);
      assert.equal(await queriesAfter(60_000), 5);
      await view.unmount();
    });

    it('takes a session that opens during a reply for no other conversation', async (t) => {
      const { become, conversation, queriesAfter, view } = await showing(
        t,
        answered(),
      );
      moveTo(conversation, 'a');
      assert.equal(await queriesAfter(60_000), 0);
      await become(idle);
      assert.equal(await queriesAfter(0), 1);
      assert.equal(await queriesAfter(60_000), 5);
      await view.unmount();
    });

    it('reads again after a read that failed as the reply of one not listed yet ended', async (t) => {
      const { become, queriesAfter, router, view } = await showing(
        t,
        answered('new'),
      );
      router.isDown = true;
      await become(idle);
      assert.ok(view.current?.state.getLatestValue().error);
      assert.equal(await queriesAfter(2000), 2);
      router.isDown = false;
      assert.equal(await queriesAfter(3000), 3);
      assert.equal(view.current?.state.getLatestValue().error, undefined);

      // Read since, and not listed: an incognito one.
      assert.equal(await queriesAfter(60_000), 3);
      await view.unmount();
    });

    it('is over once unmounted, during a reply too', async (t) => {
      for (const status of [idle, streaming]) {
        const { become, queriesAfter, view } = await showing(t);
        const reload = mock.method(view.current!, 'reload');
        await become(status);
        const reloads: number = status === idle ? 1 : 0;
        await view.unmount();
        assert.equal(await queriesAfter(60_000), reloads);
        assert.equal(reload.mock.callCount(), reloads);
        activeClock()?.restore();
      }
    });

    it('is over with the history of the user before', async (t) => {
      for (const status of [idle, streaming]) {
        const { api, become, view, queriesAfter } = await showing(t);
        const before = view.current;
        const reload = mock.method(before!, 'reload');
        await become(status);
        const reloads: number = status === idle ? 1 : 0;
        await api.setUser('jane', 'b');
        await settle();
        assert.notEqual(view.current, before);
        await queriesAfter(60_000);
        assert.equal(reload.mock.callCount(), reloads);
        await view.unmount();
        activeClock()?.restore();
      }
    });

    it('takes no conversation for left as Strict Mode runs the effects twice', async (t) => {
      const reload = mock.method(AgentHistoryState.prototype, 'reload');
      const { api } = counting();
      const conversation = answered('a');
      let shown: AgentHistoryState | undefined;
      function History() {
        shown = useAgentHistoryState(api.agent('support'), { conversation });
        return null;
      }
      const view = mounted(
        <StrictMode>
          <History />
        </StrictMode>,
      );
      await view.settle(() => shown?.state.getLatestValue().status === 'ready');
      const clock = fakeClock(t);
      await clock.advance(60_000, 500);
      assert.equal(reload.mock.callCount(), 0);

      conversation.state.partialNext({ status: idle });
      assert.equal(reload.mock.callCount(), 1);
      await view.unmount();
    });
  });

  it('follows the conversation it is given, and lets go of the one before', async () => {
    const { api, counted } = counting();
    const first = AgentSessionState.preview({ status: streaming });
    const second = AgentSessionState.preview({ status: streaming });
    const view = hooked(
      ({ conversation }: { conversation: AgentSessionState | undefined }) =>
        useAgentHistoryState(api.agent('support'), { conversation }),
      { conversation: first as AgentSessionState | undefined },
    );
    await view.settle(
      (state) => state?.state.getLatestValue().status === 'ready',
    );
    const state = view.current;

    view.rerender({ conversation: second });
    first.state.partialNext({ status: idle });
    await settle();
    assert.equal(counted.queries, 1);
    second.state.partialNext({ status: idle });
    await settle();
    assert.equal(counted.queries, 2);

    second.state.partialNext({ status: streaming });
    view.rerender({ conversation: undefined });
    second.state.partialNext({ status: idle });
    await settle();
    assert.equal(counted.queries, 2);
    assert.equal(view.current, state);
    await view.unmount();
  });
});

describe('useAgentHistoryList', () => {
  const titled = (...titles: string[]) =>
    AgentHistoryState.preview({
      items: titles.map((title) => item(title, new Date(2026, 11, 22))),
    });
  type Props = AgentHistoryListOptions & {
    history: AgentHistoryState | undefined;
  };
  const shown = (props: Props) =>
    hooked(
      ({ history, ...rest }: Props) => useAgentHistoryList(history, rest),
      {
        ...props,
      },
    );
  const ids = (view: ReturnType<typeof shown>) =>
    view.current?.state.getLatestValue().items.map(({ id }) => id);

  it('makes one list per history, and closes it on unmount', async () => {
    const history = titled('refund', 'trip');
    const view = shown({ history, query: 'refund' });
    await view.settle((list) => list !== undefined);
    const first = view.current!;
    assert.deepEqual(ids(view), ['refund']);
    const closed = mock.method(first, 'close');

    view.rerender({ history, query: 'refund' });
    assert.equal(view.current, first);
    assert.equal(closed.mock.callCount(), 0);

    view.rerender({ history: titled('refund for March'), query: 'refund' });
    await view.settle((list) => list !== undefined && list !== first);
    assert.equal(closed.mock.callCount(), 1);
    assert.deepEqual(ids(view), ['refund for March']);
    // Never the list of another history, not for one render either.
    assert.ok(view.results.includes(undefined));

    const second = mock.method(view.current!, 'close');
    view.rerender({ history: undefined });
    await view.settle((list) => list === undefined);
    assert.equal(second.mock.callCount(), 1);
    await view.unmount();
  });

  it('follows the query and the filter it is given, and no equal filter', async () => {
    const history = titled('refund', 'trip');
    const view = shown({ history, filter: { project_id: 'health' } });
    await view.settle((list) => list !== undefined);
    const list = view.current!;
    const setFilter = mock.method(list, 'setFilter');

    view.rerender({ history, filter: { project_id: 'health' }, query: 'trip' });
    assert.deepEqual(ids(view), ['trip']);
    assert.equal(setFilter.mock.callCount(), 0);

    view.rerender({ history, filter: { project_id: 'billing' } });
    assert.equal(list.state.getLatestValue().query, '');
    assert.deepEqual(list.state.getLatestValue().filter, {
      project_id: 'billing',
    });
    assert.equal(view.current, list);
    await view.unmount();
  });

  it('leaves what the list was told itself, until an option changes', async () => {
    const history = titled('refund', 'trip');
    const view = shown({ history });
    await view.settle((list) => list !== undefined);

    view.current!.setQuery('trip');
    view.rerender({ history });
    assert.deepEqual(ids(view), ['trip']);
    view.rerender({ history, query: 'refund' });
    assert.deepEqual(ids(view), ['refund']);
    await view.unmount();
  });
});
