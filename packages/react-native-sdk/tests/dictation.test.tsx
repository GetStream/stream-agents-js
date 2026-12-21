import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react-native';
import { AgentSessionState } from '@stream-io/stream-agents/chat';
import { DeviceEventEmitter } from 'react-native';

import { MessageComposer } from '../src/composer/MessageComposer';
import { MessageComposerState } from '../src/composer/MessageComposerState';
import { dictationStore, dictationStoreApi } from '../src/dictation/store';
import { useDictation } from '../src/dictation/useDictation';
import { useDictationAudioLevel } from '../src/dictation/useDictationAudioLevel';
import { isDictationAvailable, nativeDictation } from '../src/native/dictation';
import { setVoiceLive } from '../src/internal/voiceActivity';
import type { DictationStartOptions } from '../src/native-specs/NativeStreamAgentsDictation';

const emit = (event: 'State' | 'Result' | 'Error' | 'Level', payload: object) =>
  DeviceEventEmitter.emit(`StreamAgentsDictationOn${event}`, payload);

type Recognizer = {
  /** The words the person says, in each language they could be listened for. */
  words?: Record<string, string[]>;
  /** Whether the recognizer sends what it heard so far while it listens, as most do. */
  interim?: boolean;
  /** The error the recognizer fails with once it listens. */
  fails?: { code: string; message: string };
};

// The platform's speech recognizer, as far as the native module tells JS about it: what it hears,
// in the language it was started with, and when it starts, stops and fails.
const recognizer = ({
  fails,
  interim = true,
  words = { default: ['hello', 'there', 'world'] },
}: Recognizer = {}) => {
  let recording = false;
  let heard: string[] = [];
  return {
    addListener: () => undefined,
    removeListeners: () => undefined,
    isRecording: () => recording,
    start: (options?: DictationStartOptions) => {
      recording = true;
      heard = words[options?.language ?? 'default'] ?? words.default ?? [];
      emit('State', { state: 'starting' });
      emit('State', { state: 'listening' });
      if (fails) {
        recording = false;
        emit('Error', fails);
        return;
      }
      if (interim && options?.interimResults) {
        for (let count = 1; count < heard.length; count++) {
          emit('Result', {
            isFinal: false,
            text: heard.slice(0, count).join(' '),
          });
        }
      }
    },
    stop: () => {
      emit('State', { state: 'stopping' });
      recording = false;
      emit('Result', { isFinal: true, text: heard.join(' ') });
      emit('State', { state: 'idle' });
    },
    cancel: () => {
      recording = false;
      emit('State', { state: 'idle' });
    },
  };
};

// The package reads the native module through this getter, so each test decides whether the module
// is compiled in.
let mockNativeModule: ReturnType<typeof recognizer> | null = null;
jest.mock('../src/native-specs/NativeStreamAgentsDictation', () => ({
  __esModule: true,
  get default() {
    return mockNativeModule;
  },
}));

/** A composer that can dictate, in a conversation that writes down what it is asked. */
const renderComposer = (
  props: { dictationLanguage?: string; disabled?: boolean } = {},
) => {
  const state = AgentSessionState.preview({ messages: [], reply: null });
  const composer = new MessageComposerState();
  const view = render(
    <MessageComposer {...props} composerState={composer} state={state} />,
  );
  const asked = () =>
    state.state
      .getLatestValue()
      .messages.filter(({ role }) => role === 'user')
      .map(({ text }) => text);
  const text = () => composer.getSnapshot().text;
  return { asked, composer, text, view };
};

const dictating = () =>
  waitFor(() =>
    expect(screen.getByTestId('ai-composer-dictation')).toBeTruthy(),
  );

const press = (label: string) =>
  act(async () => {
    fireEvent.press(screen.getByLabelText(label));
  });

afterEach(() => {
  mockNativeModule = null;
  act(() => {
    setVoiceLive(false);
    dictationStoreApi.reset();
  });
});

describe('without the native dictation module', () => {
  it('shows no dictation button, and starting dictation elsewhere leaves it idle', async () => {
    // Without the module, an event emitter can't be made on iOS: a hook that made one would throw.
    expect(isDictationAvailable()).toBe(false);
    const warn = console.warn;
    console.warn = () => undefined; // The development warning that dictation is hidden.
    try {
      renderComposer();
    } finally {
      console.warn = warn;
    }
    expect(screen.queryByLabelText('Start dictation')).toBeNull();

    const { result } = renderHook(() =>
      useDictation(undefined, { source: 'voice-mode' }),
    );
    await act(() => result.current.start());
    expect(nativeDictation.isRecording()).toBe(false);
    expect(dictationStore.getLatestValue()).toMatchObject({
      isRecording: false,
      state: 'idle',
    });
  });
});

