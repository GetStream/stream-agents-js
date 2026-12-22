import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { StrictMode } from 'react';

import { AgentSessionState } from '../src/agent-session/state.js';
import { type ThinkingStatus } from '../src/agent-session/types.js';
import {
  AgentHistoryState,
  StreamAgents,
  type AgentHistoryItem,
  type AgentHistoryStateOptions,
} from '../src/index.js';
import { historyGroups, useAgentHistoryState } from '../src/react.js';
import { settle } from './clock.js';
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

  it('counts a day of 23 hours, as summer time starts, as a whole one', (t) => {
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
