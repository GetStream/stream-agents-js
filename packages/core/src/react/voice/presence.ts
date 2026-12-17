import { skillWords } from '../../chat/messages/labels.js';
import type { VoicePhase } from '../../voice/presence.js';
import type { CoreTFunction } from '../i18n/types.js';
import { formatList } from '../internal/format.js';

/**
 * What a voice agent is doing, which a voice visualization shows as motion.
 *
 * The states differ only in how a visualization moves, never in its colors, and changing the
 * state eases from one motion into the next.
 *
 * - `idle`: waiting to be spoken to, a calm, barely-there shimmer.
 * - `connecting`: not ready yet, a loader sweep with a pulsing breath.
 * - `listening`: hearing somebody, a gentle expand and contract.
 * - `thinking`: working on an answer, a slow turn or a travelling wave.
 * - `speaking`: talking, strong motion that ebbs and pauses like speech.
 */
export type VoiceAgentState =
  'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking';

/**
 * What the glow is showing, in words. Nothing while there is no call, or it failed.
 *
 * @param language The language the skills are listed in.
 */
export function phaseLabel(
  phase: VoicePhase,
  t: CoreTFunction,
  language?: string,
): string {
  switch (phase.kind) {
    case 'idle':
    case 'failed':
      return '';
    case 'connecting':
      return t('voice.state.connecting.label', 'Connecting');
    case 'ready':
      return t('voice.state.ready.label', 'Ready');
    case 'listening':
      return t('voice.state.listening.label', 'Listening');
    case 'thinking':
      return t('voice.state.thinking.label', 'Thinking');
    case 'working':
      return t('voice.state.workingOn.label', 'Working on {{ skills }}', {
        skills: formatList(phase.skills.map(skillWords), language),
      });
    case 'speaking':
      return t('voice.state.speaking.label', 'Speaking');
  }
}

/** The motion of a visualization for `phase`. */
export function visualizationState(phase: VoicePhase): VoiceAgentState {
  switch (phase.kind) {
    case 'idle':
    case 'failed':
    case 'ready':
      return 'idle';
    case 'connecting':
      return 'connecting';
    case 'listening':
      return 'listening';
    case 'thinking':
    case 'working':
      return 'thinking';
    case 'speaking':
      return 'speaking';
  }
}

/** A visualization's state in words, for a screen reader: "Ready" while it is idle. */
export function voiceStateLabel(
  state: VoiceAgentState,
  t: CoreTFunction,
): string {
  switch (state) {
    case 'idle':
      return t('voice.state.ready.label', 'Ready');
    case 'connecting':
      return t('voice.state.connecting.label', 'Connecting');
    case 'listening':
      return t('voice.state.listening.label', 'Listening');
    case 'thinking':
      return t('voice.state.thinking.label', 'Thinking');
    case 'speaking':
      return t('voice.state.speaking.label', 'Speaking');
  }
}

/** A failure of the agent's as the person needs to hear it, by the part of the agent that failed. */
export function troubleText(context: string, t: CoreTFunction): string {
  switch (context) {
    case 'stt':
      return t(
        'voice.trouble.cantHear.text',
        "The agent can't hear you right now: speech recognition isn't working.",
      );
    case 'llm':
    case 'sts':
      return t(
        'voice.trouble.cantAnswer.text',
        "The agent can't answer right now: its model isn't working.",
      );
    case 'tts':
      return t(
        'voice.trouble.cantSpeak.text',
        "The agent can't speak right now: its voice isn't working.",
      );
    default:
      return t(
        'voice.trouble.failed.text',
        "Something went wrong on the agent's side.",
      );
  }
}

/**
 * What went wrong on a call, in words: the call's own error, or the part of the agent that failed.
 * `error` is `voice.state`'s `error`.
 */
export function troubleOf(
  error:
    | { readonly kind: 'call'; readonly failure: { readonly message: string } }
    | { readonly kind: 'agent'; readonly failure: { readonly context: string } }
    | undefined,
  t: CoreTFunction,
): string | undefined {
  return error?.kind === 'agent'
    ? troubleText(error.failure.context, t)
    : error?.failure.message;
}
