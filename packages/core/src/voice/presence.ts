import type { Turn } from '../session/conversation.js';
import type { SessionActivity } from '../session/state-types.js';

/**
 * Where a call with an agent is, as a screen shows it: the counterpart of the Swift and Kotlin
 * SDKs' `CallConnectionState`.
 *
 * - `idle`: no call, before one is started and after it is hung up.
 * - `connecting`: the agent is being put on the call and this device is joining it.
 * - `ready`: on the call, nobody talking and the agent waiting to be spoken to.
 * - `listening`: the person is talking, or the agent is transcribing what they said.
 * - `thinking`: the agent is answering, or its reply is written and its voice is on its way.
 * - `working`: the agent's skills are working, named in `skills`.
 * - `speaking`: the agent is heard on the call.
 * - `failed`: the call could not be joined, or went; `VoiceState`'s `error` says why.
 */
export type VoicePhase =
  | { readonly kind: 'idle' }
  | { readonly kind: 'connecting' }
  | { readonly kind: 'ready' }
  | { readonly kind: 'listening' }
  | { readonly kind: 'thinking' }
  | { readonly kind: 'working'; readonly skills: readonly string[] }
  | { readonly kind: 'speaking' }
  | { readonly kind: 'failed' };

/** What the agent is doing while this device is on the call. */
export type OnCallPhase = Extract<
  VoicePhase,
  { readonly kind: 'ready' | 'listening' | 'thinking' | 'working' | 'speaking' }
>;

/** The least time a phase is shown before the glow moves on. */
const MIN_PHASE_MS = 400;

/** How long a new phase has to hold before it is shown. */
const SETTLE_MS = 150;

/** How long the line has to stay quiet before the glow goes back to ready. */
const READY_SETTLE_MS = 800;

/** How long a written reply waits for its voice before the glow stops thinking. */
const AWAIT_VOICE_MS = 10_000;

const READY: OnCallPhase = Object.freeze({ kind: 'ready' });

/**
 * Who is talking and what the agent is doing, a phase at a time: the Swift SDK's `VoicePhases`.
 *
 * The agent speaking comes from its audio, since a reply is written before it is spoken. The
 * person speaking comes from the call, which marks them speaking from the audio it sends after
 * echo cancellation. From the moment the person has been heard until the agent's voice starts,
 * the agent is thinking, including the gap after its reply is written and before it is spoken.
 * A phase is held for at least `MIN_PHASE_MS`, so events arriving close together do not make the
 * glow flicker.
 */
export class VoicePresence {
  phase: OnCallPhase = READY;

  private since: number;
  private wanted: OnCallPhase = READY;
  private wantedSince: number;
  private spokenTurn: string | undefined;
  private writtenTurn: string | undefined;
  private writtenAt: number;

  constructor(now: number) {
    this.since = now;
    this.wantedSince = now;
    this.writtenAt = now;
  }

  /**
   * Moves on to `now`. `turn` is the latest turn said on the call, if any: what was written
   * before it is left out, so only what is said on the call moves the glow.
   */
  step(input: {
    now: number;
    agentAudible: boolean;
    personSpeaking: boolean;
    state: SessionActivity['kind'];
    skills: readonly string[];
    turn: Turn | undefined;
  }): OnCallPhase {
    const { now, agentAudible, personSpeaking, state, skills, turn } = input;
    if (turn?.speaker === 'agent' && turn.id !== this.writtenTurn) {
      this.writtenTurn = turn.id;
      this.writtenAt = now;
    }
    if (agentAudible && turn?.speaker === 'agent') {
      this.spokenTurn = turn.id;
    }

    let target: OnCallPhase;
    if (agentAudible) {
      target = { kind: 'speaking' };
    } else if (personSpeaking || state === 'listening') {
      target = { kind: 'listening' };
    } else if (state === 'working') {
      target = { kind: 'working', skills };
    } else if (state === 'responding') {
      target = { kind: 'thinking' };
    } else if (turn && turn.speaker !== 'agent') {
      // Heard, and nothing written back yet.
      target = { kind: 'thinking' };
    } else if (
      turn &&
      turn.id !== this.spokenTurn &&
      now - this.writtenAt < AWAIT_VOICE_MS
    ) {
      // Written, and not spoken yet: the voice is still on its way.
      target = { kind: 'thinking' };
    } else {
      target = READY;
    }

    if (!samePhase(target, this.wanted)) {
      this.wanted = target;
      this.wantedSince = now;
    }
    const settle = this.wanted.kind === 'ready' ? READY_SETTLE_MS : SETTLE_MS;
    if (
      !samePhase(this.wanted, this.phase) &&
      now - this.since >= MIN_PHASE_MS &&
      now - this.wantedSince >= settle
    ) {
      this.phase = this.wanted;
      this.since = now;
    }
    return this.phase;
  }
}

/** Whether two phases show the same: the same kind, and for `working`, the same skills. */
export function samePhase(a: VoicePhase, b: VoicePhase): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'working' && b.kind === 'working') {
    return a.skills.join('\n') === b.skills.join('\n');
  }
  return true;
}
