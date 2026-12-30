/**
 * @jest-environment ./tests/skiaEnvironment.js
 */
import { VoiceState } from '@stream-io/stream-agents/voice';
import { PermissionsAndroid, Platform, StyleSheet, Text } from 'react-native';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';

import { VoiceCameraPreview, VoiceView } from '../src/voice';

jest.mock('@shopify/react-native-skia', () =>
  require('@shopify/react-native-skia/lib/module/mock').Mock(
    (globalThis as { CanvasKit?: unknown }).CanvasKit,
  ),
);

jest.mock('../src/native-specs/NativeStreamAgentsAudio', () => ({
  __esModule: true,
  default: { start: jest.fn(), stop: jest.fn() },
}));

// The call client, not the view, holds the audio session: the view only asks for the microphone.
const mockAudio = (
  jest.requireMock('../src/native-specs/NativeStreamAgentsAudio') as {
    default: { start: jest.Mock; stop: jest.Mock };
  }
).default;

afterEach(() => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('VoiceView', () => {
  it('starts the call, mutes it and hangs up, leaving the audio session to the call', async () => {
    const onHangUp = jest.fn();
    const onStart = jest.fn();
    const voice = VoiceState.preview({ phase: { kind: 'idle' }, onStart });
    render(<VoiceView onHangUp={onHangUp} voice={voice} />);

    fireEvent.press(screen.getByLabelText('Start voice call'));
    await waitFor(() => expect(onStart).toHaveBeenCalledTimes(1));
    expect(screen.getByText('Voice chat · 00:00')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Mute microphone'));
    expect(voice.state.getLatestValue().isMuted).toBe(true);
    expect(screen.getByLabelText('Unmute microphone')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Hang up'));
    expect(onHangUp).toHaveBeenCalled();
    expect(screen.getByLabelText('Start voice call')).toBeTruthy();
    expect(mockAudio.start).not.toHaveBeenCalled();
    expect(mockAudio.stop).not.toHaveBeenCalled();
  });

  it('starts by itself with autoStart', async () => {
    const onStart = jest.fn();
    render(
      <VoiceView
        autoStart
        voice={VoiceState.preview({ phase: { kind: 'idle' }, onStart })}
      />,
    );
    await waitFor(() => expect(onStart).toHaveBeenCalledTimes(1));
  });

  it('leads back to the chat with no call to hang up', () => {
    const onOpenChat = jest.fn();
    render(
      <VoiceView
        onOpenChat={onOpenChat}
        voice={VoiceState.preview({ phase: { kind: 'idle' } })}
      />,
    );
    expect(screen.queryByLabelText('Hang up')).toBeNull();
    fireEvent.press(screen.getByLabelText('Open chat'));
    expect(onOpenChat).toHaveBeenCalledTimes(1);
  });

  it('asks for the microphone on Android, and says why it does not start without it', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
    jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);
    const onStart = jest.fn();
    render(
      <VoiceView
        voice={VoiceState.preview({ phase: { kind: 'idle' }, onStart })}
      />,
    );

    fireEvent.press(screen.getByLabelText('Start voice call'));
    expect(
      await screen.findByText(
        'Microphone permission is required to talk to the agent.',
      ),
    ).toBeTruthy();
    expect(PermissionsAndroid.request).toHaveBeenCalledWith(
      PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    );
    expect(onStart).not.toHaveBeenCalled();
  });

  it('does not start the call when it goes while the microphone is being asked for', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
    let answer: (result: string) => void = () => undefined;
    jest.spyOn(PermissionsAndroid, 'request').mockReturnValue(
      new Promise((resolve) => {
        answer = resolve as (result: string) => void;
      }),
    );
    const onStart = jest.fn();
    const voice = VoiceState.preview({ phase: { kind: 'idle' }, onStart });
    const { unmount } = render(<VoiceView autoStart voice={voice} />);
    await waitFor(() => expect(PermissionsAndroid.request).toHaveBeenCalled());

    act(() => unmount());
    await act(async () => answer(PermissionsAndroid.RESULTS.GRANTED));
    expect(onStart).not.toHaveBeenCalled();
    expect(voice.state.getLatestValue().isActive).toBe(false);
  });

  it.each([true, false])(
    'discards a delayed microphone check (%s) after switching calls in the same view',
    async (allowed) => {
      jest.replaceProperty(Platform, 'OS', 'android');
      const ask = jest
        .spyOn(PermissionsAndroid, 'request')
        .mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
      let answer = () => {};
      jest.spyOn(PermissionsAndroid, 'check').mockReturnValue(
        new Promise<boolean>((resolve) => {
          answer = () => resolve(allowed);
        }),
      );
      const onStart = jest.fn();
      const first = VoiceState.preview({ phase: { kind: 'idle' }, onStart });
      const second = VoiceState.preview({ phase: { kind: 'idle' }, onStart });
      const { rerender } = render(<VoiceView autoStart voice={first} />);
      expect(PermissionsAndroid.check).toHaveBeenCalledTimes(1);
      rerender(<VoiceView voice={second} />);
      await act(async () => answer());
      expect(ask).not.toHaveBeenCalled();
      expect(onStart).not.toHaveBeenCalled();
      expect(mockAudio.start).not.toHaveBeenCalled();
    },
  );

  it("shows what the agent is doing, the caption and a tool's question, and answers it", () => {
    const onDecideTool = jest.fn();
    const voice = VoiceState.preview({
      phase: { kind: 'working', skills: ['web_search'] },
      caption: {
        text: 'Let me look that up.',
        isPerson: false,
        isVisible: true,
      },
      pendingApproval: {
        request: {
          id: 'call_1',
          approval: { title: 'Send the email?' },
          reason: 'you asked me to',
        },
        isSending: false,
        failed: false,
      } as never,
      onDecideTool,
    });
    render(<VoiceView voice={voice} />);

    expect(screen.getByText('Let me look that up.')).toBeTruthy();
    expect(screen.queryByText('Working on web search')).toBeNull();
    act(() => voice.state.partialNext({ caption: undefined }));
    expect(screen.getByText('Working on web search')).toBeTruthy();
    expect(screen.getByText('Send the email?')).toBeTruthy();
    fireEvent.press(screen.getByText('Allow'));
    expect(onDecideTool).toHaveBeenCalledWith('call_1', true);
  });

  it('says which part of the agent failed', () => {
    const voice = VoiceState.preview({
      phase: { kind: 'ready' },
      error: { kind: 'agent', failure: { context: 'tts' } } as never,
    });
    render(<VoiceView voice={voice} />);
    expect(
      screen.getByText(
        "The agent can't speak right now: its voice isn't working.",
      ),
    ).toBeTruthy();
  });

  it('shows the slots it is given in place of its own', () => {
    const TopBar = () => <Text>Back to chat</Text>;
    render(
      <VoiceView
        viewFactory={{ TopBar }}
        voice={VoiceState.preview({ phase: { kind: 'ready' } })}
      />,
    );
    expect(screen.getByText('Back to chat')).toBeTruthy();
    expect(screen.getByLabelText('Hang up')).toBeTruthy();
  });
});

