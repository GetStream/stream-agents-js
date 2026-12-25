import {
  AgentSessionState,
  type VoiceCallRecord,
} from '@stream-io/stream-agents/chat';
import type { MessageListRow } from '@stream-io/stream-agents/react';
import { act, render, screen } from '@testing-library/react-native';

import { MessageList } from '../src';
import { withVoiceCalls } from '../src/session/message-list/rows';
import { renderList, reply, update, user } from './list';

const entry = (id: string, isFromUser: boolean) =>
  ({
    entry: { id, isFromUser, message: { id } },
    key: id,
    kind: 'entry',
  }) as unknown as MessageListRow;
const tail = { key: 'tail', kind: 'tail' } as unknown as MessageListRow;

const call = (id: string, after?: VoiceCallRecord['after']) => ({
  after,
  durationMs: 1000,
  endedAt: new Date(0),
  id,
  outcome: 'ended' as const,
});

const ROWS = [
  entry('q1', true),
  entry('a1', false),
  entry('q2', true),
  entry('a2', false),
  tail,
];
const keys = (calls: Parameters<typeof withVoiceCalls>[1]) =>
  withVoiceCalls(ROWS, calls).map(({ key }) => key);

describe("where a voice call's line goes", () => {
  it('leaves the rows as they are without a call', () => {
    expect(withVoiceCalls(ROWS, [])).toBe(ROWS);
  });

  it('goes at the end until something is asked, and stays after its turn from then on', () => {
    expect(keys([call('c')])).toEqual(['q1', 'a1', 'q2', 'a2', 'c', 'tail']);
    expect(keys([call('c', { questionId: 'q1' })])).toEqual([
      'q1',
      'a1',
      'c',
      'q2',
      'a2',
      'tail',
    ]);
    expect(keys([call('c', { questionId: 'q2' })])).toEqual([
      'q1',
      'a1',
      'q2',
      'a2',
      'c',
      'tail',
    ]);
  });

  it('goes before the first question when nothing had been asked', () => {
    expect(keys([call('c', { questionId: undefined })])[0]).toBe('c');
  });

  it('follows its own last message when another call came next', () => {
    const rows = [entry('hi1', false), entry('hi2', false), tail];
    const before = { messageId: 'hi1', questionId: undefined };
    const placed = withVoiceCalls(rows, [
      call('c1', before),
      call('c2', before),
      call('c3'),
    ]);
    expect(placed.map(({ key }) => key)).toEqual([
      'hi1',
      'c1',
      'c2',
      'hi2',
      'c3',
      'tail',
    ]);
    expect(keys([call('c', { messageId: 'gone', questionId: 'q1' })])).toEqual([
      'q1',
      'a1',
      'c',
      'q2',
      'a2',
      'tail',
    ]);
  });

  it('keeps calls in a row in order, and leaves out one on another branch', () => {
    expect(
      keys([
        call('c1', { questionId: 'q1' }),
        call('c2', { questionId: 'q1' }),
        call('gone', { questionId: 'q9' }),
        call('c3'),
      ]),
    ).toEqual(['q1', 'a1', 'c1', 'c2', 'q2', 'a2', 'c3', 'tail']);
  });
});

describe('a call in the conversation', () => {
  it.each([
    ['ended', 272_000, 'Voice chat · 04:32'],
    ['failed', undefined, 'Voice chat failed'],
    ['cancelled', undefined, 'Voice chat cancelled'],
  ] as const)('says that it %s', (outcome, durationMs, text) => {
    const state = AgentSessionState.preview({ messages: [] });
    render(<MessageList state={state} />);
    expect(screen.queryByTestId('ai-voice-call-status')).toBeNull();
    act(() => state.voiceCallOver(outcome, durationMs));
    expect(screen.getByText(text)).toBeTruthy();
  });

  it('shows among the messages, above what is asked next', async () => {
    const messages = [user('q1', 'Hello'), reply('a1', 'Hi there')];
    const state = AgentSessionState.preview({ messages, reply: null });
    await renderList(<MessageList state={state} />);
    await update(() => state.voiceCallOver('ended', 5_000));
    expect(screen.getAllByText('Voice chat · 00:05')).toHaveLength(1);

    await update(() => state.createResponse('And now?'));
    const [{ after }] = state.voiceCalls.getLatestValue().calls as [
      VoiceCallRecord,
    ];
    expect(after).toEqual({ questionId: 'q1' });
    expect(screen.getAllByText('Voice chat · 00:05')).toHaveLength(1);
  });
});
