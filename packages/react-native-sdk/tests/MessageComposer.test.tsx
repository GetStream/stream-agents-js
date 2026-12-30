import { AgentSessionState } from '@stream-io/stream-agents/chat';
import { useMessageComposerState } from '@stream-io/stream-agents/react';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react-native';
import { setVoiceLive } from '../src/internal/voiceActivity';
import { useEffect } from 'react';
import { Image, Keyboard, Platform, Pressable, Text } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import type { SharedValue } from 'react-native-reanimated';

import { thinkHarderChatOption } from '../src/composer/chat-options/thinkHarder';
import {
  MessageComposer,
  type MessageComposerProps,
} from '../src/composer/MessageComposer';
import { MessageComposerState } from '../src/composer/MessageComposerState';
import { type SuggestionContentProps } from '../src/composer/suggestions/SuggestionCardContent';
import { useSuggestionCard } from '../src/composer/suggestions/context';
import {
  SuggestionCardDeck,
  type SuggestionCardDeckProps,
} from '../src/composer/suggestions/SuggestionCardDeck';
import { useStarters } from '../src/composer/useStarters';
import { ComponentFactoryProvider } from '../src/session/component-factory/context';
import { englishT, question, reply } from './fixtures';
import { givePhotoFiles } from './photoFiles';

// On Jest's fake clock: the waits these tests make (animations, debounces, `waitFor`'s
// polling) pass as the clock moves rather than in real time.
jest.useFakeTimers();

const asked = (state: AgentSessionState) =>
  state.state
    .getLatestValue()
    .messages.filter(({ role }) => role === 'user')
    .map(({ text }) => text);

const lastAttachmentUrls = (state: AgentSessionState) =>
  (state.state.getLatestValue().messages.at(-1)?.attachments ?? []).map(
    ({ url }) => url,
  );

const input = () => screen.getByPlaceholderText('Ask anything');

const setUp = (props: Partial<MessageComposerProps> = {}) => {
  const state =
    props.state ?? AgentSessionState.preview({ messages: [], reply: null });
  const composer = props.composerState ?? new MessageComposerState();
  const utils = render(
    <MessageComposer {...props} composerState={composer} state={state} />,
  );
  return { ...utils, composer, state };
};

const openMenu = () =>
  fireEvent.press(screen.getByRole('button', { name: 'Add files' }));

const menuClosed = () =>
  waitFor(() =>
    expect(screen.queryByTestId('ai-composer-attach-menu')).toBeNull(),
  );

const layOutSuggestions = () =>
  fireEvent(screen.getByTestId('ai-suggestions'), 'layout', {
    nativeEvent: { layout: { height: 800, width: 400, x: 0, y: 0 } },
  });

const sendButton = () => screen.getByRole('button', { name: 'Send' });

