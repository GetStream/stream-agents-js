import {
  AgentSessionState,
  type VoiceCallRecord,
} from '@stream-io/stream-agents/chat';
import type { MessageListTurnRows } from '@stream-io/stream-agents/react';
import { act } from 'react';
import { describe, expect, it } from 'vitest';

import { MessageList } from '../src/index.js';
import { voiceCallsByTurn } from '../src/session/message-list/voiceCalls.js';
import { question, reply } from './fixtures.js';
import { render } from './render.js';

/** A turn of messages by their ids: one starting with `q` is the person's. */
const turn = (...ids: string[]) =>
  ({
    id: ids[0],
    rows: ids.map((id) => ({
      entry: { id, isFromUser: id.startsWith('q'), message: { id } },
      key: id,
      kind: 'entry',
    })),
    tail: undefined,
  }) as unknown as MessageListTurnRows;

const call = (
  id: string,
  after?: VoiceCallRecord['after'],
): VoiceCallRecord => ({
  after,
  durationMs: 1000,
  endedAt: new Date(0),
  id,
  outcome: 'ended',
});

const TURNS = [turn('q1', 'a1'), turn('q2', 'a2')];

/** Where each call goes, as `call: turn row`. */
const placed = (
  calls: readonly VoiceCallRecord[],
  turns: readonly MessageListTurnRows[] = TURNS,
) => {
  const { byTurn, leading } = voiceCallsByTurn(turns, calls);
  return [
    ...leading.map(({ id }) => `${id}: leading`),
    ...[...byTurn].flatMap(([turnId, lines]) =>
      lines.map(({ afterRow, call: { id } }) => `${id}: ${turnId} ${afterRow}`),
    ),
  ];
};

describe("where a voice call's line goes", () => {
  it('goes at the end until something is asked, and stays after its turn from then on', () => {
    expect(placed([])).toEqual([]);
    expect(placed([call('c')])).toEqual(['c: q2 1']);
    expect(
      placed([
        call('c1', { questionId: 'q1' }),
        call('c2', { questionId: 'q1' }),
      ]),
    ).toEqual(['c1: q1 1', 'c2: q1 1']);
  });

  it('goes before the first question when nothing had been asked, after what opened the conversation', () => {
    expect(placed([call('c', { questionId: undefined })])).toEqual([
      'c: leading',
    ]);
    expect(
      placed([call('c', { questionId: undefined })], [turn('hi1'), ...TURNS]),
    ).toEqual(['c: hi1 0']);
  });

  it('follows its own last message when another call came next', () => {
    const after = { messageId: 'hi1', questionId: undefined };
    expect(placed([call('c', after)], [turn('hi1', 'hi2')])).toEqual([
      'c: hi1 0',
    ]);
    expect(
      placed([call('c', { messageId: 'gone', questionId: 'q1' })]),
    ).toEqual(['c: q1 1']);
    // A message before its question says nothing of where it goes.
    expect(placed([call('c', { messageId: 'a1', questionId: 'q2' })])).toEqual([
      'c: q2 1',
    ]);
  });

  it('leaves out one on another branch', () => {
    expect(placed([call('c', { questionId: 'q9' })])).toEqual([]);
  });
});

describe('a call in the conversation', () => {
  const linesOf = (container: HTMLElement) =>
    [...container.querySelectorAll('.str-agents__voice-call-status')].map(
      (line) => line.textContent,
    );

  it.each([
    ['ended', 272_000, 'Voice chat · 04:32'],
    ['failed', undefined, 'Voice chat failed'],
    ['cancelled', undefined, 'Voice chat cancelled'],
  ] as const)(
    'says that a call %s, in an empty conversation too',
    (outcome, ms, text) => {
      const state = AgentSessionState.preview({ messages: [], reply: null });
      const { container } = render(<MessageList state={state} />);
      expect(linesOf(container)).toEqual([]);
      act(() => state.voiceCallOver(outcome, ms));
      expect(linesOf(container)).toEqual([text]);
    },
  );

  const talked = () =>
    AgentSessionState.preview({
      messages: [question('q1', 'Hi'), reply('a1', 'Hello')],
      reply: null,
    });

  it('shows after the last reply, and above what is asked next', () => {
    const state = talked();
    const { container } = render(<MessageList state={state} />);
    act(() => state.voiceCallOver('ended', 5_000));
    const before = () =>
      container.querySelector('.str-agents__voice-call-status')!
        .previousElementSibling?.textContent;
    expect(before()).toContain('Hello');

    act(() => state.createResponse('And now?'));
    expect(linesOf(container)).toEqual(['Voice chat · 00:05']);
    expect(before()).toContain('Hello');
  });

  it('shows in the slot of its own', () => {
    const state = talked();
    const { container } = render(
      <MessageList
        componentFactory={{
          VoiceCallStatus: ({ call: { outcome } }) => <p>A call, {outcome}</p>,
        }}
        state={state}
      />,
    );
    act(() => state.voiceCallOver('failed', undefined));
    expect(container.textContent).toContain('A call, failed');
    expect(linesOf(container)).toEqual([]);
  });
});
