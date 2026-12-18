import { NativeEventEmitter, Platform } from 'react-native';

import NativeStreamAgentsDictation, {
  type DictationError,
  type DictationResult,
  type DictationStartOptions,
  type DictationState,
} from '../native-specs/NativeStreamAgentsDictation';

// Event names emitted by the native module (see `StreamAgentsDictation.mm` and
// `StreamAgentsDictationController.kt`).
const ON_STATE_EVENT = 'StreamAgentsDictationOnState';
const ON_RESULT_EVENT = 'StreamAgentsDictationOnResult';
const ON_ERROR_EVENT = 'StreamAgentsDictationOnError';
const ON_LEVEL_EVENT = 'StreamAgentsDictationOnLevel';

/** The microphone's level while dictation listens, from 0 to 1. */
export type DictationLevel = { level: number };

let eventEmitter: NativeEventEmitter | undefined;
const getEventEmitter = () => {
  if (!eventEmitter && NativeStreamAgentsDictation) {
    eventEmitter = new NativeEventEmitter(NativeStreamAgentsDictation);
  }
  return eventEmitter;
};

// A cancelled recognizer can already have events in transit when its replacement starts.
// Filter at the bridge so state, transcripts, errors and audio levels agree on the owner.
let attempt = 0;
function listen<T>(name: string, listener: (payload: T) => void) {
  const sub = getEventEmitter()?.addListener(name, (event) => {
    const { attemptId, ...payload } = event as { attemptId?: string };
    // Older native binaries don't tag events.
    if (attemptId === undefined || attemptId === String(attempt)) {
      listener(payload as T);
    }
  });
  return () => sub?.remove();
}

/**
 * Whether the native dictation module is part of this build. It is always compiled in on Android;
 * on iOS add `$StreamAgentsEnableDictation = true` to the `Podfile` (or use the package's Expo
 * config plugin) and run `pod install`.
 *
 * @returns True when the native module is present.
 */
export const isDictationAvailable = () => NativeStreamAgentsDictation != null;

let hasWarnedAboutMissingModule = false;
export const warnIfDictationUnavailable = () => {
  if (!__DEV__ || hasWarnedAboutMissingModule || isDictationAvailable()) {
    return;
  }
  hasWarnedAboutMissingModule = true;
  console.warn(
    Platform.OS === 'ios'
      ? '[@stream-io/stream-agents-react-native] Dictation is not compiled into this build, so the speech-to-text button is hidden. Add `$StreamAgentsEnableDictation = true` to your Podfile (Expo: add the `@stream-io/stream-agents-react-native` config plugin) and run `pod install`.'
      : '[@stream-io/stream-agents-react-native] Dictation is not available in this build, so the speech-to-text button is hidden.',
  );
};

export const nativeDictation = {
  start(options?: DictationStartOptions) {
    NativeStreamAgentsDictation?.start({
      ...options,
      attemptId: String(++attempt),
    });
  },
  stop() {
    NativeStreamAgentsDictation?.stop();
  },
  cancel() {
    NativeStreamAgentsDictation?.cancel();
  },
  isRecording() {
    return NativeStreamAgentsDictation?.isRecording() ?? false;
  },
  addResultListener(listener: (result: DictationResult) => void) {
    return listen(ON_RESULT_EVENT, listener);
  },
  addStateListener(listener: (payload: DictationState) => void) {
    return listen(ON_STATE_EVENT, listener);
  },
  addErrorListener(listener: (payload: DictationError) => void) {
    return listen(ON_ERROR_EVENT, listener);
  },
  /** The microphone's level while dictation listens, about 10 to 30 times a second. */
  addLevelListener(listener: (payload: DictationLevel) => void) {
    return listen(ON_LEVEL_EVENT, listener);
  },
};