describe('MessageComposer', () => {
  // Defect: text sent untrimmed, or the draft left in the box after it was asked.
  it('sends the text trimmed, and empties itself', () => {
    const { state } = setUp();

    fireEvent.changeText(input(), '  Where is my order?\n ');
    fireEvent.press(screen.getByRole('button', { name: 'Send' }));

    expect(asked(state)).toEqual(['Where is my order?']);
    expect(input().props.value).toBe('');
  });

  it('moves the entire composer with the keyboard so no stationary parent clips Send', () => {
    const { root } = setUp();
    expect(root.props.testID).toBe('ai-composer-sticky');
  });

  // Defect: a send button for an empty or blank draft, which would ask nothing.
  it("can't send while the text is empty or only spaces", () => {
    const { state } = setUp();

    expect(sendButton().props.accessibilityState.disabled).toBe(true);
    fireEvent.changeText(input(), '   \n  ');
    expect(sendButton().props.accessibilityState.disabled).toBe(true);
    fireEvent.press(sendButton());
    expect(asked(state)).toEqual([]);
  });

  // Defect: a question sent while the agent answers, or a stop button that doesn't stop it.
  it('stops the agent while it answers, and sends nothing meanwhile', () => {
    const state = AgentSessionState.preview({
      messages: [question('q1', 'Plan my trip'), reply('r1', 'First, Ohrid')],
      status: { kind: 'streaming' },
      reply: null,
    });
    setUp({ state });

    fireEvent.changeText(input(), 'And then?');
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();

    fireEvent.press(screen.getByRole('button', { name: 'Stop' }));

    expect(state.state.getLatestValue().status.kind).toBe('idle');
    expect(asked(state)).toEqual(['Plan my trip']);
    expect(input().props.value).toBe('And then?');
    expect(screen.getByRole('button', { name: 'Send' })).toBeTruthy();
  });

  // Defect: the way to ask dropped after one question, or a chip that can't take it back.
  it('keeps the way to ask picked across questions, closes the menu on picking, and takes it back', async () => {
    const { composer, state } = setUp({
      chatOptions: [thinkHarderChatOption(englishT)],
    });

    openMenu();
    expect(
      screen.getByRole('radio', { checked: false, name: 'Think harder' }),
    ).toBeTruthy();
    fireEvent.press(screen.getByRole('radio'));
    await menuClosed();

    expect(composer.getSnapshot().pickerShown).toBe(false);
    expect(screen.getByTestId('ai-selected-chat-option')).toBeTruthy();

    fireEvent.changeText(input(), 'Compare the two fares');
    fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    fireEvent.changeText(input(), 'And the cheaper one?');
    fireEvent.press(screen.getByRole('button', { name: 'Send' }));

    expect(asked(state)).toEqual([
      'Compare the two fares',
      'And the cheaper one?',
    ]);
    expect(screen.getByTestId('ai-selected-chat-option')).toBeTruthy();

    fireEvent.press(
      screen.getByRole('button', { name: 'Remove Think harder' }),
    );
    expect(composer.getSnapshot().selectedChatOption).toBeUndefined();
    expect(screen.queryByTestId('ai-selected-chat-option')).toBeNull();
  });

  // Defect: picking the option already picked picks it again rather than taking it back.
  it('takes a way to ask back when it is picked again', async () => {
    const { composer } = setUp({
      chatOptions: [{ id: 'search', title: 'Web search' }],
    });

    openMenu();
    fireEvent.press(screen.getByRole('radio'));
    await menuClosed();
    // Without a short title, the chip shows the title.
    expect(
      screen.getByRole('button', { name: 'Remove Web search' }),
    ).toBeTruthy();

    openMenu();
    expect(screen.getByRole('radio', { checked: true })).toBeTruthy();
    fireEvent.press(screen.getByRole('radio'));
    await menuClosed();

    expect(composer.getSnapshot().selectedChatOption).toBeUndefined();
    expect(screen.queryByTestId('ai-selected-chat-option')).toBeNull();
  });

  // Defect: a "+" that opens an empty menu when the app has no photo picker and no ways to ask.
  it('offers no menu without a photo picker or a way to ask', () => {
    setUp();

    expect(screen.queryByRole('button', { name: 'Add files' })).toBeNull();
  });

  // Defect: a photo sent by its local file URL, which the router can't reach, or one left in the
  // composer after it was asked.
  it('shows the photos picked, removes one, and asks with the rest inline', async () => {
    const { composer, state } = setUp();
    act(() =>
      composer.addAttachments([
        {
          base64: 'AAAA',
          mimeType: 'image/png',
          name: 'boarding.png',
          uri: 'file:///boarding.png',
        },
        { base64: 'BBBB', name: 'pass.jpg', uri: 'file:///pass.jpg' },
      ]),
    );
    expect(screen.UNSAFE_getAllByType(Image)).toHaveLength(2);

    fireEvent.press(
      screen.getByRole('button', { name: 'Remove photo 2 of 2' }),
    );
    expect(composer.getSnapshot().attachments.map(({ name }) => name)).toEqual([
      'boarding.png',
    ]);
    expect(screen.UNSAFE_getAllByType(Image)).toHaveLength(1);

    fireEvent.changeText(input(), 'Which gate?');
    fireEvent.press(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() => expect(asked(state)).toEqual(['Which gate?']));
    expect(lastAttachmentUrls(state)).toEqual(['data:image/png;base64,AAAA']);
    expect(composer.getSnapshot()).toMatchObject({ attachments: [], text: '' });
  });

  // Defect: a question of photos alone can't be sent, as the kit's text-only send button had it.
  it('asks with photos alone, without text', async () => {
    const { composer, state } = setUp();
    act(() =>
      composer.addAttachments([
        { base64: 'AAAA', name: 'receipt.jpg', uri: 'file:///receipt.jpg' },
      ]),
    );

    fireEvent.press(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() =>
      expect(lastAttachmentUrls(state)).toEqual([
        'data:image/jpeg;base64,AAAA',
      ]),
    );
    expect(asked(state)).toEqual(['']);
  });

  // Defect: the `images` an app passes, such as to shrink or upload the photos, is ignored.
  it("asks with the pictures the app's `images` makes of the photos", async () => {
    const { composer, state } = setUp({
      images: (attachments) =>
        Promise.resolve(
          attachments.map(({ name }) => ({
            url: `https://cdn.example/${name}`,
          })),
        ),
    });
    act(() =>
      composer.addAttachments([
        { name: 'ohrid.jpg', uri: 'file:///ohrid.jpg' },
      ]),
    );

    fireEvent.changeText(input(), 'Where is this?');
    fireEvent.press(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() =>
      expect(lastAttachmentUrls(state)).toEqual([
        'https://cdn.example/ohrid.jpg',
      ]),
    );
  });

  it('keeps the draft on upload failure and retries the complete send', async () => {
    const images = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([{ url: 'https://cdn.example/one' }]);
    const { composer, state } = setUp({ images });
    act(() =>
      composer.addAttachments([{ name: 'one.jpg', uri: 'file:///one.jpg' }]),
    );
    fireEvent.changeText(input(), 'Where?');
    fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    const retry = await screen.findByTestId('ai-composer-photos-failed-action');
    expect(asked(state)).toEqual([]);
    expect(composer.getSnapshot().text).toBe('Where?');
    expect(composer.getSnapshot().attachments).toHaveLength(1);
    fireEvent.press(retry);
    await waitFor(() => expect(asked(state)).toEqual(['Where?']));
    expect(lastAttachmentUrls(state)).toEqual(['https://cdn.example/one']);
    expect(composer.getSnapshot()).toMatchObject({ attachments: [], text: '' });
  });

  it('retries failed local reads before an overlapping upload failure', async () => {
    const restore = givePhotoFiles({ 'file:///two.jpg': 'TWO' });
    try {
      let failUpload!: () => void;
      const upload = new Promise<never>((_, reject) => {
        failUpload = () => reject(new Error('offline'));
      });
      const images = jest
        .fn()
        .mockReturnValueOnce(upload)
        .mockResolvedValueOnce([
          { url: 'https://cdn.example/one' },
          { url: 'https://cdn.example/two' },
        ]);
      const { composer, state } = setUp({ images });
      act(() => composer.addAttachments([{ uri: 'https://cdn.example/one' }]));
      fireEvent.changeText(input(), 'Both');
      fireEvent.press(sendButton());
      act(() =>
        composer.addAttachments([{ uri: 'file:///two.jpg', status: 'failed' }]),
      );
      await act(async () => failUpload());
      expect(composer.getSnapshot().conversionFailureCount).toBe(1);
      expect(
        screen.queryByTestId('ai-composer-photos-failed-action'),
      ).toBeNull();
      fireEvent.press(
        screen.getByRole('button', { name: 'Photo 2 of 2 failed to load' }),
      );
      await waitFor(() =>
        expect(composer.getSnapshot().attachments[1]?.base64).toBe('TWO'),
      );
      expect(asked(state)).toEqual([]);
      expect(images).toHaveBeenCalledTimes(1);
      fireEvent.press(sendButton());
      await waitFor(() => expect(asked(state)).toEqual(['Both']));
      expect(lastAttachmentUrls(state)).toHaveLength(2);
    } finally {
      restore();
    }
  });

  it('hides conversion retry during an edit and restores it after cancelling', async () => {
    const images = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([{ url: 'https://cdn.example/one' }]);
    const { composer, state } = setUp({ images });
    act(() =>
      composer.addAttachments([{ name: 'one.jpg', uri: 'file:///one.jpg' }]),
    );
    fireEvent.changeText(input(), 'Caption');
    fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    const retry = 'ai-composer-photos-failed-action';
    await screen.findByTestId(retry);
    const save = jest.fn();
    act(() => composer.startEditing('Earlier question', save));
    expect(screen.queryByTestId(retry)).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'Cancel editing' }));
    expect(input().props.value).toBe('Caption');
    fireEvent.press(screen.getByTestId(retry));
    await waitFor(() =>
      expect(lastAttachmentUrls(state)).toEqual(['https://cdn.example/one']),
    );
    expect(asked(state)).toEqual(['Caption']);
    expect(save).not.toHaveBeenCalled();
    expect(images).toHaveBeenCalledTimes(2);
  });

  // Defect: the composer emptied once its photos were read, losing what was written and picked
  // while they were.
  it('takes only what was sent out of the composer, keeping what was written and picked meanwhile', async () => {
    let read: (images: { url: string }[]) => void = () => {};
    const { composer, state } = setUp({
      images: () => new Promise((resolve) => (read = resolve)),
    });
    act(() =>
      composer.addAttachments([
        { name: 'ohrid.jpg', uri: 'file:///ohrid.jpg' },
      ]),
    );
    fireEvent.changeText(input(), 'Where is this?');
    fireEvent.press(screen.getByRole('button', { name: 'Send' }));

    fireEvent.changeText(input(), 'Where is this? And when was it built?');
    act(() =>
      composer.addAttachments([{ name: 'bay.jpg', uri: 'file:///bay.jpg' }]),
    );
    await act(async () => read([{ url: 'https://cdn.example/ohrid.jpg' }]));

    expect(asked(state)).toEqual(['Where is this?']);
    expect(composer.getSnapshot().text).toBe('And when was it built?');
    expect(composer.getSnapshot().attachments.map(({ name }) => name)).toEqual([
      'bay.jpg',
    ]);
  });

  // Defect: an edit asked as a new question, photos picked during an edit dropped without a word,
  // or a cancel that leaves the old text in the box.
  it('says the person is editing, saves the edit on send, and cancels it', () => {
    const { composer, state } = setUp({
      chatOptions: [thinkHarderChatOption(englishT)],
    });
    const saved: string[] = [];
    expect(screen.queryByTestId('ai-editing-message')).toBeNull();

    act(() => composer.startEditing('Plan Lisbon', (text) => saved.push(text)));

    expect(screen.getByText('Editing')).toBeTruthy();
    expect(input().props.value).toBe('Plan Lisbon');
    expect(screen.getByRole('button', { name: 'Add files' })).toBeDisabled();

    fireEvent.changeText(input(), ' Plan Porto ');
    fireEvent.press(screen.getByRole('button', { name: 'Send' }));

    expect(saved).toEqual(['Plan Porto']);
    expect(asked(state)).toEqual([]);
    expect(composer.getSnapshot()).toMatchObject({
      editing: undefined,
      text: '',
    });
    expect(screen.queryByTestId('ai-editing-message')).toBeNull();

    act(() => composer.startEditing('Plan Skopje', (text) => saved.push(text)));
    fireEvent.press(screen.getByRole('button', { name: 'Cancel editing' }));

    expect(screen.queryByTestId('ai-editing-message')).toBeNull();
    expect(composer.getSnapshot()).toMatchObject({
      editing: undefined,
      text: '',
    });
    expect(saved).toEqual(['Plan Porto']);
  });

  // Defect: a disabled composer that still takes text or asks, or one that can't stop an answer.
  it('takes nothing while disabled, but still stops an answer under way', () => {
    const state = AgentSessionState.preview({
      messages: [question('q1', 'Plan my trip')],
      status: { kind: 'streaming' },
      reply: null,
    });
    const { rerender } = render(
      <MessageComposer
        disabled
        state={AgentSessionState.preview({ messages: [], reply: null })}
      />,
    );

    expect(input().props.editable).toBe(false);
    fireEvent.changeText(input(), 'Hello');
    expect(sendButton().props.accessibilityState.disabled).toBe(true);

    rerender(<MessageComposer disabled state={state} />);
    fireEvent.press(screen.getByRole('button', { name: 'Stop' }));
    expect(state.state.getLatestValue().status.kind).toBe('idle');
  });

  // Defect: composers sharing one draft, as a module-level store would have them.
  it('keeps the draft of each composer its own', () => {
    render(
      <>
        <MessageComposer
          state={AgentSessionState.preview({ messages: [], reply: null })}
        />
        <MessageComposer
          state={AgentSessionState.preview({ messages: [], reply: null })}
        />
      </>,
    );
    const [first, second] = screen.getAllByPlaceholderText('Ask anything');

    fireEvent.changeText(first!, 'first');
    expect([first!.props.value, second!.props.value]).toEqual(['first', '']);
  });

  // Defect: an app writing its chat options anew on each render loops, or offers each twice.
  it('settles when an app writes its chat options anew on each render of a parent that follows the composer', async () => {
    const composer = new MessageComposerState();
    let renders = 0;
    const Parent = () => {
      renders += 1;
      const { text } = useMessageComposerState(composer);
      return (
        <>
          <Text testID="length">{text.length}</Text>
          <MessageComposer
            chatOptions={[thinkHarderChatOption(englishT)]}
            composerState={composer}
            state={AgentSessionState.preview({ messages: [], reply: null })}
          />
        </>
      );
    };
    render(<Parent />);

    fireEvent.changeText(input(), 'Hi');
    expect(screen.getByTestId('length').props.children).toBe(2);
    const settled = renders;
    fireEvent.changeText(input(), 'Hi!');
    expect(renders - settled).toBeLessThanOrEqual(2);

    openMenu();
    expect(screen.getAllByRole('radio')).toHaveLength(1);
  });

  // Defect: the header or the trailing view missing, or a trailing view whose presses don't reach it.
  it('shows the header above the composer and the trailing view after it, whose presses reach it', () => {
    const talks: string[] = [];
    setUp({
      composerFactory: {
        TrailingComposerView: () => (
          <Pressable
            accessibilityLabel="Talk"
            accessibilityRole="button"
            onPress={() => talks.push('talk')}
          />
        ),
      },
      header: <Text>Starters</Text>,
    });

    expect(screen.getByText('Starters')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Talk' }));
    expect(talks).toEqual(['talk']);
  });

  // Defect: the dictation slot gone once there is text, or shown when the app turned it off.
  it('shows the dictation slot before the main button, and none with dictation off', () => {
    const Dictate = () => <Text>dictate</Text>;
    const { unmount } = setUp({
      composerFactory: { ComposerInputTrailingView: Dictate },
    });
    expect(screen.getByText('dictate')).toBeTruthy();

    fireEvent.changeText(input(), 'Hello');
    expect(screen.getByText('dictate')).toBeTruthy();
    expect(sendButton().props.accessibilityState.disabled).toBe(false);
    unmount();

    setUp({
      composerFactory: { ComposerInputTrailingView: Dictate },
      enableVoiceDictation: false,
    });
    expect(screen.queryByText('dictate')).toBeNull();
    expect(input()).toBeTruthy();
  });
});

