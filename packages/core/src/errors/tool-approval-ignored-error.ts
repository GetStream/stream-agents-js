import { StreamAgentsError } from './stream-agents-error.js';

/**
 * What `AgentChat.decide` rejects with when the person's answer to a tool call did not reach the
 * call: the router answered `tool_approval_ignored`, as for an answer whose request or turn it
 * could not match to a waiting call, or the session's socket was away until the answer was
 * given up. Nothing was run here, and the call is not counted as answered, so the card can offer
 * to answer again; one the router then asks this session about is asked as any other.
 */
export class ToolApprovalIgnoredError extends StreamAgentsError {
  readonly toolCallId: string;
  /** Why: the router's own reason, as its `tool_approval_ignored` frame gave it, or this side's. */
  readonly reason: string;

  constructor(toolCallId: string, reason: string) {
    super(`The answer to the tool call ${toolCallId} was not taken: ${reason}`);
    this.name = 'ToolApprovalIgnoredError';
    this.toolCallId = toolCallId;
    this.reason = reason;
  }

  /** Answering again can work, such as once the router has asked this session about the call. */
  override get retryable(): boolean {
    return true;
  }
}
