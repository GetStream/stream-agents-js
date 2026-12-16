import type { AgentActivity } from '../agent-chat/types.js';
import type { AgentTransportActivity } from './types.js';

/** The ids of the states Stream Chat's AI indicator reports, which the AI components read. */
export const AGENT_ACTIVITY_STATES = {
  thinking: 'AI_STATE_THINKING',
  checkingExternalSources: 'AI_STATE_EXTERNAL_SOURCES',
  error: 'AI_STATE_ERROR',
} as const;

export function transportActivity(
  activity: AgentActivity | undefined,
  workingText: (skills: readonly string[]) => string | undefined,
  failedText: ((context: string) => string | undefined) | undefined,
): AgentTransportActivity | undefined {
  switch (activity?.kind) {
    case 'thinking':
      return { state: AGENT_ACTIVITY_STATES.thinking };
    case 'working':
      return withText(
        AGENT_ACTIVITY_STATES.checkingExternalSources,
        workingText(activity.skills),
      );
    case 'failed':
      return withText(
        AGENT_ACTIVITY_STATES.error,
        failedText?.(activity.context),
      );
    default:
      return undefined;
  }
}

function withText(
  state: string,
  text: string | undefined,
): AgentTransportActivity {
  return text ? { state, text } : { state };
}