describe('the attach menu and the main button', () => {
  // Defect: a menu that can't be closed, or a plus that doesn't say it closes it.
  it('opens above the plus, which turns to a close button, and closes from it or a tap outside', async () => {
    setUp({ chatOptions: [{ id: 'search', title: 'Web search' }] });

    openMenu();
    expect(screen.getByTestId('ai-composer-attach-menu')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add files' })).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await menuClosed();

    openMenu();
    // The backdrop is no stop for a screen reader, which closes the menu with its close button.
    fireEvent.press(
      screen.getByTestId('ai-composer-attach-menu-backdrop', {
        includeHiddenElements: true,
      }),
    );
    await menuClosed();
    expect(screen.getByRole('button', { name: 'Add files' })).toBeTruthy();
  });

  // Defect: voice mode offered over a draft, or a send button that can't be told from it.
  it('offers voice mode while there is nothing to send, and send once there is', () => {
    const voice: string[] = [];
    setUp({ onStartVoice: () => voice.push('voice') });

    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'Start voice mode' }));
    expect(voice).toEqual(['voice']);

    fireEvent.changeText(input(), 'Hello');
    expect(
      screen.queryByRole('button', { name: 'Start voice mode' }),
    ).toBeNull();
    expect(sendButton().props.accessibilityState.disabled).toBe(false);
  });

  // Defect: a second call offered over the one that is up.
  it('keeps voice mode and dictation off while a call is up', () => {
    const start = jest.fn();
    setUp({ onStartVoice: start });
    act(() => setVoiceLive(true));
    const button = screen.getByRole('button', { name: 'Start voice mode' });
    expect(button.props.accessibilityState.disabled).toBe(true);
    fireEvent.press(button);
    expect(start).not.toHaveBeenCalled();
    act(() => setVoiceLive(false));
    fireEvent.press(screen.getByRole('button', { name: 'Start voice mode' }));
    expect(start).toHaveBeenCalledTimes(1);
  });

  // Defect: the text losing its focus, and the keyboard, as the composer grows to two rows.
  it('keeps one line until focused, then the same text over a row of buttons', () => {
    setUp({ chatOptions: [{ id: 'search', title: 'Web search' }] });
    const field = input();

    fireEvent(field, 'focus');
    fireEvent.changeText(field, 'Hello');

    expect(input()).toBe(field);
    expect(screen.getByRole('button', { name: 'Add files' })).toBeTruthy();
    expect(sendButton().props.accessibilityState.disabled).toBe(false);
  });

  describe('growing to two rows on focus', () => {
    const twoRows = () => {
      let node = input().parent;
      while (
        node &&
        (node.props.scrollEnabled === undefined || 'multiline' in node.props)
      )
        node = node.parent;
      return node?.props.scrollEnabled;
    };
    let keyboard: Record<string, () => void>;
    let frames: FrameRequestCallback[];
    const nextFrame = () =>
      act(() => {
        frames.splice(0).forEach((callback) => callback(0));
      });

    beforeEach(() => {
      keyboard = {};
      frames = [];
      const addListener = Keyboard.addListener.bind(Keyboard);
      jest
        .spyOn(Keyboard, 'addListener')
        .mockImplementation((event, listener, context) => {
          keyboard[event] = () => act(() => listener({} as never));
          return addListener(event, listener, context);
        });
      jest
        .spyOn(globalThis, 'requestAnimationFrame')
        .mockImplementation((callback) => frames.push(callback));
    });

    afterEach(() => jest.restoreAllMocks());

    // Defect: on iOS, a render on focus lands as the keyboard starts and makes the list jump.
    it('on iOS, grows only in the frame after the keyboard starts to open', () => {
      setUp();
      fireEvent(input(), 'focus');
      nextFrame();
      expect(twoRows()).toBe(false);

      keyboard.keyboardWillShow?.();
      expect(twoRows()).toBe(false);
      nextFrame();
      expect(twoRows()).toBe(true);
    });

    // Defect: on iOS, a render on blur lands as the keyboard starts to close and makes the list jump.
    it('on iOS, collapses in the frame after the text loses its focus once the keyboard is closing', () => {
      setUp();
      fireEvent(input(), 'focus');
      keyboard.keyboardWillShow?.();
      nextFrame();

      keyboard.keyboardWillHide?.();
      nextFrame();
      expect(twoRows()).toBe(true);

      fireEvent(input(), 'blur');
      expect(twoRows()).toBe(true);
      nextFrame();
      expect(twoRows()).toBe(false);
    });

    it('on iOS, collapses once the keyboard starts to close after the text loses its focus', () => {
      setUp();
      fireEvent(input(), 'focus');
      keyboard.keyboardWillShow?.();
      nextFrame();

      fireEvent(input(), 'blur');
      nextFrame();
      expect(twoRows()).toBe(true);

      keyboard.keyboardWillHide?.();
      expect(twoRows()).toBe(true);
      nextFrame();
      expect(twoRows()).toBe(false);
    });

    it('grows in the next frame when the keyboard is already open', () => {
      jest.spyOn(Keyboard, 'isVisible').mockReturnValue(true);
      setUp();
      fireEvent(input(), 'focus');
      expect(twoRows()).toBe(false);
      nextFrame();
      expect(twoRows()).toBe(true);
    });

    it('stays on one line when the text loses its focus before the keyboard starts', () => {
      setUp();
      fireEvent(input(), 'focus');
      fireEvent(input(), 'blur');
      nextFrame();

      keyboard.keyboardWillShow?.();
      nextFrame();
      expect(twoRows()).toBe(false);
    });

    it('grows and collapses at once on Android', () => {
      jest.replaceProperty(Platform, 'OS', 'android');
      setUp();
      fireEvent(input(), 'focus');
      expect(twoRows()).toBe(true);

      fireEvent(input(), 'blur');
      expect(twoRows()).toBe(false);
    });
  });
});

