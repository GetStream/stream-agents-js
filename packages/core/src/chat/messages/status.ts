import type {
  AIToolCallStatus,
  ThinkingStatus,
} from '../../agent-session/types.js';
import { messageField } from '../message-field.js';
import { stringOf } from '../../internal/guards.js';
import type { MessageReading } from './types.js';

/** The statuses a call ends in. */
const FINISHED: ReadonlySet<string> = new Set([
  'completed',
  'failed',
  'cancelled',
]);

/** Whether a call is over, one way or another. One in a status this SDK does not know is not. */
export function isFinished(status: AIToolCallStatus): boolean {
  return FINISHED.has(status);
}

/** Whether the agent is on the latest question: thinking about it, or writing its reply. */
export function isAnswering(status: ThinkingStatus): boolean {
  return status.kind === 'thinking' || status.kind === 'streaming';
}

/** Whether a call waits for the person to allow it or to sign in. */
export function waitsForPerson(status: AIToolCallStatus): boolean {
  return status === 'awaiting_approval' || status === 'awaiting_authorization';
}

/**
 * Whether the agent wrote `message`, `agentId`: a reply the router wrote, rather than a message
 * somebody else in the channel posted, which can carry a step under a real call's id.
 */
export function writtenByAgent(
  message: object,
  agentId: string | undefined,
): boolean {
  if (!agentId) {
    return false;
  }
  const author = messageField(message, 'user') as { id?: unknown } | undefined;
  return author?.id === agentId;
}

/** Whether `message` is a reply the agent spoke on a call, which the router writes as the user it joined as. */
export function spokenByAgent(
  message: object,
  reading: MessageReading,
): boolean {
  const voiceAgentId = reading.voiceAgentId;
  if (
    !voiceAgentId ||
    voiceAgentId === reading.person ||
    messageField(message, 'source') !== 'agent'
  ) {
    return false;
  }
  const author = messageField(message, 'user') as { id?: unknown } | undefined;
  return author?.id === voiceAgentId;
}

/**
 * Whether the call a step of `message` shows is for `person` to answer here: the agent wrote the
 * message, or the session's own socket carried it, and the step waits for them or names nobody.
 * Anybody in the channel can post a step under a real call's id, with arguments, or a page to
 * sign in at, of their choosing.
 */
export function asksPerson(
  message: object,
  step: object,
  reading: MessageReading,
): boolean {
  if (!reading.isTurn && !writtenByAgent(message, reading.agentId)) {
    return false;
  }
  const target = stringOf(messageField(step, 'target_user_id'));
  return target === undefined || target === reading.person;
}