describe("the composer's dictation", () => {
  // Defect: words shown in the text while the person still speaks, or lost once they stop.
  it('shows the level while the person speaks, and puts what they said after the draft once they stop', async () => {
    mockNativeModule = recognizer();
    const { text } = renderComposer();
    fireEvent.changeText(screen.getByLabelText('Message'), 'Note:');

    await press('Start dictation');
    await dictating();
    expect(text()).toBe('Note:');
    expect(screen.queryByLabelText('Message')).toBeNull();

    await press('Stop dictation');

    expect(text()).toBe('Note: hello there world');
    expect(screen.getByLabelText('Message')).toBeTruthy();
    expect(dictationStore.getLatestValue()).toMatchObject({
      isRecording: false,
      state: 'idle',
    });
  });

  // Defect: the last words dropped where the recognizer sends them only after it stopped.
  it('keeps a final result that comes only after the recognizer stopped listening', async () => {
    // Some recognizers, such as the Android emulator's, send no interim results.
    mockNativeModule = recognizer({
      interim: false,
      words: { default: ['test', 'test'] },
    });
    const { text } = renderComposer();

    await press('Start dictation');
    await dictating();
    await press('Stop dictation');

    expect(text()).toBe('test test');
  });

  // Defect: dictation sent before its last words, or not sent at all.
  it('sends what was said once it is text, and keeps the draft empty after', async () => {
    mockNativeModule = recognizer();
    const { asked, text } = renderComposer();

    await press('Start dictation');
    await dictating();
    await press('Send');

    await waitFor(() => expect(asked()).toEqual(['hello there world']));
    expect(text()).toBe('');
  });

  it('keeps dictated words and a loading photo together in the draft', async () => {
    mockNativeModule = recognizer();
    const { composer, asked, text } = renderComposer();
    act(() =>
      composer.addAttachments([{ uri: 'file:///one.jpg', status: 'loading' }]),
    );
    await press('Start dictation');
    await dictating();
    await press('Send');
    expect(asked()).toEqual([]);
    expect(text()).toBe('hello there world');
    expect(composer.getSnapshot().attachments).toHaveLength(1);
  });

  // Defect: cancelling keeps what was said, or loses what was typed.
  it('drops what was said on cancel, and keeps what was typed', async () => {
    mockNativeModule = recognizer();
    const { asked, text } = renderComposer();
    fireEvent.changeText(screen.getByLabelText('Message'), 'Typed');

    await press('Start dictation');
    await dictating();
    await press('Cancel dictation');

    expect(text()).toBe('Typed');
    expect(asked()).toEqual([]);
    expect(screen.getByLabelText('Message')).toBeTruthy();
    expect(dictationStore.getLatestValue().isRecording).toBe(false);
  });

  it('listens in the language it is given', async () => {
    mockNativeModule = recognizer({
      words: { default: ['hello', 'world'], 'es-ES': ['hola', 'mundo'] },
    });
    const { text } = renderComposer({ dictationLanguage: 'es-ES' });

    await press('Start dictation');
    await dictating();
    await press('Stop dictation');

    expect(text()).toBe('hola mundo');
  });

  // Defect: a denied microphone that fails silently, or a notice that can't be dismissed.
  it("says dictation isn't allowed when it is denied, until dismissed", async () => {
    mockNativeModule = recognizer({
      fails: { code: 'NO_PERMISSION', message: 'Speech recognition denied' },
    });
    renderComposer();

    await press('Start dictation');

    await waitFor(() =>
      expect(screen.getByTestId('ai-composer-dictation-denied')).toBeTruthy(),
    );
    expect(screen.getByLabelText('Message')).toBeTruthy();
    expect(dictationStore.getLatestValue()).toMatchObject({
      isRecording: false,
      state: 'idle',
    });

    await press('Dismiss');
    await waitFor(() =>
      expect(screen.queryByTestId('ai-composer-dictation-denied')).toBeNull(),
    );
  });

  it('does nothing while disabled', async () => {
    mockNativeModule = recognizer();
    renderComposer({ disabled: true });

    await press('Start dictation');

    expect(dictationStore.getLatestValue().isRecording).toBe(false);
    expect(screen.queryByTestId('ai-composer-dictation')).toBeNull();
  });

  it("leaves out dictation started elsewhere, such as a voice mode's", async () => {
    mockNativeModule = recognizer({
      words: { default: ['spoken', 'question'] },
    });
    const { text } = renderComposer();
    const { result } = renderHook(() =>
      useDictation(undefined, { source: 'voice-mode' }),
    );

    await act(() => result.current.start());
    expect(screen.queryByTestId('ai-composer-dictation')).toBeNull();
    act(() => result.current.stop());

    expect(dictationStore.getLatestValue()).toMatchObject({
      source: 'voice-mode',
      transcript: 'spoken question',
    });
    expect(text()).toBe('');
  });

  it('does not take what an earlier dictation heard when it mounts', () => {
    mockNativeModule = recognizer();
    act(() =>
      dictationStore.partialNext({
        source: 'composer-earlier',
        transcript: 'an earlier dictation',
      }),
    );

    const { text } = renderComposer();

    expect(text()).toBe('');
  });

  it("stops its own dictation when it unmounts, and leaves another's running", async () => {
    mockNativeModule = recognizer();
    const own = renderComposer();
    await press('Start dictation');
    await dictating();
    own.view.unmount();
    expect(dictationStore.getLatestValue()).toMatchObject({
      isRecording: false,
      state: 'idle',
    });

    const { result } = renderHook(() =>
      useDictation(undefined, { source: 'voice-mode' }),
    );
    await act(() => result.current.start());
    const other = renderComposer();
    other.view.unmount();
    expect(dictationStore.getLatestValue()).toMatchObject({
      isRecording: true,
      source: 'voice-mode',
    });
  });
});