describe('SuggestionCardDeck', () => {
  const starters = [
    {
      description: 'Two days of things to see',
      prompt: 'Plan a weekend in Lisbon for me',
      title: 'Plan a weekend in Lisbon',
    },
    'Cook',
    'Remind me',
  ];
  const deck = (props: SuggestionCardDeckProps, factory = {}) => (
    <GestureHandlerRootView>
      <ComponentFactoryProvider componentFactory={factory}>
        <SuggestionCardDeck {...props} />
      </ComponentFactoryProvider>
    </GestureHandlerRootView>
  );
  const buttons = () => screen.queryAllByRole('button');
  const openStack = () => {
    layOutSuggestions();
    fireEvent.press(screen.getByRole('button'));
    layOutSuggestions();
  };

  // Defect: the stack asked its front card on a tap, another card's prompt handed over, the
  // starters staying over the conversation once there are none, or not coming back after.
  it('opens the stack into the list, closes it on a pick, and stacks the starters again once they were away', async () => {
    const tapped: string[] = [];
    const props = {
      onSuggestionTap: (prompt: string) => tapped.push(prompt),
      suggestions: starters,
    };
    const { rerender } = render(deck(props));
    expect(buttons()).toHaveLength(1);
    expect(
      screen.getByRole('button', { name: /^Plan a weekend in Lisbon/ }),
    ).toBeTruthy();
    expect(screen.queryByText('Cook')).toBeNull();

    openStack();
    expect(tapped).toEqual([]);
    expect(buttons()).toHaveLength(3);

    fireEvent.press(screen.getByRole('button', { name: /^Cook/ }));
    await waitFor(() => expect(tapped).toEqual(['Cook']));
    expect(buttons()).toHaveLength(1);
    expect(screen.queryByText('Cook')).toBeNull();

    rerender(deck({ ...props, suggestions: [] }));
    expect(buttons()).toHaveLength(0);
    rerender(deck(props));
    expect(buttons()).toHaveLength(1);
    expect(tapped).toEqual(['Cook']);
  });

  // Defect: a card's button doing something else than its card, or a card without one showing it.
  it('picks a card from its button as from the card', async () => {
    const tapped: string[] = [];
    render(
      deck({
        onSuggestionTap: (prompt) => tapped.push(prompt),
        suggestions: [
          {
            actionTitle: 'Check my calendar',
            id: 'calendar',
            prompt: "What's on my calendar today?",
            title: 'My calendar',
          },
          'Cook',
        ],
      }),
    );
    openStack();
    expect(screen.queryAllByTestId(/^ai-suggestion-action-/)).toHaveLength(1);

    fireEvent.press(screen.getByTestId('ai-suggestion-action-calendar'));
    await waitFor(() =>
      expect(tapped).toEqual(["What's on my calendar today?"]),
    );
    expect(buttons()).toHaveLength(1);
  });

  // Defect: what the person wrote while the picked starter faded out replaced by its prompt, or no
  // starter to pick after that.
  it('keeps what is written as a picked starter fades out, and offers the starters again after', async () => {
    const composer = new MessageComposerState();
    const Starters = () => (
      <SuggestionCardDeck {...useStarters(composer, ['Cook'])} />
    );
    render(
      <GestureHandlerRootView>
        <Starters />
      </GestureHandlerRootView>,
    );
    fireEvent.press(screen.getByRole('button', { name: 'Cook' }));
    act(() => composer.setText('W'));
    await act(() => jest.advanceTimersByTimeAsync(400));
    expect(composer.getSnapshot().text).toBe('W');

    act(() => composer.setText(''));
    fireEvent.press(screen.getByRole('button', { name: 'Cook' }));
    await waitFor(() => expect(composer.getSnapshot().text).toBe('Cook'));
  });

  // Defect: the stack only opening on a tap, a short swipe leaving the cards halfway, or no way back
  // from the list.
  it('opens the list with a swipe up and closes it with a pull down, unless it is short', async () => {
    render(deck({ onSuggestionTap: () => {}, suggestions: starters }));
    layOutSuggestions();
    const swipe = (id: string, translationY: number) =>
      act(async () => {
        const { handlers } = getByGestureTestId(id) as unknown as {
          handlers: Record<
            'onBegin' | 'onFinalize' | 'onStart' | 'onUpdate',
            (event: object, success?: boolean) => void
          >;
        };
        handlers.onBegin({ absoluteY: 0 });
        handlers.onStart({ translationY: 0 });
        handlers.onUpdate({ absoluteY: translationY, translationY });
        handlers.onFinalize({ translationY, velocityY: 0 }, true);
      });

    await swipe('ai-suggestions-open', -10);
    expect(buttons()).toHaveLength(1);
    await swipe('ai-suggestions-open', -60);
    await waitFor(() => {
      layOutSuggestions();
      expect(buttons()).toHaveLength(3);
    });

    await swipe('ai-suggestions-close', 10);
    expect(buttons()).toHaveLength(3);
    await swipe('ai-suggestions-close', 80);
    await waitFor(() => expect(buttons()).toHaveLength(1));
  });

  // Defect: a swipe next to the stack doing nothing, a tap there leaving the keyboard up, or a lone
  // starter, which has no list to open, taking the touches around it.
  it('takes a swipe up around the stack too, unless there is only one starter', () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss');
    const { rerender } = render(
      deck({ onSuggestionTap: () => {}, suggestions: starters }),
    );
    const stack = () => screen.getByTestId('ai-suggestions');
    expect(stack().props.hitSlop).toBeGreaterThan(1000);
    expect(getByGestureTestId('ai-suggestions-open').config.hitSlop).toBe(
      stack().props.hitSlop,
    );
    fireEvent(stack(), 'responderRelease');
    expect(dismiss).toHaveBeenCalledTimes(1);

    rerender(deck({ onSuggestionTap: () => {}, suggestions: [starters[0]!] }));
    expect(stack().props.hitSlop).toBeUndefined();
  });

  // Defect: a lone starter opening a list of one, or the prompt lost for the title.
  it('picks a lone starter from the stack, and shows nothing without any', async () => {
    const tapped: string[] = [];
    const onSuggestionTap = (prompt: string) => tapped.push(prompt);
    const { unmount } = render(
      deck({ onSuggestionTap, suggestions: [starters[0]!] }),
    );
    fireEvent.press(screen.getByRole('button'));
    await waitFor(() =>
      expect(tapped).toEqual(['Plan a weekend in Lisbon for me']),
    );
    unmount();

    render(deck({ onSuggestionTap, suggestions: [] }));
    expect(screen.queryByTestId('ai-suggestions')).toBeNull();
  });

  // Defect: a card's inside remounting as the card moves between the stack and the list, or not
  // hearing where the card is.
  it('keeps the inside of each card mounted from the stack to the list and back, and hands it where the card is', async () => {
    const mounts: string[] = [];
    const progress: Record<string, SharedValue<number>> = {};
    const Inside = ({ card }: SuggestionContentProps) => {
      const state = useSuggestionCard();
      progress[card.title] = state.progress;
      useEffect(() => {
        mounts.push(card.title);
      }, [card.title]);
      return <Text testID={`inside ${card.title}`}>{card.title}</Text>;
    };
    const view = (suggestions: SuggestionCardDeckProps['suggestions']) =>
      deck(
        { onSuggestionTap: () => {}, suggestions },
        { SuggestionContent: Inside },
      );
    const { rerender } = render(view(starters));
    openStack();
    await waitFor(() => expect(progress['Remind me']?.value).toBe(1), {
      timeout: 3000,
    });

    rerender(view([]));
    await waitFor(() => expect(progress['Remind me']?.value).toBe(0), {
      timeout: 3000,
    });
    rerender(view(starters));
    expect(mounts.sort()).toEqual([
      'Cook',
      'Plan a weekend in Lisbon',
      'Remind me',
    ]);
  });
});

describe('useStarters', () => {
  // Defect: starters left over the greeting once one filled the composer, or gone for good.
  it('offers the starters only while the composer is empty', () => {
    const composer = new MessageComposerState();
    const suggestions = ['Cook'];
    const { result } = renderHook(() => useStarters(composer, suggestions));
    const offered = () => result.current.suggestions.length > 0;
    expect(offered()).toBe(true);

    act(() => composer.setText('Where'));
    expect(offered()).toBe(false);
    act(() => composer.setText(''));
    expect(offered()).toBe(true);

    let photo = '';
    act(() => {
      photo = composer.addAttachments([{ uri: 'file://photo.jpg' }])[0]!.id;
    });
    expect(offered()).toBe(false);
    act(() => composer.removeAttachment(photo));
    expect(offered()).toBe(true);
  });
});
