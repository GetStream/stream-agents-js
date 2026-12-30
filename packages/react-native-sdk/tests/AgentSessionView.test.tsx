import {
  AgentSessionState,
  type AgentSessionStateValue,
  type AIMessage,
} from '@stream-io/stream-agents/chat';
import {
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardController } from 'react-native-keyboard-controller';
import { getAnimatedStyle } from 'react-native-reanimated';

import { thinkHarderChatOption } from '../src/composer/chat-options/thinkHarder';
import {
  MessageComposer,
  type MessageComposerProps,
} from '../src/composer/MessageComposer';

import { AIReplyActionsView } from '../src/message/AIReplyActionsView';
import {
  AgentSessionView,
  type AgentSessionViewProps,
} from '../src/session/AgentSessionView';
import { englishT } from './fixtures';
import { renderList, reply, update, user } from './list';

// On Jest's fake clock: the waits these tests make (animations, debounces, `waitFor`'s
// polling) pass as the clock moves rather than in real time.
jest.useFakeTimers();

// Under the root an app has, which a code block's scroller needs.
const show = (
  state: AgentSessionState,
  props: Partial<AgentSessionViewProps> = {},
) =>
  renderList(
    <GestureHandlerRootView>
      <AgentSessionView state={state} {...props} />
    </GestureHandlerRootView>,
  );

// Reanimated types this as its web stub, which takes nothing.
const animatedStyleOf = getAnimatedStyle as unknown as (view: {
  props: Record<string, unknown>;
}) => object;

const input = () => screen.queryByPlaceholderText('Ask anything');

const failed = (isOffline: boolean) =>
  ({
    cause: undefined,
    isOffline,
    kind: 'failed',
    message: "The agent wasn't found",
  }) as const;

const conversation: readonly AIMessage[] = [
  user('u1', "What's the weather?"),
  reply('a1', 'Sunny, 24°C.'),
];