describe('the camera on a call', () => {
  /** The native camera previews drawn now. */
  const previews = () =>
    screen.UNSAFE_root.findAll(
      (node) => (node.type as unknown) === 'StreamAgentsCameraPreview',
    );

  it('shows no camera button unless asked to', () => {
    render(<VoiceView voice={VoiceState.preview({ isCallJoined: true })} />);
    expect(screen.queryByLabelText('Turn camera on')).toBeNull();
    expect(previews()).toHaveLength(0);
  });

  it('turns the camera on and off, showing what it shows while on', () => {
    const voice = VoiceState.preview({ isCallJoined: true });
    render(<VoiceView camera voice={voice} />);
    expect(previews()).toHaveLength(0);

    fireEvent.press(screen.getByLabelText('Turn camera on'));
    expect(voice.state.getLatestValue().isCameraEnabled).toBe(true);
    expect(previews()).toHaveLength(1);

    fireEvent.press(screen.getByLabelText('Turn camera off'));
    expect(voice.state.getLatestValue().isCameraEnabled).toBe(false);
    expect(previews()).toHaveLength(0);
  });

  it("draws a tool's question over the camera, so that its buttons can be pressed", () => {
    const voice = VoiceState.preview({
      isCallJoined: true,
      pendingApproval: {
        failed: false,
        isSending: false,
        request: {
          approval: { title: 'Share your location?' },
          arguments: '{}',
          id: 'call_1',
          name: 'share_location',
          reason: '',
        },
      },
    });
    act(() => voice.setCameraEnabled(true));
    render(<VoiceView camera voice={voice} />);
    // What comes later is drawn over what comes before.
    const drawn = JSON.stringify(screen.toJSON());
    expect(drawn.indexOf('StreamAgentsCameraPreview')).toBeGreaterThan(-1);
    expect(drawn.indexOf('Share your location?')).toBeGreaterThan(
      drawn.indexOf('StreamAgentsCameraPreview'),
    );
    const { bottom, top } = StyleSheet.flatten(
      screen.UNSAFE_getByType(VoiceCameraPreview).props.style,
    );
    expect(bottom).toBeUndefined();
    expect(top).toEqual(expect.any(Number));
  });

  it('takes the camera back when pressed again while it is coming on', () => {
    const voice = VoiceState.preview({ isCallJoined: true });
    const asked = jest.spyOn(voice, 'setCameraEnabled');
    render(<VoiceView camera voice={voice} />);
    act(() => voice.state.partialNext({ isCameraStarting: true }));
    expect(previews()).toHaveLength(0);

    fireEvent.press(screen.getByLabelText('Turn camera off'));
    expect(asked).toHaveBeenLastCalledWith(false);
  });

  it('offers the camera only on the call', () => {
    render(
      <VoiceView camera voice={VoiceState.preview({ isCallJoined: false })} />,
    );
    const button = screen.getByLabelText('Turn camera on');
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
  });
});

