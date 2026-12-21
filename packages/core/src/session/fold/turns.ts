import type {
  ReasoningStep,
  ToolCallStep,
  TranscriptCaptureStatus,
  TranscriptFinality,
  Turn,
  TurnStep,
} from '../conversation.js';
import type { Participant } from '../types.js';
import { number, text } from '../../socket/fields.js';
import type { Frame } from '../../socket/socket.js';

export interface ParticipantMeta {
  readonly interim?: boolean;
  readonly lineId?: string;
  readonly revision?: number;
  readonly providerFinality?: TranscriptFinality;
  readonly captureStatus?: TranscriptCaptureStatus;
}

export function transcriptMetaOf(
  frame: Frame,
  lineId: string,
  interim: boolean,
): ParticipantMeta {
  const rev = number(frame, 'revision');
  const finality = finalityOf(text(frame, 'provider_finality'));
  const status = captureStatusOf(text(frame, 'capture_status'));
  return {
    ...(interim ? { interim: true } : {}),
    ...(lineId ? { lineId } : {}),
    ...(rev > 0 ? { revision: rev } : {}),
    ...(finality ? { providerFinality: finality } : {}),
    ...(status ? { captureStatus: status } : {}),
  };
}

function finalityOf(raw: string): TranscriptFinality | undefined {
  return raw === 'provisional' || raw === 'final' || raw === 'unspecified'
    ? raw
    : undefined;
}

function captureStatusOf(raw: string): TranscriptCaptureStatus | undefined {
  return raw === 'complete_so_far' ||
    raw === 'gap_detected' ||
    raw === 'incomplete'
    ? raw
    : undefined;
}

export function agentTurn(
  id: string,
  said: string,
  now: number,
  inReplyTo?: string,
): Turn {
  return Object.freeze({
    id,
    speaker: 'agent',
    text: said,
    ...(inReplyTo ? { inReplyTo } : {}),
    at: now,
  });
}

export function participantTurn(
  id: string,
  said: string,
  participant: Participant | undefined,
  now: number,
  meta?: ParticipantMeta,
): Turn {
  return Object.freeze({
    id,
    speaker: 'participant',
    ...(participant ? { participant } : {}),
    text: said,
    ...meta,
    at: now,
  });
}

/**
 * `turn` with `delta` added to the round of thinking under way, or to a new one when the model
 * did something else since: every round is numbered from `r1`, as a kept reply's steps are.
 */
export function thought(turn: Turn, delta: string, began: number): Turn {
  const steps = turn.steps ?? [];
  const last = steps[steps.length - 1];
  if (last?.kind === 'reasoning' && last.status === 'streaming') {
    return withSteps(turn, [
      ...steps.slice(0, -1),
      Object.freeze({ ...last, text: last.text + delta }),
    ]);
  }
  const round: ReasoningStep = {
    kind: 'reasoning',
    id: `r${steps.filter((step) => step.kind === 'reasoning').length + 1}`,
    status: 'streaming',
    text: delta,
    at: began,
  };
  return withSteps(turn, [...steps, Object.freeze(round)]);
}

/** `turn` with its round of thinking under way completed, or `turn` itself when none is. */
export function settled(turn: Turn, now: number): Turn {
  const steps = turn.steps ?? [];
  const last = steps[steps.length - 1];
  if (last?.kind !== 'reasoning' || last.status !== 'streaming') {
    return turn;
  }
  const done: ReasoningStep = {
    ...last,
    status: 'completed',
    durationMs: now - last.at,
  };
  return withSteps(turn, [...steps.slice(0, -1), Object.freeze(done)]);
}

/** `turn` with the call `id` among what it did, or `turn` itself for a call it already shows. */
export function called(turn: Turn, id: string): Turn {
  const steps = turn.steps ?? [];
  // A round of thinking's id is ours, so a call may share it.
  if (steps.some((step) => step.kind === 'tool_call' && step.id === id)) {
    return turn;
  }
  const step: ToolCallStep = Object.freeze({ kind: 'tool_call', id });
  return withSteps(turn, [...steps, step]);
}

export function ended(turn: Turn): Turn {
  return turn.done ? turn : Object.freeze({ ...turn, done: true });
}

function withSteps(turn: Turn, steps: TurnStep[]): Turn {
  return Object.freeze({ ...turn, steps: Object.freeze(steps) });
}