describe('AgentSessionView', () => {
  it('resets the draft when the conversation changes in place', async () => {
    const { rerender } = await show(
      AgentSessionState.preview({ messages: [] }),
    );
    fireEvent.changeText(input()!, 'Only for A');
    expect(input()?.props.value).toBe('Only for A');
    await rerender(
      <GestureHandlerRootView>
        <AgentSessionView state={AgentSessionState.preview({ messages: [] })} />
      </GestureHandlerRootView>,
    );
    expect(input()?.props.value).toBe('');
  });

  it("shows the preview's conversation: the question, and the reply's markdown with its code", async () => {
    await show(AgentSessionState.preview({ reply: null }));
    // A view that dropped the messages, or the reply's markdown, fails here.
    expect(
      within(screen.getByTestId('ai-user-message')).getByText(
        'How do I show a conversation with an agent in React?',
      ),
    ).toBeTruthy();
    const answer = screen.getByTestId('ai-assistant-message');
    // Its inline code and its code block show without their backticks.
    expect(
      within(answer).getAllByText('AgentSessionState').length,
    ).toBeGreaterThan(0);
    expect(within(answer).queryByText(/`/)).toBeNull();
    await waitFor(() =>
      expect(
        within(answer).getByText(/<AgentSessionView state=\{state\} \/>/),
      ).toBeTruthy(),
    );
    expect(input()).toBeTruthy();
  });

  it('shows the empty state, and no messages, for a conversation without any', async () => {
    await show(AgentSessionState.preview({ messages: [], reply: null }));
    expect(screen.getByTestId('ai-session-empty')).toBeTruthy();
    expect(screen.queryByTestId('ai-user-message')).toBeNull();
    // The person can ask the first question.
    expect(input()).toBeTruthy();
  });

  it('shows why the session failed in place of the conversation, with a retry', async () => {
    await show(
      AgentSessionState.preview({
        connection: failed(false),
        messages: [],
        reply: null,
      }),
    );
    expect(screen.getByText("Couldn't connect")).toBeTruthy();
    expect(screen.getByText("The agent wasn't found")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.queryByTestId('ai-message-list')).toBeNull();
    expect(input()).toBeNull();
  });

  it("says the device is offline, not the session's error, when that is why it failed", async () => {
    await show(
      AgentSessionState.preview({
        connection: failed(true),
        messages: [],
        reply: null,
      }),
    );
    expect(screen.getByText("You're offline")).toBeTruthy();
    expect(screen.queryByText("The agent wasn't found")).toBeNull();
  });

  // Defect: the messages and the composer going away when a session could not open again.
  it('keeps the messages and what is written when the session could not open again, and says why', async () => {
    const state = AgentSessionState.preview({
      messages: conversation,
      reply: null,
    });
    await show(state);
    fireEvent.changeText(input()!, 'And tomorrow?');

    await update(() => state.state.partialNext({ connection: failed(false) }));
    expect(screen.getByText('Sunny, 24°C.')).toBeTruthy();
    expect(input()?.props.value).toBe('And tomorrow?');
    expect(screen.queryByText("Couldn't connect")).toBeNull();
    expect(screen.getByText("The agent wasn't found")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();

    await update(() =>
      state.state.partialNext({ connection: { kind: 'ready' } }),
    );
    expect(screen.queryByText("The agent wasn't found")).toBeNull();
  });

  it('shows the conversation under a banner while the device is offline', async () => {
    const state = AgentSessionState.preview({
      messages: conversation,
      reply: null,
    });
    await show(state);
    expect(
      screen.queryByText(
        "You're offline. Messages will send when you're back.",
      ),
    ).toBeNull();

    await update(() => state.state.partialNext({ isOffline: true }));
    expect(
      screen.getByText("You're offline. Messages will send when you're back."),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.getByText('Sunny, 24°C.')).toBeTruthy();
    expect(input()).toBeTruthy();
  });

  it('shows that it connects in place of an empty conversation, and over one that had a session', async () => {
    const connecting = { kind: 'connecting' } as const;
    const fresh = await show(
      AgentSessionState.preview({
        connection: connecting,
        messages: [],
        reply: null,
      }),
    );
    // There's nothing to show yet, nor to ask in.
    expect(screen.getByText('Connecting…')).toBeTruthy();
    expect(screen.queryByTestId('ai-message-list')).toBeNull();
    expect(input()).toBeNull();
    fresh.unmount();

    // The first question of a new conversation shows on its own while its first session opens.
    const state = AgentSessionState.preview({
      connection: connecting,
      messages: conversation,
      reply: null,
    });
    await show(state);
    expect(screen.queryByText('Connecting…')).toBeNull();

    // A conversation that reconnects keeps its messages, and the composer to write the next one.
    await update(() =>
      state.state.partialNext({
        session: {} as NonNullable<AgentSessionStateValue['session']>,
      }),
    );
    expect(screen.getByText('Connecting…')).toBeTruthy();
    expect(screen.getByText('Sunny, 24°C.')).toBeTruthy();
    expect(input()).toBeTruthy();
  });

  // Defect: the composer going away, and the keyboard with it, under the person writing in it.
  it('keeps the greeting and what is written while a new conversation opens, or could not', async () => {
    const state = AgentSessionState.preview({
      connection: { kind: 'idle' },
      messages: [],
      reply: null,
    });
    await show(state);
    fireEvent.changeText(input()!, 'Plan a trip');

    await update(() =>
      state.state.partialNext({ connection: { kind: 'connecting' } }),
    );
    expect(screen.queryByText('Connecting…')).toBeNull();
    expect(screen.getByTestId('ai-session-empty')).toBeTruthy();
    expect(input()?.props.value).toBe('Plan a trip');

    await update(() => state.state.partialNext({ connection: failed(false) }));
    expect(screen.queryByText("Couldn't connect")).toBeNull();
    expect(input()?.props.value).toBe('Plan a trip');
  });

  // Defect: centered as if the keyboard were down, so partly behind the composer riding it.
  it('shows that it connects above the keyboard', async () => {
    const closed = KeyboardController.state();
    const keyboard = jest
      .mocked(KeyboardController.state)
      .mockReturnValue({ ...closed, height: 300 });
    try {
      const state = AgentSessionState.preview({
        messages: conversation,
        reply: null,
      });
      await show(state);
      await update(() =>
        state.state.partialNext({
          connection: { kind: 'connecting' },
          session: {} as NonNullable<AgentSessionStateValue['session']>,
        }),
      );
      // The composer's height, as `layOut` gives it, and the keyboard's.
      expect(
        animatedStyleOf(screen.getByTestId('ai-session-connecting')),
      ).toMatchObject({ paddingBottom: 60 + 300 });
      // The messages under it still scroll.
      expect(screen.getByTestId('ai-session-connecting')).toHaveProp(
        'pointerEvents',
        'none',
      );
    } finally {
      keyboard.mockReturnValue(closed);
    }
  });

  it('puts a picked starter in the composer to send, and offers starters only while the conversation is empty', async () => {
    const state = AgentSessionState.preview({ messages: [], reply: null });
    await show(state, { suggestions: ['Where is my order?'] });
    fireEvent.press(
      within(screen.getByTestId('ai-suggestions')).getByRole('button', {
        name: 'Where is my order?',
      }),
    );

    // A starter asked at once left no way to change it first.
    await waitFor(() =>
      expect(input()?.props.value).toBe('Where is my order?'),
    );
    expect(state.state.getLatestValue().messages).toEqual([]);
    fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    expect(
      state.state
        .getLatestValue()
        .messages.map(({ role, text }) => ({ role, text })),
    ).toEqual([{ role: 'user', text: 'Where is my order?' }]);
    await update(() => undefined);
    expect(screen.queryByTestId('ai-suggestions')).toBeNull();
    state.interrupt();
  });

  it('offers its starters under the greeting, and again once the picked one is taken out of the composer', async () => {
    await show(AgentSessionState.preview({ messages: [], reply: null }), {
      suggestions: ['Where is my order?', 'Track a parcel'],
    });
    const starters = () =>
      within(screen.getByTestId('ai-message-list-empty')).getByTestId(
        'ai-suggestions',
      );
    const layOut = () =>
      fireEvent(starters(), 'layout', {
        nativeEvent: { layout: { height: 800, width: 400, x: 0, y: 0 } },
      });
    layOut();
    fireEvent.press(within(starters()).getByRole('button'));
    layOut();
    fireEvent.press(screen.getByRole('button', { name: 'Track a parcel' }));
    await waitFor(() => expect(input()?.props.value).toBe('Track a parcel'));
    expect(screen.queryByTestId('ai-suggestions')).toBeNull();

    // Starters gone for good after a pick, or their list left open behind the composer.
    fireEvent.changeText(input()!, '');
    await waitFor(() =>
      expect(within(starters()).getAllByRole('button')).toHaveLength(1),
    );
  });

  it('asks a starter with the reasoning effort of the way to ask picked in the composer', async () => {
    const state = AgentSessionState.preview({ messages: [], reply: null });
    const createResponse = jest.spyOn(state, 'createResponse');
    const option = thinkHarderChatOption(englishT);
    const WithOptions = (props: MessageComposerProps) => (
      <MessageComposer {...props} chatOptions={[option]} />
    );
    await show(state, {
      componentFactory: { MessageComposer: WithOptions },
      suggestions: ['Plan my trip'],
    });

    fireEvent.press(screen.getByRole('button', { name: 'Add files' }));
    fireEvent.press(screen.getByRole('radio'));
    await waitFor(() =>
      expect(screen.queryByTestId('ai-composer-attach-menu')).toBeNull(),
    );
    fireEvent.press(
      within(screen.getByTestId('ai-suggestions')).getByRole('button', {
        name: 'Plan my trip',
      }),
    );
    await waitFor(() => expect(input()?.props.value).toBe('Plan my trip'));
    fireEvent.press(screen.getByRole('button', { name: 'Send' }));

    // A starter asked past the composer went without the effort the person picked.
    expect(option.reasoningEffort).toBeDefined();
    expect(createResponse).toHaveBeenCalledWith('Plan my trip', {
      reasoningEffort: option.reasoningEffort,
    });
    state.interrupt();
  });

  it('shows no reply actions by default, and those of the ReplyActions slot when given', async () => {
    const plain = await show(
      AgentSessionState.preview({ messages: conversation, reply: null }),
    );
    // A default that showed copy or rate buttons under every reply fails here.
    expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
    expect(screen.queryByTestId('ai-reply-actions')).toBeNull();
    plain.unmount();

    await show(
      AgentSessionState.preview({ messages: conversation, reply: null }),
      {
        componentFactory: { ReplyActions: AIReplyActionsView },
      },
    );
    // Share, as Copy needs the clipboard package an app installs.
    expect(await screen.findByRole('button', { name: 'Share' })).toBeTruthy();
  });

  it('edits a question in its own composer', async () => {
    const state = AgentSessionState.preview({
      messages: conversation,
      reply: null,
    });
    // A session that can edit its questions, which the preview can't.
    state.canEdit = () => true;
    await show(state, { actions: ['edit'] });
    expect(input()?.props.value).toBe('');

    fireEvent.press(screen.getByRole('button', { name: 'Edit' }));
    // A list handed a composer of its own would fill one nobody sees.
    expect(input()?.props.value).toBe("What's the weather?");
  });
});
