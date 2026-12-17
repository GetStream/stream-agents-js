import type { Turn } from '../session/conversation.js';

/**
 * What is being said on a call, as a caption: `text` a sentence at a time, `isPerson` for the
 * person's own words, and `isVisible` while it is said and a moment after.
 */
export interface VoiceCaption {
  readonly text: string;
  readonly isPerson: boolean;
  readonly isVisible: boolean;
}

/** About how fast the agent speaks, in characters a second. */
const PACE = 15;

/** How long a caption stays up once nothing new is being said, in milliseconds. */
const LINGER = 2_500;

/** How long the agent has to be quiet, with its reply written, for the reply to be over. */
const FINISHED = 1_500;

/**
 * Closed captions for a spoken conversation: what is being said, a sentence at a time, gone a
 * moment after the talking stops: the Swift SDK's `VoiceCaptionTracker`.
 *
 * The agent's reply is written before it is spoken, so its words are revealed at the pace of its
 * voice, counting the time its audio is heard, rather than as they arrive. What the person said
 * appears once it has been transcribed.
 */
export class VoiceCaptionTracker {
  caption: VoiceCaption | undefined;

  private turnId: string | undefined;
  private spoken = 0;
  private lastAudible = Number.NEGATIVE_INFINITY;
  private lastChange = Number.NEGATIVE_INFINITY;

  /** Moves the captions on by `elapsed` milliseconds, at `now`, and returns the caption shown. */
  update(input: {
    turn: Turn | undefined;
    agentIsAudible: boolean;
    agentIsAnswering: boolean;
    now: number;
    elapsed: number;
  }): VoiceCaption | undefined {
    const { turn, agentIsAudible, agentIsAnswering, now, elapsed } = input;
    let next: { text: string; isPerson: boolean } | undefined;
    if (turn?.speaker === 'agent') {
      if (turn.id !== this.turnId) {
        this.turnId = turn.id;
        this.spoken = 0;
      }
      if (agentIsAudible) {
        this.spoken += elapsed;
        this.lastAudible = now;
      }
      // Once the agent has stopped for good, whatever the pacing has not reached yet is shown,
      // so a reply never ends half captioned.
      const length = [...turn.text].length;
      const isOver =
        this.spoken > 0 &&
        !agentIsAnswering &&
        now - this.lastAudible > FINISHED;
      const count = isOver
        ? length
        : Math.min(length, Math.floor((this.spoken / 1000) * PACE));
      const sentence = sentenceIn(turn.text, count);
      next = sentence ? { text: sentence, isPerson: false } : undefined;
    } else if (turn) {
      const sentence = sentenceIn(turn.text, [...turn.text].length);
      next = sentence ? { text: sentence, isPerson: true } : undefined;
    }
    const changed =
      next !== undefined &&
      (next.text !== this.caption?.text ||
        next.isPerson !== this.caption.isPerson);
    if (changed) {
      this.lastChange = now;
    }
    const shown = changed ? next : this.caption;
    if (!shown) {
      return undefined;
    }
    const isVisible = agentIsAudible || now - this.lastChange < LINGER;
    if (changed || isVisible !== this.caption?.isVisible) {
      this.caption = Object.freeze({
        text: shown.text,
        isPerson: shown.isPerson,
        isVisible,
      });
    }
    return this.caption;
  }
}

/**
 * The sentence being said once the first `count` characters of `text` have been: whole words
 * only, starting after the last sentence that has ended.
 */
export function sentenceIn(text: string, count: number): string {
  const characters = [...text];
  let said = characters.slice(0, count).join('');
  if (count < characters.length) {
    // Hold back a word until all of it has been said.
    const space = said.search(/\s\S*$/);
    said = space >= 0 ? said.slice(0, space) : '';
  }
  let start = 0;
  for (let index = 0; index < said.length - 1; index++) {
    const character = said[index]!;
    if (
      ('.!?'.includes(character) || character === '\n') &&
      /\s/.test(said[index + 1]!)
    ) {
      start = index + 1;
    }
  }
  return said.slice(start).trim();
}
