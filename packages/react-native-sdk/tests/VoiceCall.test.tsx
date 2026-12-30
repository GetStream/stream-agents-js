/**
 * @jest-environment ./tests/skiaEnvironment.js
 */
import {
  VoiceState,
  type VoiceStatePreviewOptions,
} from '@stream-io/stream-agents/voice';
import { Modal, PermissionsAndroid, Platform } from 'react-native';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';

import {
  useVoicePermission,
  VoiceCallBar,
  VoiceTopBar,
  VoiceView,
} from '../src/voice';

const mockPermissions = { query: jest.fn(), request: jest.fn() };
jest.mock('../src/voice/webrtc', () => ({
  resolveWebRTC: () => ({ module: { permissions: mockPermissions } }),
}));

jest.mock('@shopify/react-native-skia', () =>
  require('@shopify/react-native-skia/lib/module/mock').Mock(
    (globalThis as { CanvasKit?: unknown }).CanvasKit,
  ),
);

afterEach(() => {
  jest.useRealTimers();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

const onCall = (options: VoiceStatePreviewOptions = {}) =>
  VoiceState.preview({
    isCallJoined: true,
    phase: { kind: 'listening' },
    ...options,
  });

const ASKS = {
  request: {
    approval: { title: 'Send the email?' },
    id: 'call_1',
    reason: '',
  },
  failed: false,
  isSending: false,
} as never;

describe('how long a call lasts', () => {
  it('counts each second from when the call was joined', () => {
    jest.useFakeTimers();
    render(
      <VoiceTopBar
        isConnecting={false}
        joinedAt={Date.now() - 41_500}
        title="Assistant"
      />,
    );
    expect(screen.getByText('Voice chat · 00:41')).toBeTruthy();
    act(() => jest.advanceTimersByTime(500));
    expect(screen.getByText('Voice chat · 00:42')).toBeTruthy();
    act(() => jest.advanceTimersByTime(3_000));
    expect(screen.getByText('Voice chat · 00:45')).toBeTruthy();
  });
});

describe("the call's screen", () => {
  it('says what the call is doing while nothing is said', () => {
    const voice = onCall({
      isCallJoined: false,
      phase: { kind: 'connecting' },
    });
    render(<VoiceView onOpenChat={jest.fn()} voice={voice} />);
    expect(screen.getAllByText('Connecting...')).toHaveLength(2);
    expect(
      screen.getByLabelText('Open chat').props.accessibilityState,
    ).toMatchObject({ disabled: true });
    expect(
      screen.getByLabelText('Mute microphone').props.accessibilityState,
    ).toMatchObject({ disabled: false });

    act(() =>
      voice.state.partialNext({
        isCallJoined: true,
        phase: { kind: 'thinking' },
      }),
    );
    expect(screen.getByText('Thinking...')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Mute microphone'));
    expect(screen.getByText("You're muted")).toBeTruthy();
    // An answer that already started keeps playing, with its captions.
    act(() =>
      voice.state.partialNext({
        caption: { isPerson: false, isVisible: true, text: 'It is sunny.' },
      }),
    );
    expect(screen.getByText('It is sunny.')).toBeTruthy();
    expect(screen.queryByText("You're muted")).toBeNull();
  });

  it('says that it is listening only while the person talks, with their words, and then that it is thinking', () => {
    const voice = onCall({ phase: { kind: 'ready' } });
    render(<VoiceView voice={voice} />);
    expect(screen.queryByText('Listening')).toBeNull();

    act(() =>
      voice.state.partialNext({
        caption: { isPerson: true, isVisible: true, text: 'Is it sunny?' },
        phase: { kind: 'listening' },
      }),
    );
    expect(screen.getByText('Listening')).toBeTruthy();
    expect(screen.getByText('Is it sunny?')).toBeTruthy();

    // Their words are still the caption here, and until the agent's first word is said.
    for (const kind of ['thinking', 'speaking'] as const) {
      act(() => voice.state.partialNext({ phase: { kind } }));
      expect(screen.queryByText('Listening')).toBeNull();
      expect(screen.queryByText('Is it sunny?')).toBeNull();
      expect(screen.getByText('Thinking...')).toBeTruthy();
    }
    act(() =>
      voice.state.partialNext({
        caption: { isPerson: false, isVisible: true, text: 'It is.' },
      }),
    );
    expect(screen.getByText('It is.')).toBeTruthy();
    expect(screen.queryByText('Thinking...')).toBeNull();
  });

  it('opens the chat from its button and from what waits there, and the call goes on', () => {
    const onOpenChat = jest.fn();
    const onClose = jest.fn();
    const voice = onCall();
    render(
      <VoiceView onClose={onClose} onOpenChat={onOpenChat} voice={voice} />,
    );
    expect(screen.queryByTestId('ai-voice-chat-prompt')).toBeNull();
    act(() =>
      voice.state.partialNext({
        waitingInChat: { count: 1, options: 3, turnId: 'turn_1' },
      }),
    );
    expect(screen.getByLabelText('Open chat').props.accessibilityValue).toEqual(
      { text: '1' },
    );
    fireEvent.press(screen.getByText("I've put 3 options in the chat"));
    expect(onOpenChat).toHaveBeenCalledTimes(1);
    expect(voice.state.getLatestValue().waitingInChat).toBeUndefined();
    expect(voice.state.getLatestValue().isActive).toBe(true);

    fireEvent.press(screen.getByLabelText('Open chat'));
    expect(onOpenChat).toHaveBeenCalledTimes(2);
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each([
    [1, "I've put 1 option in the chat"],
    [undefined, "I've put something in the chat"],
  ])('words a prompt with %s options', (options, text) => {
    const voice = onCall();
    render(<VoiceView onOpenChat={jest.fn()} voice={voice} />);
    act(() =>
      voice.state.partialNext({
        waitingInChat: { count: 1, options, turnId: 'turn_1' },
      }),
    );
    expect(screen.getByText(text)).toBeTruthy();
  });

  it('has no chat button without a chat to open', () => {
    render(<VoiceView voice={onCall()} />);
    expect(screen.queryByLabelText('Open chat')).toBeNull();
  });

  it('stays with the reason when the call could not be joined, and leads back to the chat', () => {
    const onClose = jest.fn();
    const onOpenChat = jest.fn();
    const voice = onCall({
      isCallJoined: false,
      phase: { kind: 'connecting' },
    });
    const { rerender } = render(<VoiceView onClose={onClose} voice={voice} />);
    act(() =>
      voice.state.partialNext({
        error: {
          failure: { at: 0, code: '', context: 'stt', message: '' },
          kind: 'agent',
        },
        isActive: false,
        phase: { kind: 'failed' },
      }),
    );
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByLabelText('Retry voice call')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    // With no chat button of its own, there would be no way out.
    fireEvent.press(screen.getByLabelText('Open chat'));
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <VoiceView onClose={onClose} onOpenChat={onOpenChat} voice={voice} />,
    );
    fireEvent.press(screen.getByLabelText('Open chat'));
    expect(onOpenChat).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes once a call that was joined is over, however it ended', () => {
    const onClose = jest.fn();
    const voice = onCall();
    render(<VoiceView onClose={onClose} voice={voice} />);
    act(() =>
      voice.state.partialNext({ isActive: false, phase: { kind: 'failed' } }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('declines what a tool asks as the person hangs up', () => {
    const onDecideTool = jest.fn();
    const voice = onCall({ onDecideTool, pendingApproval: ASKS });
    render(<VoiceView voice={voice} />);
    fireEvent.press(screen.getByLabelText('Hang up'));
    expect(onDecideTool).toHaveBeenCalledWith('call_1', false);
    expect(voice.state.getLatestValue().isActive).toBe(false);
  });
});

describe('VoiceCallBar', () => {
  it('shares the call: its time, mute and hang-up, and goes back to its screen', async () => {
    const onOpenCall = jest.fn();
    const voice = onCall({ joinedAt: Date.now() - 42_100 });
    render(<VoiceCallBar onOpenCall={onOpenCall} voice={voice} />);
    expect(screen.getByText('00:42')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Mute microphone'));
    expect(screen.getByText('Muted · 00:42')).toBeTruthy();
    fireEvent.press(screen.getByText('In voice call'));
    expect(onOpenCall).toHaveBeenCalledTimes(1);
    await act(async () => fireEvent.press(screen.getByLabelText('Hang up')));
    expect(screen.queryByTestId('ai-voice-call-bar')).toBeNull();
  });

  it("closes while the call's screen is open, and opens again after", async () => {
    const voice = onCall();
    const bar = (isVisible: boolean) => (
      <VoiceCallBar
        isVisible={isVisible}
        onOpenCall={jest.fn()}
        voice={voice}
      />
    );
    render(bar(false));
    expect(screen.toJSON()).toBeNull();
    await act(async () => screen.rerender(bar(true)));
    expect(screen.getByText('In voice call')).toBeTruthy();
    await act(async () => screen.rerender(bar(false)));
    await waitFor(() => expect(screen.toJSON()).toBeNull());
  });

  it('closes step by step on a phone too busy to draw every frame', async () => {
    const callbacks: ((time: number) => void)[] = [];
    const raf = jest
      .spyOn(globalThis, 'requestAnimationFrame')
      .mockImplementation((callback) => callbacks.push(callback));
    let time = 1000;
    const frame = (ms: number) =>
      act(async () => {
        time += ms;
        callbacks.splice(0).forEach((callback) => callback(time));
      });
    const bar = () =>
      screen.queryByTestId('ai-voice-call-bar', {
        includeHiddenElements: true,
      });
    render(<VoiceCallBar onOpenCall={jest.fn()} voice={onCall()} />);
    await act(async () =>
      fireEvent(bar()!, 'layout', { nativeEvent: { layout: { height: 56 } } }),
    );
    for (let count = 0; count < 30; count += 1) await frame(16);
    await act(async () => fireEvent.press(screen.getByLabelText('Hang up')));
    let frames = 0;
    for (; frames < 40 && bar(); frames += 1) await frame(200);
    expect(frames).toBeGreaterThan(10);
    expect(frames).toBeLessThan(20);
    screen.unmount();
    await frame(16);
    raf.mockRestore();
  });

  it('shows nothing without a call', () => {
    render(
      <VoiceCallBar
        onOpenCall={jest.fn()}
        voice={VoiceState.preview({ phase: { kind: 'idle' } })}
      />,
    );
    expect(screen.toJSON()).toBeNull();
  });
});

describe('asking for the microphone', () => {
  let ensure: () => Promise<boolean>;
  const Chat = () => {
    const permission = useVoicePermission();
    ensure = permission.ensure;
    return permission.dialog;
  };
  /** Asks, and says what came of it. */
  const asked = async () => {
    const answered = jest.fn();
    render(<Chat />);
    await act(async () => {
      void ensure().then(answered);
    });
    return answered;
  };
  /** iOS says once the dialog is gone. */
  const gone = () =>
    act(async () => {
      screen.UNSAFE_getByType(Modal).props.onDismiss();
    });

  it('goes straight on once it is allowed, or was refused before', async () => {
    for (const state of ['granted', 'denied']) {
      mockPermissions.query.mockResolvedValue(state);
      const answered = await asked();
      expect(answered).toHaveBeenCalledWith(true);
      expect(screen.queryByText('Talk to Assistant')).toBeNull();
    }
  });

  it("shows the system's question on Continue, and goes on once iOS closed the dialog", async () => {
    mockPermissions.query.mockResolvedValue('prompt');
    mockPermissions.request.mockResolvedValue(true);
    const answered = await asked();
    expect(screen.getByText('Talk to Assistant')).toBeTruthy();
    expect(mockPermissions.request).not.toHaveBeenCalled();
    await act(async () => fireEvent.press(screen.getByText('Continue')));
    expect(mockPermissions.request).toHaveBeenCalledTimes(1);
    expect(answered).not.toHaveBeenCalled();
    await gone();
    expect(answered).toHaveBeenCalledWith(true);
  });

  it('stays in the chat on Not now', async () => {
    mockPermissions.query.mockResolvedValue('prompt');
    const answered = await asked();
    fireEvent.press(screen.getByText('Not now'));
    await gone();
    expect(answered).toHaveBeenCalledWith(false);
    expect(mockPermissions.request).not.toHaveBeenCalled();
  });

  it('stays in the chat when Android is told no, and goes on once it no longer asks', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
    const request = jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);
    const refuse = async () => {
      const answered = await asked();
      await act(async () => fireEvent.press(screen.getByText('Continue')));
      expect(answered).toHaveBeenCalledWith(false);
    };
    await refuse();
    request.mockResolvedValue(PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN);
    await refuse();
    const answered = await asked();
    expect(answered).toHaveBeenCalledWith(true);
    expect(screen.queryByText('Talk to Assistant')).toBeNull();
  });
});
