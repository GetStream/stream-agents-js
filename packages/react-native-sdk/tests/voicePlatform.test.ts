import type { MediaPlatform } from '@stream-io/stream-agents/voice';

type Package = {
  registerGlobals: jest.Mock;
  RTCPeerConnection: jest.Mock;
  mediaDevices: { getUserMedia: jest.Mock };
  isAudioOnly?: boolean;
  webrtcVersion?: string;
};

const webrtcPackage = (constants: Partial<Package> = {}): Package => ({
  registerGlobals: jest.fn(),
  RTCPeerConnection: jest.fn(function (
    this: { configuration: unknown },
    configuration: unknown,
  ) {
    this.configuration = configuration;
  }),
  mediaDevices: { getUserMedia: jest.fn().mockResolvedValue('microphone') },
  ...constants,
});

type Audio = {
  start: jest.Mock;
  stop: jest.Mock;
  deviceDetails: jest.Mock;
  deviceState: jest.Mock;
};

const nativeAudio = (): Audio => ({
  start: jest.fn().mockResolvedValue(undefined),
  stop: jest.fn().mockResolvedValue(undefined),
  deviceDetails: jest.fn(() => ({
    osName: 'ios',
    osVersion: '27.3',
    architecture: 'arm64',
    deviceName: 'iPhone18,3',
    deviceVersion: '',
  })),
  deviceState: jest.fn(() => ({
    thermalState: 'NOMINAL',
    isLowPowerMode: false,
  })),
});

type Loaded = {
  webrtc: typeof import('../src/voice/webrtc');
  platform: MediaPlatform;
  voiceActivity: typeof import('../src/internal/voiceActivity');
  network: typeof import('@stream-io/stream-agents').network;
};

/**
 * This package's voice modules, loaded fresh with the WebRTC packages the app has and the native
 * audio module (or none).
 */
const load = ({
  audioOnly,
  full,
  audio,
}: {
  audioOnly?: Package;
  full?: Package;
  audio?: Audio | null;
}): Loaded => {
  let loaded: Loaded | undefined;
  jest.isolateModules(() => {
    const missing = (name: string) => () => {
      throw new Error(`Cannot find module '${name}'`);
    };
    jest.doMock(
      '@stream-io/react-native-webrtc-audio-only',
      audioOnly
        ? () => audioOnly
        : missing('@stream-io/react-native-webrtc-audio-only'),
      { virtual: true },
    );
    jest.doMock(
      '@stream-io/react-native-webrtc-audio-only/package.json',
      audioOnly
        ? () => ({ version: '156.0.8' })
        : missing('@stream-io/react-native-webrtc-audio-only/package.json'),
      { virtual: true },
    );
    jest.doMock(
      '@stream-io/react-native-webrtc',
      full ? () => full : missing('@stream-io/react-native-webrtc'),
      { virtual: true },
    );
    jest.doMock(
      '@stream-io/react-native-webrtc/package.json',
      full
        ? () => ({ version: '156.0.0' })
        : missing('@stream-io/react-native-webrtc/package.json'),
      { virtual: true },
    );
    jest.doMock('../src/native-specs/NativeStreamAgentsAudio', () => ({
      __esModule: true,
      default: audio ?? null,
    }));
    loaded = {
      webrtc: require('../src/voice/webrtc'),
      platform: require('../src/voice/platform').reactNativeMediaPlatform,
      voiceActivity: require('../src/internal/voiceActivity'),
      network: require('@stream-io/stream-agents').network,
    };
  });
  return loaded!;
};

afterEach(() => {
  jest.resetModules();
});

