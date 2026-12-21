import { type DictationFlow, randomUUID } from '@stream-io/stream-agents/react';
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';

import { dictationStore, type DictationStoreState } from '../dictation/store';
import { useDictation } from '../dictation/useDictation';
import { VOICE_ACTIVE } from '../internal/voiceActivity';
import {
  isDictationAvailable,
  warnIfDictationUnavailable,
} from '../native/dictation';

/** The error the native module gives when the microphone or speech recognition isn't allowed. */
export const DICTATION_DENIED = 'NO_PERMISSION';

const DEFAULT_OPTIONS = { interimResults: true, silenceTimeoutMs: 2500 };

const selector = ({
  error,
  isRecording,
  source,
  state,
  transcript,
}: DictationStoreState) => ({ error, isRecording, source, state, transcript });

export type ComposerDictation = {
  readonly start: () => void;
  readonly stop: () => void;
  readonly cancel: () => void;
};

/**
 * The platform's speech recognizer, driving `flow`: what it hears goes to the flow, which puts it
 * in the composer once dictation ends. Undefined in a build without the native dictation module,
 * or while `enabled` is false. Dictation it started stops when it unmounts.
 */
export const useComposerDictation = <A extends { id: string }>(
  flow: DictationFlow<A>,
  { enabled, lang }: { enabled: boolean; lang?: string | undefined },
): ComposerDictation | undefined => {
  const available = enabled && isDictationAvailable();
  const [source] = useState(() => `composer-${randomUUID()}`);
  const options = useMemo(
    () => (lang ? { ...DEFAULT_OPTIONS, language: lang } : DEFAULT_OPTIONS),
    [lang],
  );
  const { cancel, start, stop } = useDictation(options, { source });

  useEffect(() => {
    if (enabled && !isDictationAvailable()) {
      warnIfDictationUnavailable();
    }
  }, [enabled]);

  useLayoutEffect(
    () =>
      dictationStore.subscribeWithSelector(selector, (next, previous) => {
        if (!previous || next.source !== source) return;
        if (next.isRecording && !previous.isRecording) {
          flow.started();
        }
        if (next.transcript && next.transcript !== previous.transcript) {
          flow.heard(next.transcript);
        }
        if (next.error && next.error !== previous.error) {
          flow.failed(next.error.code);
        }
        // Ended once the recognizer is idle, which comes after its last words.
        if (next.state === 'idle' && previous.state !== 'idle') {
          flow.ended();
        }
        // Refused, or cut short, by a voice call: what was heard is kept, and there is nothing
        // to tell the person, whose microphone button is off while the call lasts.
        if (
          next.error?.code === VOICE_ACTIVE &&
          next.error !== previous.error
        ) {
          flow.dismissError();
        }
      }),
    [flow, source],
  );

  useLayoutEffect(() => {
    if (!available) return;
    return () => {
      if (dictationStore.getLatestValue().source === source) flow.cancel();
      cancel();
    };
  }, [available, cancel, flow, source]);

  return useMemo(
    () =>
      available
        ? {
            cancel,
            start: () => void start(),
            stop,
          }
        : undefined,
    [available, cancel, start, stop],
  );
};
