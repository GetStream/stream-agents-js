import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';

import { useStableCallback } from '@stream-io/stream-agents/react';

import { dictationStore } from './store';
import { isVoiceLive, VOICE_ACTIVE } from '../internal/voiceActivity';
import { isDictationAvailable, nativeDictation } from '../native/dictation';
import type { DictationStartOptions } from '../native-specs/NativeStreamAgentsDictation';

// No `language`: the device's own language is used, as the person speaks it.
const DEFAULT_OPTIONS = {
  interimResults: true,
  silenceTimeoutMs: 2500,
};

const ensureAndroidRecordingPermissions = async (): Promise<boolean> => {
  if (Platform.OS !== 'android') return true;

  const granted = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
  );

  return granted === PermissionsAndroid.RESULTS.GRANTED;
};

// There is one native recognizer for the whole app. A later request can replace an unanswered
// permission prompt, but cannot claim a recording that another hook already started.
type Owner = { source: string | undefined };
type Attempt = { owner: Owner; phase: 'permission' | 'requested' | 'started' };
let current: Attempt | undefined;

const cancelFor = (owner: Owner) => {
  if (current?.owner !== owner) return;
  const { phase } = current;
  current = undefined;
  if (phase !== 'permission') {
    nativeDictation.cancel();
    dictationStore.partialNext({
      isRecording: false,
      source: null,
      state: 'idle',
      transcript: '',
    });
  }
};

// All hooks read the same store. Subscribe once and remove the listeners with the last hook.
let subscribers = 0;
let unsubscribe: (() => void) | undefined;
const subscribe = () => {
  if (++subscribers === 1) {
    const offResult = nativeDictation.addResultListener((result) => {
      if (current?.phase !== 'started') return;
      if (result.isFinal) current = undefined;
      dictationStore.partialNext({
        transcript: result.text,
        ...(result.isFinal ? { isRecording: false, state: 'idle' } : {}),
      });
    });
    const offState = nativeDictation.addStateListener(({ state }) => {
      if (!current || current.phase === 'permission') return;
      // The cancelled recording's last idle event can still be crossing the bridge.
      if (state === 'starting') current.phase = 'started';
      if (current.phase !== 'started') return;
      if (state === 'idle') current = undefined;
      dictationStore.partialNext({
        state,
        isRecording: state === 'listening' || state === 'starting',
      });
    });
    const offError = nativeDictation.addErrorListener((error) => {
      if (!current || current.phase === 'permission') return;
      current = undefined;
      dictationStore.partialNext({ error, isRecording: false, state: 'idle' });
    });
    unsubscribe = () => {
      offResult();
      offState();
      offError();
    };
  }
  return () => {
    if (--subscribers === 0) {
      unsubscribe?.();
      unsubscribe = undefined;
    }
  };
};

export type UseDictationOptions = {
  /**
   * Who is dictating, stored as the dictation store's `source` when dictation starts. A
   * `MessageComposer` only passes on dictation whose source is its own, so dictation started
   * elsewhere (a voice mode, say) leaves the composer's text alone.
   */
  source?: string;
};

/**
 * Dictation with the platform's speech recognizer, kept in `dictationStore`: `start` asks for the
 * microphone where the platform needs it and listens (or, during a voice call, fails with the
 * error `voice-active`), `stop` ends it with what was heard, `cancel`
 * drops it, and `toggle` starts or stops. `defaultOptions` are the recognizer's, each start's own
 * over them. Only the initiating hook controls its recording. Changing source or unmounting
 * cancels it, including a start still waiting for permission.
 */
export const useDictation = (
  defaultOptions: DictationStartOptions = DEFAULT_OPTIONS,
  { source }: UseDictationOptions = {},
) => {
  const owner = useMemo(() => ({ source }), [source]);
  const mounted = useRef<Owner | null>(null);
  useLayoutEffect(subscribe, []);
  useLayoutEffect(() => {
    mounted.current = owner;
    return () => {
      mounted.current = null;
      cancelFor(owner);
    };
  }, [owner]);

  const start = useCallback(
    async (override?: DictationStartOptions) => {
      if (mounted.current !== owner || !isDictationAvailable()) return;
      if (current && current.phase !== 'permission') return;
      // A voice call holds the audio session: dictation would cut its microphone off. Refused as
      // the native module refuses it, with the same error.
      if (isVoiceLive()) {
        dictationStore.partialNext({
          error: {
            code: VOICE_ACTIVE,
            message: 'Dictation is unavailable during a voice call',
          },
          isRecording: false,
          source: owner.source ?? null,
          state: 'idle',
        });
        return;
      }
      const attempt: Attempt = { owner, phase: 'permission' };
      current = attempt;
      const hasPermission = await ensureAndroidRecordingPermissions().catch(
        () => false,
      );
      if (current !== attempt) return;
      if (!hasPermission) {
        current = undefined;
        dictationStore.partialNext({
          error: {
            code: 'NO_PERMISSION',
            message: 'Microphone permission not granted',
          },
          source: owner.source ?? null,
        });
        return;
      }

      dictationStore.partialNext({
        error: null,
        source: owner.source ?? null,
        transcript: '',
      });
      if (current !== attempt) return;
      attempt.phase = 'requested';
      try {
        nativeDictation.start({ ...defaultOptions, ...override });
      } catch {
        if (current !== attempt) return;
        current = undefined;
        dictationStore.partialNext({
          state: 'idle',
          isRecording: false,
          error: {
            code: 'INTERNAL_ERROR',
            message: 'Could not start dictation',
          },
        });
      }
    },
    [defaultOptions, owner],
  );

  const stop = useCallback(() => {
    if (current?.owner !== owner) return;
    if (current.phase === 'permission') {
      current = undefined;
    } else {
      nativeDictation.stop();
    }
  }, [owner]);

  const cancel = useCallback(() => cancelFor(owner), [owner]);

  const toggle = useStableCallback(() => {
    if (current?.owner === owner) {
      stop();
    } else {
      void start();
    }
  });

  return { start, stop, toggle, cancel };
};