describe('the WebRTC voice runs on', () => {
  it('is the audio-only package where the app has it, with its globals registered once', () => {
    const audioOnly = webrtcPackage({
      isAudioOnly: true,
      webrtcVersion: '156.0.8',
    });
    const { webrtc } = load({ audioOnly });
    const resolved = webrtc.resolveWebRTC();
    webrtc.resolveWebRTC();
    expect(resolved).toMatchObject({
      name: '@stream-io/react-native-webrtc-audio-only',
      isAudioOnly: true,
      webrtcVersion: '156.0.8',
    });
    expect(audioOnly.registerGlobals).toHaveBeenCalledTimes(1);
  });

  it('is the full package where the app has only that one, as with Stream Video', () => {
    const full = webrtcPackage({
      isAudioOnly: false,
      webrtcVersion: '156.0.7',
    });
    const { webrtc } = load({ full });
    expect(webrtc.resolveWebRTC()).toMatchObject({
      name: '@stream-io/react-native-webrtc',
      isAudioOnly: false,
      webrtcVersion: '156.0.7',
    });
    expect(full.registerGlobals).toHaveBeenCalledTimes(1);
  });

  it('is neither where the app has both, and a call says to keep one', async () => {
    const audioOnly = webrtcPackage({ isAudioOnly: true });
    const full = webrtcPackage();
    const { webrtc, platform } = load({ audioOnly, full });
    expect(webrtc.resolveWebRTC()).toBeUndefined();
    expect(audioOnly.registerGlobals).not.toHaveBeenCalled();
    expect(full.registerGlobals).not.toHaveBeenCalled();
    const both =
      /both @stream-io\/react-native-webrtc and @stream-io\/react-native-webrtc-audio-only.*keep one/;
    expect(() => platform.createPeerConnection({})).toThrow(both);
    await expect(platform.getMicrophone({})).rejects.toThrow(both);
    await expect(platform.clientDetails!()).rejects.toThrow(both);
    expect(audioOnly.RTCPeerConnection).not.toHaveBeenCalled();
    expect(full.RTCPeerConnection).not.toHaveBeenCalled();
  });

  it('falls back to the full package, reading its version from the package where it has no constant', () => {
    const full = webrtcPackage();
    const { webrtc } = load({ full });
    expect(webrtc.resolveWebRTC()).toMatchObject({
      name: '@stream-io/react-native-webrtc',
      isAudioOnly: false,
      webrtcVersion: '156.0.0',
    });
    expect(full.registerGlobals).toHaveBeenCalledTimes(1);
  });

  it('is none where the app has neither, and a call says what to install', async () => {
    const { webrtc, platform } = load({});
    expect(webrtc.resolveWebRTC()).toBeUndefined();
    expect(() => platform.createPeerConnection({})).toThrow(
      /install @stream-io\/react-native-webrtc-audio-only/,
    );
    await expect(platform.getMicrophone({})).rejects.toThrow(
      /install @stream-io\/react-native-webrtc-audio-only/,
    );
  });
});