describe('VoiceCameraPreview', () => {
  it('draws the camera only while the call has it on', () => {
    const voice = VoiceState.preview();
    render(<VoiceCameraPreview voice={voice} />);
    const drawn = () =>
      screen.UNSAFE_root.findAll(
        (node) => (node.type as unknown) === 'StreamAgentsCameraPreview',
      );
    expect(drawn()).toHaveLength(0);
    act(() => voice.setCameraEnabled(true));
    expect(drawn()).toHaveLength(1);
  });

  it('keeps its style off the native view, which cannot have a background on Android', () => {
    const voice = VoiceState.preview();
    act(() => voice.setCameraEnabled(true));
    render(
      <VoiceCameraPreview
        style={{ backgroundColor: 'black', borderRadius: 8 }}
        voice={voice}
      />,
    );
    const [native] = screen.UNSAFE_root.findAll(
      (node) => (node.type as unknown) === 'StreamAgentsCameraPreview',
    );
    const style = StyleSheet.flatten(native!.props.style);
    expect(style).not.toHaveProperty('backgroundColor');
    expect(style).not.toHaveProperty('borderRadius');
    expect(screen.toJSON()).toMatchObject({
      props: {
        style: [{ overflow: 'hidden' }, { backgroundColor: 'black' }],
      },
    });
  });
});

describe('the ./voice entry', () => {
  it('hands the platform to @stream-io/stream-agents/voice as it loads', () => {
    const registerMediaPlatform = jest.fn();
    jest.isolateModules(() => {
      jest.doMock('@shopify/react-native-skia', () =>
        require('@shopify/react-native-skia/lib/module/mock').Mock(
          (globalThis as { CanvasKit?: unknown }).CanvasKit,
        ),
      );
      jest.doMock('@stream-io/stream-agents/voice', () => ({
        ...jest.requireActual('@stream-io/stream-agents/voice'),
        registerMediaPlatform,
      }));
      jest.doMock('../src/voice/webrtc', () => ({
        resolveWebRTC: jest.fn(),
      }));
      require('../src/voice');
      const { reactNativeMediaPlatform } = require('../src/voice/platform');
      expect(registerMediaPlatform).toHaveBeenCalledWith(
        reactNativeMediaPlatform,
      );
      expect(require('../src/voice/webrtc').resolveWebRTC).toHaveBeenCalled();
    });
  });
});
