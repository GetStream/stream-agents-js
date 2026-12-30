import { ConfigurationError } from '../errors/configuration-error.js';
import { AudioLevel } from '../voice/audio-level.js';
import { browserDetails } from './browser-details.js';
import type { MediaPlatform, PlatformDetails } from './media-platform.js';
import { BrowserAudioPlayback } from './playback/audio-playback.js';

/**
 * @internal What the browser platform reads from the page: the real globals, or a test's fakes.
 */
export type BrowserPlatformEnvironment = {
  readonly peerConnection: (
    configuration: RTCConfiguration,
  ) => RTCPeerConnection;
  readonly mediaDevices: () => MediaDevices | undefined;
  readonly window: () => Pick<
    Window,
    'addEventListener' | 'removeEventListener'
  >;
  readonly navigator: () => Navigator;
  readonly level: (stream: MediaStream) => {
    read(): number | null;
    stop(): void;
  };
};

const globals: BrowserPlatformEnvironment = {
  peerConnection: (configuration) => new RTCPeerConnection(configuration),
  mediaDevices: () =>
    typeof navigator === 'undefined' ? undefined : navigator.mediaDevices,
  window: () => window,
  navigator: () => navigator,
  level: (stream) => new AudioLevel(stream),
};

/**
 * Whether this runtime is a browser the voice call can run in: one with WebRTC and a document.
 * React Native has `RTCPeerConnection` only once a WebRTC package registers its globals, and
 * never a `document`.
 */
export const isBrowser = (): boolean =>
  typeof window !== 'undefined' &&
  typeof document !== 'undefined' &&
  typeof RTCPeerConnection !== 'undefined';

/**
 * @internal The browser as a `MediaPlatform`, on the page's own WebRTC: the microphone through
 * `getUserMedia`, the remote audio through `<audio>` elements as stream-video-js plays it, the
 * network from `online`/`offline`. The camera is not the platform's: `session.camera` finds the
 * browser's itself. Nothing is read from the page until a call uses it.
 */
export function createBrowserPlatform(
  env: BrowserPlatformEnvironment = globals,
): MediaPlatform {
  /** What measures the microphone that is open now, for the meter. */
  let microphone:
    | {
        stream: MediaStream;
        level: ReturnType<BrowserPlatformEnvironment['level']>;
      }
    | undefined;

  const measure = (stream: MediaStream) => {
    microphone?.level.stop();
    const level = env.level(stream);
    const current = { stream, level };
    microphone = current;
    const release = () => {
      if (microphone !== current) return;
      current.level.stop();
      microphone = undefined;
    };
    for (const track of stream.getAudioTracks()) {
      // Ended by the device, such as a headset unplugged.
      track.addEventListener('ended', release);
      // Stopped by the call, as it mutes or leaves: a track the page stops fires no `ended`,
      // and nothing reads the level after, so the meter's context would stay open.
      const stopTrack = track.stop.bind(track);
      track.stop = () => {
        stopTrack();
        release();
      };
    }
  };

  return {
    createPeerConnection: (configuration) => env.peerConnection(configuration),

    getMicrophone: async (constraints) => {
      const devices = env.mediaDevices();
      if (!devices?.getUserMedia) {
        throw new ConfigurationError(
          'this page can not open the microphone: browsers allow it only on a page served ' +
            'over HTTPS, or from localhost',
        );
      }
      const stream = await devices.getUserMedia({ audio: constraints });
      measure(stream);
      return stream;
    },

    createAudioPlayback: (context) => new BrowserAudioPlayback(context),

    onNetworkChange: (listener) => {
      const target = env.window();
      const online = () => listener(true);
      const offline = () => listener(false);
      target.addEventListener('online', online);
      target.addEventListener('offline', offline);
      return () => {
        target.removeEventListener('online', online);
        target.removeEventListener('offline', offline);
      };
    },

    localLevel: () => {
      const current = microphone;
      if (!current) return 0;
      const live = current.stream
        .getAudioTracks()
        .some((track) => track.readyState === 'live');
      if (!live) {
        current.level.stop();
        microphone = undefined;
        return 0;
      }
      // Unknown, not silent, while the meter can't hear: the call's own stats are used then.
      return current.level.read();
    },

    clientDetails: (): Promise<PlatformDetails> =>
      browserDetails(env.navigator()),
  };
}

let platform: MediaPlatform | undefined;

/**
 * The browser as the platform a voice call runs on: made the first time a call is dialled in a
 * browser with no other platform registered, then kept for the page.
 */
export function browserMediaPlatform(): MediaPlatform {
  return (platform ??= createBrowserPlatform());
}
