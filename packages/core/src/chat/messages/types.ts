import type { AIToolCallStatus } from '../../agent-session/types.js';

/** What reading a message needs besides the message: who is in the conversation, and its thinking. */
export interface MessageReading {
  /** The agent's user id, who writes its replies. Empty when it is not known. */
  readonly agentId: string;
  /** The user the agent joins a call as, who writes its spoken replies. Empty when it is not known. */
  readonly voiceAgentId?: string;
  /** The person signed in here, whom a step's `target_user_id` names when it waits for them. */
  readonly person: string;
  /**
   * Whether the messages are an incognito session's turns, which its own socket carried rather
   * than a channel anybody in it can post to.
   */
  readonly isTurn: boolean;
  /** The whole of a round of a reply's thinking, from its live updates, or undefined. */
  reasoningText(messageId: string, stepId: string): string | undefined;
  /**
   * When call `id` began, on this device's clock, in milliseconds since the epoch: when it was
   * first seen, less how long it had run by then. Undefined for one first seen once it ended.
   */
  began(
    id: string,
    status: AIToolCallStatus,
    durationMs: number | undefined,
  ): number | undefined;
}
