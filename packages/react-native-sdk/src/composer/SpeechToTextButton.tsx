import {
  randomUUID,
  type SpeechToTextError,
  useStableCallback,
  useStateStore,
} from '@stream-io/stream-agents/react';
import { useEffect, useMemo, useState } from 'react';

import { dictationStore, type DictationStoreState } from '../dictation/store';
import { useDictation } from '../dictation/useDictation';
import { MicrophoneIcon } from '../internal/icons/ComposerIcons';
import { VOICE_ACTIVE, voiceActivity } from '../internal/voiceActivity';
import {
  isDictationAvailable,
  warnIfDictationUnavailable,
} from '../native/dictation';
import type { DictationError } from '../native-specs/NativeStreamAgentsDictation';
import { useAgentTranslation } from '../i18n';
import { ComposerButton } from './ComposerButton';

export type SpeechToTextButtonProps = {
  /** Called with all that was heard so far, as the person speaks. */
  readonly onTranscript: (text: string) => void;
  /** Called as the person starts dictating, before anything is heard, such as to keep what they typed. */
  readonly onStart?: (() => void) | undefined;
  /** Called when dictation fails or can't start. Logged by default. */
  readonly onError?: ((error: SpeechToTextError) => void) | undefined;
  /** The language listened for, such as `es-ES`. The device's own by default. */
  readonly lang?: string | undefined;
  readonly disabled?: boolean | undefined;
};

/**
 * Dictation with the platform's speech recognizer that writes as the person speaks: pressed, it
 * listens, and pressed again, it stops. Renders nothing in a build without the native dictation
 * module, and is disabled during a voice call. It passes on only the dictation it started, and
 * cancels that dictation when it unmounts.
 */
export const SpeechToTextButton = (props: SpeechToTextButtonProps) => {
  if (!isDictationAvailable()) {
    warnIfDictationUnavailable();
    return null;
  }

  return <AvailableSpeechToTextButton {...props} />;
};

const DEFAULT_OPTIONS = { interimResults: true, silenceTimeoutMs: 2500 };

const selector = ({ isRecording, source }: DictationStoreState) => ({
  isRecording,
  source,
});

const voiceSelector = ({ isLive }: { readonly isLive: boolean }) => ({
  isLive,
});

const AvailableSpeechToTextButton = ({
  disabled,
  lang,
  onError,
  onStart,
  onTranscript,
}: SpeechToTextButtonProps) => {
  const { t } = useAgentTranslation();
  const [source] = useState(() => `speech-to-text-${randomUUID()}`);
  const options = useMemo(
    () => (lang ? { ...DEFAULT_OPTIONS, language: lang } : DEFAULT_OPTIONS),
    [lang],
  );
  const { cancel, start, stop } = useDictation(options, { source });
  const { isRecording, source: listeningFor } = useStateStore(
    dictationStore,
    selector,
  );
  const isListening = isRecording && listeningFor === source;

  const emitTranscript = useStableCallback((text: string) =>
    onTranscript(text),
  );
  const { isLive: voiceLive } = useStateStore(voiceActivity, voiceSelector);
  const emitError = useStableCallback((error: DictationError) => {
    if (onError) {
      onError(error.code);
    } else if (__DEV__ && error.code !== VOICE_ACTIVE) {
      console.error(`Dictation stopped: ${error.code} ${error.message}`);
    }
  });

  useEffect(
    () =>
      dictationStore.subscribeWithSelector(
        ({ error, source: current, transcript }) => ({
          error,
          source: current,
          transcript,
        }),
        (next, previous) => {
          if (!previous || next.source !== source) return;
          if (next.transcript && next.transcript !== previous.transcript) {
            emitTranscript(next.transcript);
          }
          if (next.error && next.error !== previous.error) {
            emitError(next.error);
          }
        },
      ),
    [emitError, emitTranscript, source],
  );

  useEffect(
    () => () => {
      const { isRecording: recording, source: current } =
        dictationStore.getLatestValue();
      if (recording && current === source) cancel();
    },
    [cancel, source],
  );

  return (
    <ComposerButton
      accessibilityLabel={
        isListening
          ? t('composer.dictation.stop.accessibilityLabel', 'Stop dictation')
          : t('composer.dictation.start.accessibilityLabel', 'Start dictation')
      }
      accessibilityState={{ selected: isListening }}
      // Off during a voice call, which holds the microphone.
      disabled={disabled || (voiceLive && !isListening)}
      Icon={MicrophoneIcon}
      onPress={
        isListening
          ? stop
          : () => {
              onStart?.();
              void start();
            }
      }
      testID="ai-speech-to-text"
    />
  );
};