describe('the React Native media platform', () => {
  it('makes peer connections and opens the microphone on the WebRTC found, after the audio session', async () => {
    const audioOnly = webrtcPackage({ isAudioOnly: true });
    const audio = nativeAudio();
    let started: () => void = () => undefined;
    audio.start.mockReturnValue(
      new Promise<void>((resolve) => {
        started = resolve;
      }),
    );
    const { platform } = load({ audioOnly, audio });

    const pc = platform.createPeerConnection({ iceServers: [] });
    expect(audioOnly.RTCPeerConnection).toHaveBeenCalledWith({
      iceServers: [],
    });
    expect(pc).toMatchObject({ configuration: { iceServers: [] } });
    expect(platform.createAudioPlayback).toBeUndefined();

    void platform.audioSession!.start();
    const microphone = platform.getMicrophone({ echoCancellation: true });
    await Promise.resolve();
    expect(audioOnly.mediaDevices.getUserMedia).not.toHaveBeenCalled();
    started();
    await expect(microphone).resolves.toBe('microphone');
    expect(audioOnly.mediaDevices.getUserMedia).toHaveBeenCalledWith({
      audio: { echoCancellation: true },
    });
  });

  it('opens the microphone even where the audio session could not be had', async () => {
    const audioOnly = webrtcPackage({ isAudioOnly: true });
    const audio = nativeAudio();
    audio.start.mockRejectedValue(new Error('phone call'));
    const { platform } = load({ audioOnly, audio });
    await expect(platform.audioSession!.start()).rejects.toThrow('phone call');
    await expect(platform.getMicrophone({})).resolves.toBe('microphone');
  });

  it('plays the call on the speaker, and holds voice live from start until stop', async () => {
    const audio = nativeAudio();
    const { platform, voiceActivity } = load({
      audioOnly: webrtcPackage(),
      audio,
    });
    expect(voiceActivity.isVoiceLive()).toBe(false);
    await platform.audioSession!.start();
    expect(audio.start).toHaveBeenCalledWith({ route: 'speaker' });
    expect(voiceActivity.isVoiceLive()).toBe(true);
    await platform.audioSession!.stop();
    expect(audio.stop).toHaveBeenCalledTimes(1);
    expect(voiceActivity.isVoiceLive()).toBe(false);
  });

  it('gives voice back when the audio session could not be had', async () => {
    const audio = nativeAudio();
    audio.start.mockRejectedValue(
      Object.assign(new Error('native audio-session'), {
        code: 'audio-session',
      }),
    );
    const { platform, voiceActivity } = load({
      audioOnly: webrtcPackage(),
      audio,
    });
    await expect(platform.audioSession!.start()).rejects.toThrow(/phone call/);
    expect(voiceActivity.isVoiceLive()).toBe(false);
  });

  it('keeps voice live for a call started while the last one still stopped', async () => {
    const audio = nativeAudio();
    let stopped: () => void = () => undefined;
    audio.stop.mockReturnValue(
      new Promise<void>((resolve) => {
        stopped = resolve;
      }),
    );
    const { platform, voiceActivity } = load({
      audioOnly: webrtcPackage(),
      audio,
    });
    await platform.audioSession!.start();
    const stopping = platform.audioSession!.stop();
    await platform.audioSession!.start();
    stopped();
    await stopping;
    expect(voiceActivity.isVoiceLive()).toBe(true);
  });

  it('says who is calling, from StreamAgentsAudio and the WebRTC found', async () => {
    const { platform } = load({
      audioOnly: webrtcPackage({ isAudioOnly: true, webrtcVersion: '156.0.8' }),
      audio: nativeAudio(),
    });
    await expect(platform.clientDetails()).resolves.toEqual({
      os: { name: 'ios', version: '27.3', architecture: 'arm64' },
      device: { name: 'iPhone18,3', version: '' },
      webrtcVersion: '156.0.8',
      webrtcAudioOnly: true,
    });
    expect(platform.deviceState!()).toEqual({
      thermalState: 'NOMINAL',
      isLowPowerMode: false,
    });
  });

  it('says what React Native knows of the device where StreamAgentsAudio is not built in', async () => {
    const { platform } = load({ full: webrtcPackage(), audio: null });
    const details = await platform.clientDetails();
    expect(details.os.name).toBe('ios');
    expect(details.webrtcAudioOnly).toBe(false);
    expect(platform.deviceState!()).toBeUndefined();
    await expect(platform.audioSession!.start()).resolves.toBeUndefined();
    await expect(platform.audioSession!.stop()).resolves.toBeUndefined();
  });

  it("follows the device's network, telling only of changes", () => {
    const { network, platform } = load({ audioOnly: webrtcPackage() });
    const changes: boolean[] = [];
    network.setStatus(true);
    const stop = platform.onNetworkChange((online) => changes.push(online));
    network.setStatus(true);
    network.setStatus(false);
    network.setStatus(false);
    network.setStatus(true);
    stop();
    network.setStatus(false);
    expect(changes).toEqual([false, true]);
  });
});

describe("StreamAgentsAudio's refusals", () => {
  const refused = (code: string) =>
    Object.assign(new Error(`native ${code}`), { code });

  it.each([
    ['audio-session', 'CallFailedError', /phone call/],
    ['foreground-service', 'CallFailedError', /foreground service/],
    ['unavailable', 'ConfigurationError', /react-native-webrtc-audio-only/],
  ])('rejects start for %s with a %s', async (code, name, message) => {
    const audio = nativeAudio();
    audio.start.mockRejectedValue(refused(code));
    const { platform } = load({ audioOnly: webrtcPackage(), audio });
    const failure = await platform.audioSession!.start().catch((e) => e);
    expect(failure).toMatchObject({
      name,
      message: expect.stringMatching(message),
    });
  });

  it('takes a call left before its session started for no failure', async () => {
    const audio = nativeAudio();
    audio.start.mockRejectedValue(refused('stopped'));
    const { platform } = load({ audioOnly: webrtcPackage(), audio });
    await expect(platform.audioSession!.start()).resolves.toBeUndefined();
  });

  it('passes an unknown refusal on', async () => {
    const audio = nativeAudio();
    const unknown = refused('something-new');
    audio.start.mockRejectedValue(unknown);
    const { platform } = load({ audioOnly: webrtcPackage(), audio });
    await expect(platform.audioSession!.start()).rejects.toBe(unknown);
  });
});
