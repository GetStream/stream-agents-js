import { ConfigurationError } from '@stream-io/stream-agents';

// The WebRTC voice calls on: `@stream-io/react-native-webrtc-audio-only` where the app has it, or
// else the full `@stream-io/react-native-webrtc` that an app with Stream Video already has. Both
// are optional peer dependencies; an app has one or the other, never both: they are the same
// native module, so their native builds refuse it, and so does a call here.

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
  /** The microphone's permission, as the platform has it: `prompt` before it was asked for. */
  readonly permissions?: {
    query(descriptor: {
      name: 'microphone';
    }): Promise<'granted' | 'denied' | 'prompt'>;
    request(descriptor: { name: 'microphone' }): Promise<boolean>;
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

// Each `require` names its package literally, lexically inside a `try`, which is how Metro takes
// an optional dependency: a missing one throws here instead of failing the bundle. A `require` in a
// function called from a `try` is not one.
const versionOf = (manifest: () => { version?: string }) => {
  try {
    return manifest().version ?? '';
  } catch {
    return '';
  }
};

// Both packages register the same native module, so the app links one of them, and code that
// picked the other would run on a build it wasn't made for. Their manifests tell, without loading
// either.
const bothInstalled = () => {
  try {
    require('@stream-io/react-native-webrtc-audio-only/package.json');
    require('@stream-io/react-native-webrtc/package.json');
    return true;
  } catch {
    return false;
  }
};

/** What the app has: one WebRTC package, none, or both, which can't work. */
type Found =
  | { readonly kind: 'one'; readonly webrtc: ResolvedWebRTC }
  | { readonly kind: 'none' }
  | { readonly kind: 'both' };

const load = (): Found => {
  if (bothInstalled()) {
    return { kind: 'both' };
  }
  try {
    const module =
      require('@stream-io/react-native-webrtc-audio-only') as WebRTCPackage;
    return {
      kind: 'one',
      webrtc: {
        name: '@stream-io/react-native-webrtc-audio-only',
        module,
        isAudioOnly: module.isAudioOnly ?? true,
        webrtcVersion:
          module.webrtcVersion ??
          versionOf(() =>
            require('@stream-io/react-native-webrtc-audio-only/package.json'),
          ),
      },
    };
  } catch {
    // Not installed: the full package, then.
  }
  try {
    const module = require('@stream-io/react-native-webrtc') as WebRTCPackage;
    return {
      kind: 'one',
      webrtc: {
        name: '@stream-io/react-native-webrtc',
        module,
        isAudioOnly: module.isAudioOnly ?? false,
        webrtcVersion:
          module.webrtcVersion ??
          versionOf(() =>
            require('@stream-io/react-native-webrtc/package.json'),
          ),
      },
    };
  } catch {
    // Neither is installed.
  }
  return { kind: 'none' };
};

let found: Found | undefined;

const find = (): Found => {
  if (!found) {
    found = load();
    if (found.kind === 'one') {
      found.webrtc.module.registerGlobals?.();
    }
  }
  return found;
};

/**
 * The WebRTC package voice runs on, found once, with its globals registered (`RTCPeerConnection`,
 * `MediaStream` and the rest, which the call client reads as a browser's). Undefined where the
 * app has neither package, or both.
 */
export const resolveWebRTC = (): ResolvedWebRTC | undefined => {
  const result = find();
  return result.kind === 'one' ? result.webrtc : undefined;
};

/**
 * The WebRTC package voice runs on; throws, saying what to do, where the app has none or has
 * both.
 */
export const requireWebRTC = (): ResolvedWebRTC => {
  const result = find();
  if (result.kind === 'both') {
    throw new ConfigurationError(
      'voice found both @stream-io/react-native-webrtc and ' +
        '@stream-io/react-native-webrtc-audio-only, which are the same native module: keep one ' +
        '(@stream-io/react-native-webrtc in an app that also uses Stream Video, as it covers voice ' +
        'too, else @stream-io/react-native-webrtc-audio-only), remove the other and rebuild the app',
    );
  }
  if (result.kind === 'none') {
    throw new ConfigurationError(
      'voice needs WebRTC: install @stream-io/react-native-webrtc-audio-only, or ' +
        '@stream-io/react-native-webrtc in an app that also uses Stream Video, and rebuild the app',
    );
  }
  return result.webrtc;
};

/** @internal Forgets the package found, for the tests. */
export const resetWebRTCForTests = () => {
  found = undefined;
};
