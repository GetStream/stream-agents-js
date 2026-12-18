import { AgentSessionState } from '@stream-io/stream-agents/chat';
import { screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { MessageList } from '../src/session/message-list/MessageList';
import { renderList, reply, user } from './list';

const mockScrollMessageToEnd = jest.fn();

jest.mock('@legendapp/list/keyboard', () => {
  const actual = jest.requireActual('@legendapp/list/keyboard');
  return {
    ...actual,
    useKeyboardScrollToEnd: (options: unknown) => {
      const result = actual.useKeyboardScrollToEnd(options);
      return {
        ...result,
        scrollMessageToEnd: (...args: unknown[]) => {
          mockScrollMessageToEnd(...args);
          return result.scrollMessageToEnd(...args);
        },
      };
    },
  };
});

const conversation = () =>
  AgentSessionState.preview({
    messages: [user('u1', 'Hello'), reply('a1', 'Hi!')],
    reply: null,
    status: { kind: 'idle' },
  });

const keyboardAwareList = () =>
  screen.UNSAFE_root.find(
    (node) =>
      typeof node.type !== 'string' &&
      node.props.contentInsetEndAdjustment !== undefined,
  );

describe('the room for the composer', () => {
  beforeEach(() => mockScrollMessageToEnd.mockClear());

  it('is the list inset, not padding under the last row', async () => {
    await renderList(<MessageList bottomInset={80} state={conversation()} />);

    const list = keyboardAwareList();
    expect(list.props.contentInsetEndAdjustment.value).toBe(80);
    expect(
      StyleSheet.flatten(list.props.contentContainerStyle).paddingBottom,
    ).toBeLessThan(80);
  });

  it('follows the composer, leaving the end in view to the keyboard-aware list', async () => {
    const state = conversation();
    const { rerender } = await renderList(
      <MessageList bottomInset={80} state={state} />,
    );
    const padding = StyleSheet.flatten(
      keyboardAwareList().props.contentContainerStyle,
    ).paddingBottom;

    await rerender(<MessageList bottomInset={116} state={state} />);

    const list = keyboardAwareList();
    expect(list.props.contentInsetEndAdjustment.value).toBe(116);
    expect(
      StyleSheet.flatten(list.props.contentContainerStyle).paddingBottom,
    ).toBe(padding);
    expect(mockScrollMessageToEnd).not.toHaveBeenCalled();
  });
});
