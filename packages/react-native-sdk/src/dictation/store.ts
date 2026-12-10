import { StateStore } from '@stream-io/state-store';

import type {
  DictationError,
  DictationStateValue,
} from '../native-specs/NativeStreamAgentsDictation';

export type DictationStoreState = {
  state: DictationStateValue;
  transcript: string;
  isRecording: boolean;
  error?: DictationError | null;
  /**
   * Who started the current dictation, as passed to `useDictation`, or `null`. Lets a consumer
   * such as `SpeechToTextButton` pick up only the transcripts meant for it.
   */
  source?: string | null;
};

const DEFAULT_STATE: DictationStoreState = {
  state: 'idle',
  transcript: '',
  isRecording: false,
  error: null,
  source: null,
};

/**
 * Dictation's state, one for the app: the native recognizer listens for one source at a time. Its
 * hooks read it with the core's `useStateStore`, which takes any `StateStore` of the package.
 */
export const dictationStore = new StateStore<DictationStoreState>(
  DEFAULT_STATE,
);

const reset = () => dictationStore.next(DEFAULT_STATE);

export const dictationStoreApi = { reset };
