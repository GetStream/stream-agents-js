import { writtenByAgent } from '../messages/status.js';
import { messageField } from '../message-field.js';
import type { ToolDecision } from '../../session/types.js';
import type { SessionState } from '../../session/state-types.js';
import type { AgentActivity, AgentChatMessage } from './types.js';

/** The failures of a written conversation's reply. A call's speech failures are not these. */
const REPLY_FAILURES = new Set(['llm', '']);

export function activityOf(
  { failure, activity }: SessionState,
  since: number,
): AgentActivity | undefined {
  if (failure && failure.at > since && REPLY_FAILURES.has(failure.context)) {
    return { kind: 'failed', context: failure.context };
  }
  if (activity.kind === 'responding') {
    return { kind: 'thinking' };
  }
  if (activity.kind === 'working') {
    return { kind: 'working', skills: activity.skills };
  }
  return undefined;
}

export function sameActivity(
  a: AgentActivity | undefined,
  b: AgentActivity | undefined,
): boolean {
  if (a === undefined || b === undefined || a.kind !== b.kind) {
    return a === b;
  }
  if (a.kind === 'working' && b.kind === 'working') {
    return (
      a.skills.length === b.skills.length &&
      a.skills.every((skill, index) => skill === b.skills[index])
    );
  }
  if (a.kind === 'failed' && b.kind === 'failed') {
    return a.context === b.context;
  }
  return true;
}

/**
 * A tool call as a reply shows it waiting for the person: its `ai_tool_call` step, and the
 * request and turn the router wrote the reply for (`support_runtime`). Nothing when no loaded
 * message shows the call waiting, such as once it was answered.
 *
 * Only a message the agent wrote, `agentId`, is read, as the router reads a turn of the agent's
 * (`readsAsWritten`): a channel can hold other people, and a step one of them posted would run a
 * tool here with arguments they chose.
 */
export function callShown(
  messages: readonly AgentChatMessage[],
  id: string,
  agentId: string | undefined,
): Pick<ToolDecision, 'call'> {
  if (!agentId) {
    return {};
  }
  for (const message of messages) {
    if (!writtenByAgent(message, agentId)) {
      continue;
    }
    const attachments = messageField(message, 'attachments');
    // An attachment's own fields are under its `custom` in stream-chat 10, as a message's are.
    const step = (
      Array.isArray(attachments) ? (attachments as unknown[]) : []
    ).find(
      (part): part is object =>
        typeof part === 'object' &&
        part !== null &&
        messageField(part, 'type') === 'ai_tool_call' &&
        messageField(part, 'id') === id,
    );
    const name = step && messageField(step, 'name');
    if (
      !step ||
      typeof name !== 'string' ||
      messageField(step, 'status') !== 'awaiting_approval'
    ) {
      continue;
    }
    const runtime = messageField(message, 'support_runtime') as
      Record<string, unknown> | undefined;
    const requestId = runtime?.['command_id'];
    const turnId = runtime?.['turn_id'];
    // Kept as JSON on the step, and left off one too long to show.
    const args = messageField(step, 'arguments');
    const target = messageField(step, 'target_user_id');
    return {
      call: {
        name,
        ...(args === undefined
          ? {}
          : {
              arguments: typeof args === 'string' ? args : JSON.stringify(args),
            }),
        ...(typeof target === 'string' && target
          ? { targetUserId: target }
          : {}),
        ...(typeof requestId === 'string' && requestId ? { requestId } : {}),
        ...(typeof turnId === 'string' && turnId ? { turnId } : {}),
      },
    };
  }
  return {};
}
