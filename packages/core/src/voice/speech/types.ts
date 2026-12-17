/**
 * How much of one turn has been heard.
 *
 * Characters are Unicode code points, as the session socket counts them, not UTF-16 units:
 * reveal `Array.from(text).slice(0, chars).join("")`, not `text.slice(0, chars)`.
 */
export interface HeardSpeech {
  /**
   * Code points of the turn's message heard so far: every utterance that has played out,
   * and the share of the one playing. A router that says where each utterance is in the
   * message (`message_start` and `message_end` on `speaking` and `spoke`) has it counted in
   * the message's own text, which is not what the voice was sent: a direction the voice
   * acts, digits it is told the count of, a sentence held back. An older router has it
   * counted in the voice's characters. Exact once the playing one's `spoke` has said how
   * long it is, and estimated from the voice's measured rate until then. A `spoke` that
   * finds the estimate ahead slows the rest down rather than jumping back, so it only drops
   * when a streamed reply's estimate overshot all the utterance turned out to hold, or when
   * a cut says less was heard than estimated.
   */
  readonly chars: number;
  /**
   * The turn's last known utterance has played out, or the turn was cut off. A voice that
   * takes a sentence at a time can still start another after a pause, so this means nothing
   * more is playing, not that nothing more will: a page shows a reply in full once this is
   * true and its message is no longer being written.
   */
  readonly done: boolean;
}

/** Where the agent's voice last was, for a page to know when to start animating. */
export interface SpeechSnapshot {
  /** The turn heard last. */
  readonly turnId: string;
  /** Its utterance heard last: the turn's id, or `<turn>#<n>` for a voice that takes sentences. */
  readonly synthesisId: string;
  /** When that utterance started, or is expected to start, playing, on the store's clock. */
  readonly startedAt: number;
  /** The turn was cut off, and stays at what was heard. */
  readonly interrupted: boolean;
  /** The voice's speaking rate, measured or `DEFAULT_CHARS_PER_MS` until it has been. */
  readonly charsPerMs: number;
}

/** How a `Speech` store is set up. */
export interface SpeechOptions {
  /** What times are read from: `performance.now()`, unless a test says otherwise. */
  clock?: () => number;
  /**
   * Whether the agent is on the call, so a reply written now will be said. The session
   * answers with the `isOnCall` of its state. Without it, a reply is only held for its voice once
   * this store has heard the voice say something, or when it is a line said as written.
   */
  voice?: () => boolean;
}
