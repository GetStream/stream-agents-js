import { ConfigurationError } from '@stream-io/stream-agents';

// The WebRTC voice calls on: `@stream-io/react-native-webrtc-audio-only` where the app has it, or
// else the full `@stream-io/react-native-webrtc` that an app with Stream Video already has. Both
// are optional peer dependencies; an app has one or the other, never both (their native builds
// refuse it).

/** What this package reads from either WebRTC package. */
export type WebRTCPackage = {
  readonly registerGlobals?: () => void;
  readonly RTCPeerConnection: new (
    configuration?: RTCConfiguration,
  ) => RTCPeerConnection;
  readonly mediaDevices: {
    getUserMedia(constraints: {
      audio: MediaTrackConstraints | boolean;
    }): Promise<MediaStream>;
  };
  /** The native constant: whether the build is the audio-only one. Older releases lack it. */
  readonly isAudioOnly?: boolean;
  /** The native constant: the WebRTC binary's version, such as `156.0.8`. Older releases lack it. */
  readonly webrtcVersion?: string;
};

/** The WebRTC package voice runs on, and what it says it is. */
export type ResolvedWebRTC = {
  readonly name:
    | '@stream-io/react-native-webrtc-audio-only'
    | '@stream-io/react-native-webrtc';
  readonly module: WebRTCPackage;
  readonly isAudioOnly: boolean;
  /** The WebRTC binary's version, or the package's own where its release has no constant. */
  readonly webrtcVersion: string;
};

const versionOf = (manifest: () => { version?: string }) => {
  try {
    return manifest().version ?? '';
  } catch {
    return '';
  }
};

// Each `require` names its package literally, inside a `try`, which is how Metro takes an
// optional dependency: a missing one throws here instead of failing the bundle.
const load = (): ResolvedWebRTC | undefined => {
  try {
    const module =
      require('@stream-io/react-native-webrtc-audio-only') as WebRTCPackage;
    return {
      name: '@stream-io/react-native-webrtc-audio-only',
      module,
      isAudioOnly: module.isAudioOnly ?? true,
      webrtcVersion:
        module.webrtcVersion ??
        versionOf(() =>
          require('@stream-io/react-native-webrtc-audio-only/package.json'),
        ),
    };
  } catch {
    // Not installed: the full package, then.
  }
  try {
    const module = require('@stream-io/react-native-webrtc') as WebRTCPackage;
    return {
      name: '@stream-io/react-native-webrtc',
      module,
      isAudioOnly: module.isAudioOnly ?? false,
      webrtcVersion:
        module.webrtcVersion ??
        versionOf(() => require('@stream-io/react-native-webrtc/package.json')),
    };
  } catch {
    // Neither is installed.
  }
  return undefined;
};

let resolved: { current: ResolvedWebRTC | undefined } | undefined;

/**
 * The WebRTC package voice runs on, found once, with its globals registered (`RTCPeerConnection`,
 * `MediaStream` and the rest, which the call client reads as a browser's). Undefined where the
 * app has neither package.
 */
export const resolveWebRTC = (): ResolvedWebRTC | undefined => {
  if (!resolved) {
    resolved = { current: load() };
    resolved.current?.module.registerGlobals?.();
  }
  return resolved.current;
};

/** The WebRTC package voice runs on; throws, saying what to install, where there is none. */
export const requireWebRTC = (): ResolvedWebRTC => {
  const webrtc = resolveWebRTC();
  if (!webrtc) {
    throw new ConfigurationError(
      'voice needs WebRTC: install @stream-io/react-native-webrtc-audio-only, or ' +
        '@stream-io/react-native-webrtc in an app that also uses Stream Video, and rebuild the app',
    );
  }
  return webrtc;
};

/** @internal Forgets the package found, for the tests. */
export const resetWebRTCForTests = () => {
  resolved = undefined;
};
