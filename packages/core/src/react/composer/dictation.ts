import { useMemo, useRef, useSyncExternalStore } from 'react';

import { useStableCallback } from '../internal/hooks.js';
import type { MessageComposerState } from './state.js';

/** Why dictation stopped short: the recognizer's error code, such as `not-allowed` or `NO_PERMISSION`. */
export type SpeechToTextError = string;

/** `heard` after what the person had typed, `draft`, a space between them. */
export const afterDraft = (draft: string, heard: string): string =>
  draft.trim() === ''
    ? heard
    : /\s$/.test(draft)
      ? draft + heard
      : `${draft} ${heard}`;

/**
 * The `onStart` and `onTranscript` of a dictation button that writes into `composer`, after what
 * the person typed. Each transcript is all that was heard since dictation began, so it replaces
 * only what the last one wrote: the text as dictation began is kept until it starts again.
 */
export function useDictationDraft<A extends { id: string }>(
  composer: MessageComposerState<A>,
): {
  readonly onStart: () => void;
  readonly onTranscript: (heard: string) => void;
} {
  const draft = useRef('');
  return {
    onStart: () => {
      draft.current = composer.getSnapshot().text;
    },
    onTranscript: (heard) => composer.setText(afterDraft(draft.current, heard)),
  };
}

/**
 * Where dictation in a composer is: not under way (`idle`), listening (`dictating`), or stopped and
 * waiting for the recognizer's last words (`transcribing`).
 */
export type DictationPhase = 'idle' | 'dictating' | 'transcribing';

/** What `DictationFlow` holds: `DictationFlow.getSnapshot()`. */
export type DictationFlowValue = {
  readonly phase: DictationPhase;
  /** All that was heard since dictation began. It reaches the composer only once dictation ends. */
  readonly heard: string;
  /** Why the last dictation stopped short, such as `not-allowed`, until the next one starts. */
  readonly error: SpeechToTextError | undefined;
};

/**
 * Dictation into a composer as the Agent composer shows it: while the person speaks the composer
 * shows a waveform rather than their words, and what they said joins what they had typed only once
 * they stop. Cancelling keeps what they had typed and drops what they said; stopping keeps both;
 * sending keeps both and asks it once the recognizer has its last words.
 *
 * It holds no recognizer: a platform's own drives it, calling `started`, `heard`, `failed` and
 * `ended` as its engine does, and stopping or aborting that engine when `stop`, `send` or `cancel`
 * is called.
 */
export class DictationFlow<A extends { id: string }> {
  private value: DictationFlowValue = Object.freeze({
    phase: 'idle',
    heard: '',
    error: undefined,
  });
  private readonly listeners = new Set<() => void>();
  private sendWhenDone = false;

  constructor(
    private readonly composer: MessageComposerState<A>,
    /** Asks what the composer holds, such as `useComposerSend`'s function. */
    private readonly onSend: () => void = () => undefined,
  ) {}

  getSnapshot = (): DictationFlowValue => this.value;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** The recognizer began listening. */
  started(): void {
    this.sendWhenDone = false;
    this.update({ phase: 'dictating', heard: '', error: undefined });
  }

  /** All that was heard so far, which replaces what was heard before. Kept until dictation ends. */
  heard(heard: string): void {
    if (this.value.phase !== 'idle') {
      this.update({ heard });
    }
  }

  /** The person stopped dictating: what they said is kept once the recognizer has its last words. */
  stop(): void {
    if (this.value.phase === 'dictating') {
      this.update({ phase: 'transcribing' });
    }
  }

  /** Like `stop`, and then asks what the composer holds. */
  send(): void {
    if (this.value.phase !== 'idle') {
      this.sendWhenDone = true;
      this.update({ phase: 'transcribing' });
    }
  }

  /** Drops what was said and keeps what the person had typed. */
  cancel(): void {
    this.sendWhenDone = false;
    this.update({ phase: 'idle', heard: '' });
  }

  /** The recognizer stopped short, such as because the microphone is not allowed. */
  failed(error: SpeechToTextError): void {
    this.sendWhenDone = false;
    this.update({ error });
  }

  /**
   * The recognizer stopped listening, after `stop` or `send`, after a pause in the person's
   * speech, or after an error. What was heard joins what the person had typed unless dictation
   * was cancelled: an error that cut it short keeps the words heard before it, but sends nothing.
   */
  ended(): void {
    const { error, heard, phase } = this.value;
    if (phase === 'idle') {
      return;
    }
    const send = this.sendWhenDone && error === undefined;
    this.sendWhenDone = false;
    if (heard.trim() !== '') {
      this.composer.setText(
        afterDraft(this.composer.getSnapshot().text, heard.trim()),
      );
    }
    this.update({ phase: 'idle', heard: '' });
    if (send) {
      this.onSend();
    }
  }

  /** Forgets the last error, such as once the person has read it. */
  dismissError(): void {
    this.update({ error: undefined });
  }

  private update(change: Partial<DictationFlowValue>): void {
    const next = { ...this.value, ...change };
    if (
      (Object.keys(change) as (keyof DictationFlowValue)[]).every(
        (key) => next[key] === this.value[key],
      )
    ) {
      return;
    }
    this.value = Object.freeze(next);
    this.listeners.forEach((listener) => listener());
  }
}

/**
 * A `DictationFlow` for `composer`, and where it is now: a new one, idle, whenever `composer`
 * changes, so what is said always goes into the draft shown. `onSend` is read when a dictation
 * sent with `send` ends, so it may change between renders.
 */
export function useDictationFlow<A extends { id: string }>(
  composer: MessageComposerState<A>,
  onSend: () => void,
): { readonly flow: DictationFlow<A>; readonly value: DictationFlowValue } {
  const send = useStableCallback(onSend);
  const flow = useMemo(
    () => new DictationFlow(composer, send),
    [composer, send],
  );
  const value = useSyncExternalStore(
    flow.subscribe,
    flow.getSnapshot,
    flow.getSnapshot,
  );
  return { flow, value };
}
