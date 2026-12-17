import type {
  AIToolCall,
  AIToolCallStatus,
} from '../../agent-session/types.js';
import type { SessionState, ToolCall } from '../../session/state-types.js';
import { nonBlank } from '../../internal/guards.js';
import { humanized } from './labels.js';
import { isFinished } from './status.js';

/**
 * The calls of the agent's latest answer, every turn of it since the person last spoke: all of
 * them until the agent starts to talk; then only those running, waiting on the person, or failed;
 * none once the answer is done. A call first seen here is taken to have begun as long ago as it
 * has run, on this device's clock, which is kept in `startedAt`; `made` keeps each call as last
 * made, so one that did not change is the same object. Both forget the calls of earlier answers.
 */
export function activeToolCalls(
  state: Pick<SessionState, 'turns' | 'toolCalls' | 'activity'>,
  startedAt: Map<string, number>,
  made: Map<string, { readonly from: ToolCall; readonly call: AIToolCall }>,
  now: number,
): readonly AIToolCall[] {
  const answer: ToolCall[] = [];
  let first = state.turns.length;
  while (first > 0 && state.turns[first - 1]!.speaker === 'agent') {
    first -= 1;
  }
  const turns = state.turns.slice(first);
  for (const turn of turns) {
    for (const step of turn.steps ?? []) {
      const call =
        step.kind === 'tool_call' ? state.toolCalls.get(step.id) : undefined;
      if (call) {
        answer.push(call);
      }
    }
  }
  const ids = new Set(answer.map((call) => call.tool_call_id));
  for (const id of startedAt.keys()) {
    if (!ids.has(id)) {
      startedAt.delete(id);
    }
  }
  for (const id of made.keys()) {
    if (!ids.has(id)) {
      made.delete(id);
    }
  }
  for (const call of answer) {
    if (!startedAt.has(call.tool_call_id)) {
      startedAt.set(call.tool_call_id, now - Math.max(0, call.duration_ms));
    }
  }
  const active =
    state.activity.kind === 'responding' ||
    state.activity.kind === 'working' ||
    turns.some((turn) => turn.done !== true);
  if (!active) {
    return [];
  }
  const calls = answer.map((from) => {
    const known = made.get(from.tool_call_id);
    if (known?.from === from) {
      return known.call;
    }
    const call = socketCallOf(from, startedAt.get(from.tool_call_id) ?? now);
    made.set(from.tool_call_id, { from, call });
    return call;
  });
  const talking = turns.some((turn) => turn.text.trim() !== '');
  // A failure stays: it says what went wrong, and a call screen has no reply to show it on later.
  return talking
    ? calls.filter(
        (call) => !isFinished(call.status) || call.status === 'failed',
      )
    : calls;
}

/** A call as the session's socket last reported it, titled by what it is doing. */
function socketCallOf(state: ToolCall, startedAt: number): AIToolCall {
  const status: AIToolCallStatus = SOCKET_STATUS[state.status] ?? state.status;
  const finished = isFinished(status);
  const base = nonBlank(state.display_title) ?? humanized(state.tool);
  // What whoever runs it last said, then the router's own progress; nothing once it ended.
  const progress = finished
    ? undefined
    : (nonBlank(state.summary) ?? nonBlank(state.progress));
  let detail: string | undefined;
  if (
    (status === 'failed' || status === 'cancelled') &&
    nonBlank(state.error)
  ) {
    detail = state.error;
  } else if (progress && progress !== base) {
    detail = base;
  }
  return Object.freeze({
    id: state.tool_call_id,
    name: state.tool,
    title: progress ?? base,
    status,
    detail,
    startedAt,
    durationMs:
      state.duration_ms > 0 || finished ? state.duration_ms : undefined,
    executor: 'server',
    approval: undefined,
    authorization: undefined,
  });
}

/** A call's status on the session's socket, as a reply's step says it. */
const SOCKET_STATUS: Partial<Record<string, AIToolCallStatus>> = {
  in_progress: 'running',
  waiting: 'awaiting_approval',
  success: 'completed',
  failed: 'failed',
  cancelled: 'cancelled',
};