it('ignores queued native events after replacing a recording before its first event', async () => {
  const attempts: string[] = [];
  const cancel = jest.fn();
  mockNativeModule = {
    ...recognizer(),
    start: (options?: DictationStartOptions & { attemptId?: string }) => {
      attempts.push(options?.attemptId ?? '');
    },
    cancel,
  };
  const level = renderHook(() => useDictationAudioLevel());
  const { result, rerender, unmount } = renderHook(
    (source: string) => useDictation(undefined, { source }),
    { initialProps: 'first' },
  );
  await act(() => result.current.start());
  rerender('second');
  await act(() => result.current.start());
  expect(cancel).toHaveBeenCalledTimes(1);
  const [first, second] = attempts;
  act(() => {
    for (const state of ['starting', 'listening', 'idle']) {
      emit('State', { attemptId: first, state });
    }
    emit('State', { attemptId: second, state: 'starting' });
    emit('State', { attemptId: second, state: 'listening' });
    emit('Level', { attemptId: second, level: 0.4 });
    emit('Level', { attemptId: first, level: 0.9 });
    emit('Result', { attemptId: second, text: 'new', isFinal: false });
    emit('Result', { attemptId: first, text: 'old', isFinal: true });
    emit('Error', { attemptId: first, code: 'STALE', message: 'old error' });
  });
  expect(dictationStore.getLatestValue()).toMatchObject({
    state: 'listening',
    isRecording: true,
    source: 'second',
    transcript: 'new',
    error: null,
  });
  expect(level.result.current.value).toBe(0.4);
  unmount();
  expect(cancel).toHaveBeenCalledTimes(2);
});

describe('useDictationAudioLevel', () => {
  it("is the microphone's level while dictation listens, and nothing once it stops or fails", () => {
    mockNativeModule = recognizer();
    const { result, unmount } = renderHook(() => useDictationAudioLevel());
    expect(result.current.value).toBeNull();

    act(() => {
      emit('State', { state: 'listening' });
      emit('Level', { level: 0.4 });
    });
    expect(result.current.value).toBe(0.4);

    act(() => emit('State', { state: 'idle' }));
    expect(result.current.value).toBeNull();

    act(() => {
      emit('State', { state: 'listening' });
      emit('Level', { level: 0.7 });
      emit('Error', { code: 'X', message: 'boom' });
    });
    expect(result.current.value).toBeNull();

    const level = result.current;
    unmount();
    act(() => emit('Level', { level: 0.9 }));
    expect(level.value).toBeNull();
  });
});

describe('during a voice call', () => {
  // Defect: dictation taking the audio session from the call, which cuts its microphone off.
  it('disables the microphone while the call holds the audio session, and enables it after', async () => {
    mockNativeModule = recognizer();
    const start = jest.spyOn(mockNativeModule, 'start');
    renderComposer();

    act(() => setVoiceLive(true));
    expect(screen.getByLabelText('Start dictation')).toBeDisabled();
    await press('Start dictation');
    expect(start).not.toHaveBeenCalled();
    expect(screen.queryByTestId('ai-composer-dictation')).toBeNull();

    act(() => setVoiceLive(false));
    expect(screen.getByLabelText('Start dictation')).toBeEnabled();
    await press('Start dictation');
    await dictating();
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('refuses dictation started elsewhere with voice-active, without the native module', async () => {
    mockNativeModule = recognizer();
    const start = jest.spyOn(mockNativeModule, 'start');
    const { result } = renderHook(() =>
      useDictation(undefined, { source: 'voice-mode' }),
    );
    act(() => setVoiceLive(true));

    await act(() => result.current.start());

    expect(start).not.toHaveBeenCalled();
    expect(dictationStore.getLatestValue()).toMatchObject({
      error: { code: 'voice-active' },
      isRecording: false,
      source: 'voice-mode',
      state: 'idle',
    });
  });

  // Defect: a dictation the native module refused, or cut short, as a call started left as an
  // error to dismiss, or its words lost.
  it('keeps what was heard when the native module cuts dictation short, and says nothing', async () => {
    mockNativeModule = recognizer();
    const { text } = renderComposer();

    await press('Start dictation');
    await dictating();
    act(() => {
      emit('Error', { code: 'voice-active', message: 'A voice call is live' });
    });

    await waitFor(() => expect(screen.getByLabelText('Message')).toBeTruthy());
    expect(text()).toBe('hello there');
    expect(screen.queryByTestId('ai-composer-dictation-denied')).toBeNull();
  });
});
