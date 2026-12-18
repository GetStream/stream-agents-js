import { CallFailedError, ConfigurationError } from '@stream-io/stream-agents';
import { PermissionsAndroid, Platform } from 'react-native';

import { setVoiceLive } from '../internal/voiceActivity';
import NativeStreamAgentsAudio from '../native-specs/NativeStreamAgentsAudio';

let starting: Promise<void> | undefined;
/** Counts starts, so a start that failed, or a stop that finished late, leaves a newer call be. */
let generation = 0;

/**
 * What `StreamAgentsAudio.start` rejected with, as the voice call's errors: the codes both
 * platforms give, and Android's `foreground-service`. `stopped` is no failure: the call was left
 * before its session started.
 */
export const audioSessionError = (error: unknown): Error | undefined => {
  const code = (error as { code?: unknown } | null)?.code;
  switch (code) {
    case 'stopped':
      return undefined;
    case 'unavailable':
      return new ConfigurationError(
        'voice needs @stream-io/react-native-webrtc-audio-only, or @stream-io/react-native-webrtc ' +
          'in an app that also uses Stream Video: install it and rebuild the app',
      );
    case 'audio-session':
      return new CallFailedError(
        new Error(
          'the audio session could not be had, such as during a phone call',
          { cause: error },
        ),
      );
    case 'foreground-service':
      return new CallFailedError(
        new Error(
          "the call's foreground service could not start, so it stops being heard in the " +
            'background: the microphone permission is missing, or the app was in the background',
          { cause: error },
        ),
      );
    default:
      return error instanceof Error ? error : new CallFailedError(error);
  }
};

/**
 * The call's audio session, on `StreamAgentsAudio`: the `audioSession` of this package's
 * `MediaPlatform`, which the call client starts once it has joined and stops once it has left.
 *
 * - `start` plays the call on the speaker rather than the earpiece, as iOS's and Android's
 *   `VoiceSession` do: an agent you talk to hands-free wants the speaker. A wired headset or
 *   Bluetooth still wins. Dictation is refused from here on.
 * - `stop` hands the audio back to the app, and dictation with it.
 *
 * A session that can't be had, such as during a phone call, rejects `start` (see
 * `audioSessionError`), and the call fails its join with that error, unlike Stream Video's
 * `callManager`, which goes on without it.
 */
export const callAudioSession = {
  start: async (): Promise<void> => {
    const mine = ++generation;
    setVoiceLive(true);
    const native = NativeStreamAgentsAudio;
    if (!native) {
      return;
    }
    const started = native.start({ route: 'speaker' }).catch((error) => {
      const failure = audioSessionError(error);
      if (!failure) return;
      // The session didn't start, so no stop follows: dictation is given back here. Native has
      // already released what it took.
      if (generation === mine) setVoiceLive(false);
      throw failure;
    });
    starting = started;
    await started;
  },
  stop: async (): Promise<void> => {
    const mine = generation;
    starting = undefined;
    try {
      await NativeStreamAgentsAudio?.stop();
    } finally {
      // A call started while this stopped holds the session now.
      if (generation === mine) setVoiceLive(false);
    }
  },
};

/**
 * Settles once a `start` in progress has, however it went: the microphone is opened only after
 * the session is configured for the call, whatever order the call client asks in.
 */
export const audioSessionStarted = async (): Promise<void> => {
  try {
    await starting;
  } catch {
    // The session didn't start: `start` rejected, and that fails the join.
  }
};

/**
 * Asks for the microphone, as iOS's and Android's `VoiceView` do before a call. Android asks here;
 * iOS asks as the call turns the microphone on. Resolves whether the call can hear the person.
 */
export const requestMicrophone = async (
  stillWanted: () => boolean,
): Promise<boolean> => {
  if (Platform.OS !== 'android') {
    return true;
  }
  const permission = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
  if (await PermissionsAndroid.check(permission)) {
    return true;
  }
  if (!stillWanted()) return false;
  return (
    (await PermissionsAndroid.request(permission)) ===
    PermissionsAndroid.RESULTS.GRANTED
  );
};
