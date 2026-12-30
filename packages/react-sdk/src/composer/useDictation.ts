import { useEffect, useRef, useState } from 'react';
import {
  type SpeechToTextError,
  useStableCallback,
} from '@stream-io/stream-agents/react';

// The Web Speech API, which TypeScript's DOM types leave out. Kept here rather than added to the
// global `Window`, which would reach every app's types through this package's declarations.
interface SpeechRecognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onerror: ((event: { readonly error: string }) => unknown) | null;
  onresult:
    | ((event: {
        readonly results: ArrayLike<SpeechRecognitionResult>;
      }) => unknown)
    | null;
  onstart: (() => unknown) | null;
  onend: (() => unknown) | null;
}

interface SpeechRecognitionResult {
  readonly isFinal: boolean;
  readonly [index: number]: { readonly transcript: string } | undefined;
}

type SpeechRecognitionConstructor = new () => SpeechRecognition;

const speechRecognition = (): SpeechRecognitionConstructor | undefined => {
  if (typeof window === 'undefined') {
    return undefined;
  }
  const speech = window as Window & {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return speech.SpeechRecognition ?? speech.webkitSpeechRecognition;
};

/** Whether the browser can dictate: whether it has a `SpeechRecognition`. */
export const isDictationAvailable = () => !!speechRecognition();

export type UseDictationOptions = {
  /** The language listened for, such as `es-ES`. The page's, else `en-US`, by default. */
  readonly language?: string | undefined;
  /** Called with all that was heard so far, on every result. */
  readonly onTranscript?: ((text: string) => void) | undefined;
  /** Called when dictation fails or can't start, with the browser's error code. */
  readonly onError?: ((error: SpeechToTextError) => void) | undefined;
  /** Called as the browser starts listening. */
  readonly onStart?: (() => void) | undefined;
  /** Called once the browser stops listening, after the last of what it heard. */
  readonly onEnd?: (() => void) | undefined;
  /**
   * Whether it keeps listening through pauses until stopped, rather than stopping after one
   * phrase. False by default.
   */
  readonly continuous?: boolean | undefined;
};

/**
 * Dictation with the browser's `SpeechRecognition`, where it has one: `start`, `stop`, `toggle`
 * and `cancel`, as on React Native, with what is heard given to `onTranscript`.
 */
export const useDictation = ({
  continuous = false,
  language: languageOption,
  onEnd,
  onError,
  onStart,
  onTranscript,
}: UseDictationOptions = {}) => {
  const [isRecording, setIsRecording] = useState(false);
  const emitTranscript = useStableCallback((text: string) =>
    onTranscript?.(text),
  );
  const emitError = useStableCallback((error: string) => onError?.(error));
  const emitStart = useStableCallback(() => onStart?.());
  const emitEnd = useStableCallback(() => onEnd?.());
  const recognitionRef = useRef<SpeechRecognition | null>(null);
  // As the browser says it, which `isRecording` follows a render later.
  const isListening = useRef(false);
  const isSupported = isDictationAvailable();
  const language =
    languageOption ??
    (typeof document === 'undefined'
      ? undefined
      : document.documentElement.lang) ??
    'en-US';

  useEffect(() => {
    const Recognition = speechRecognition();
    if (!Recognition) {
      return;
    }
    const recognition = new Recognition();
    recognitionRef.current = recognition;
    recognition.lang = language || 'en-US';
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.continuous = continuous;
    recognition.onresult = (event) => {
      let text = '';
      for (const result of Array.from(event.results)) {
        const transcript = result[0]?.transcript ?? '';
        if (continuous) {
          // Each phrase heard through the pauses is a result of its own: all of them, in order.
          text = [text, transcript.trim()].filter(Boolean).join(' ');
        } else {
          text = result.isFinal ? transcript : text + transcript;
        }
      }
      emitTranscript(text);
    };
    recognition.onerror = (event) => emitError(event.error);
    recognition.onend = () => {
      isListening.current = false;
      setIsRecording(false);
      emitEnd();
    };
    recognition.onstart = () => {
      isListening.current = true;
      setIsRecording(true);
      emitStart();
    };
    return () => {
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      recognition.onstart = null;
      recognition.abort();
      recognitionRef.current = null;
      isListening.current = false;
      // Its `onend` is gone, so the abort can't say it stopped listening.
      setIsRecording(false);
    };
  }, [continuous, emitEnd, emitError, emitStart, emitTranscript, language]);

  const start = useStableCallback(() => {
    if (!recognitionRef.current || isListening.current) {
      return;
    }
    try {
      recognitionRef.current.start();
    } catch {
      emitError('start-failed');
    }
  });
  const stop = useStableCallback(() => {
    if (recognitionRef.current && isListening.current) {
      recognitionRef.current.stop();
    }
  });
  // Stops listening and drops what was heard since the last result.
  const cancel = useStableCallback(() => {
    if (recognitionRef.current && isListening.current) {
      recognitionRef.current.abort();
    }
  });
  const toggle = useStableCallback(() =>
    isListening.current ? stop() : start(),
  );
  return { cancel, isRecording, isSupported, start, stop, toggle } as const;
};
