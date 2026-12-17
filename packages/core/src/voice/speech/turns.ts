import { messageField } from '../../chat/message-field.js';
import type { Frame } from '../../socket/socket.js';

/**
 * Where an utterance is in its reply's message, in code points: `start` up to `end`. A
 * streamed one's grows while it is sent, and is `final` once `spoke` or `interrupted` says
 * all of it; a sentence's is final from its `speaking`. `perVoiceChar` is how many of the
 * message's characters each of the voice's stands for, from the text and place `speaking`
 * gave, for an utterance the voice has not said the length of.
 */
interface MessageSpan {
  readonly start: number;
  readonly end: number;
  readonly final: boolean;
  readonly perVoiceChar: number;
}

/** One utterance of a turn: from its `speaking`, and its `spoke` once that arrives. */
export interface Utterance {
  readonly synthesisId: string;
  readonly startedAt: number;
  /** A sentence of its own, whose `text` was all of it. A streamed one's is only its start. */
  readonly sentence: boolean;
  readonly textChars: number;
  /** Where it is in the message, from a router that says. */
  message?: MessageSpan | undefined;
  /** From `spoke`: how long it is, and where the estimate had got to when that arrived. */
  measured?: {
    readonly chars: number;
    readonly durationMs: number;
    readonly at: number;
    readonly shown: number;
  };
}

/**
 * Where a turn is. Holding: known to be coming and held at nothing heard, while it has no
 * utterance yet, `until` its grace runs out, when `timer` lets go of it so listeners hear
 * about it. Playing: heard. Cut: cut off, `at` what was heard. Released: let go of without
 * being heard, because its voice did not start in time or it said nothing; a page has shown
 * it in full by then, so speech that comes after does not take it back.
 */
export type TurnState =
  | {
      readonly kind: 'holding';
      readonly until: number;
      readonly timer: ReturnType<typeof setTimeout>;
    }
  | { readonly kind: 'playing' }
  | { readonly kind: 'cut'; readonly at: number }
  | { readonly kind: 'released' };

export interface Turn {
  /** Kept once it is let go of: what is still playing of it holds up the next turn's speech. */
  readonly utterances: Utterance[];
  state: TurnState;
}

/** The turn a message names, or the turn id itself. */
export function turnIdOf(turn: unknown): string {
  if (typeof turn === 'string') {
    return turn;
  }
  if (typeof turn !== 'object' || turn === null) {
    return '';
  }
  const named = messageField(turn, 'turn_id');
  return typeof named === 'string' ? named : '';
}

/**
 * Whether a Chat message is one of the agent's still being written: `generating`, and
 * `source: "agent"` or `ai_generated`, each top level in stream-chat 9 or under `custom` in 10.
 */
export function agentWriting(message: object): boolean {
  return (
    messageField(message, 'generating') === true &&
    (messageField(message, 'source') === 'agent' ||
      messageField(message, 'ai_generated') === true)
  );
}

/**
 * Where a frame says its utterance is in the reply's message, undefined from a router that
 * does not say. `final` is whether that is all of it, and `voiceChars` how long the voice's
 * text for that place is, from `speaking`. A later frame keeps what `speaking` measured by.
 */
export function spanOf(
  frame: Frame,
  final: boolean,
  voiceChars: number,
  before?: MessageSpan,
): MessageSpan | undefined {
  const start = frame['message_start'];
  const end = frame['message_end'];
  if (
    typeof start !== 'number' ||
    typeof end !== 'number' ||
    start < 0 ||
    end < start
  ) {
    return undefined;
  }
  const perVoiceChar =
    before?.perVoiceChar ??
    (voiceChars > 0 && end > start ? (end - start) / voiceChars : 1);
  return { start, end, final, perVoiceChar };
}

/** Whether the router said where every utterance of a turn is in its message. */
export function spanned(turn: Turn): boolean {
  return (
    turn.utterances.length > 0 &&
    turn.utterances.every((utterance) => utterance.message !== undefined)
  );
}

/** How many Unicode code points a text is, which is how the session socket counts characters. */
export function codePoints(value: string): number {
  let count = 0;
  for (let index = 0; index < value.length; index++) {
    const unit = value.charCodeAt(index);
    // A high surrogate and the low one after it are one code point.
    if (unit >= 0xd800 && unit <= 0xdbff && index + 1 < value.length) {
      const next = value.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        index++;
      }
    }
    count++;
  }
  return count;
}

/** The turn's last utterance has been measured and its audio has run out. */
export function playedOut(turn: Turn, now: number): boolean {
  const last = turn.utterances.at(-1);
  return (
    last?.measured !== undefined &&
    now >= last.startedAt + last.measured.durationMs
  );
}
