import type { StreamAgents } from '../client/client.js';
import { ConfigurationError } from '../errors/index.js';

/** A person's answer to a connector call that waits for their approval. */
export interface ToolApprovalAnswer {
  /** The call's id: the id of its `ai_tool_call` step in the conversation. */
  readonly toolCallId: string;
  /** The command the reply answers: `support_runtime.command_id` on the reply's message. */
  readonly requestId: string;
  /** Whether the person allows the call. */
  readonly allowed: boolean;
  /** Shown on a declined call, such as "Not now". */
  readonly summary?: string;
}

/**
 * The conversations agents hold in a chat channel, reached by the channel alone, with no live
 * session: what a backend or a page that only reads the channel does with them.
 */
export class Conversations {
  private readonly client: StreamAgents;

  constructor(client: StreamAgents) {
    this.client = client;
  }

  /**
   * Allows or declines a connector call whose binding sets `require_approval`, which waits in
   * the `awaiting_approval` state on its `ai_tool_call` step in the channel `cid` (`type:id`).
   * The same as answering it on a live session with `session.decide`, for a caller that holds
   * none. The app's backend may answer any call; a person answers with their own token, and
   * only a call that waits for them in a channel they are a member of.
   *
   * A 403 `RouterError` says the call waits for somebody else. A 409 says no call waits for
   * this answer: it was answered or stopped already, or the caller is not a member of the
   * channel.
   *
   * ```ts
   * await api.conversations.answerToolApproval("messaging:support-42", {
   *   toolCallId, requestId, allowed: false, summary: "Not now",
   * });
   * ```
   */
  async answerToolApproval(
    cid: string,
    answer: ToolApprovalAnswer,
  ): Promise<void> {
    if (!cid) {
      throw new ConfigurationError(
        'answering a tool approval needs the conversation channel',
      );
    }
    if (!answer.toolCallId || !answer.requestId) {
      throw new ConfigurationError(
        'answering a tool approval needs the call id and the request id',
      );
    }
    await this.client.post('/v1/agents/conversations/{cid}/tool_approvals', {
      path: { cid },
      body: {
        tool_call_id: answer.toolCallId,
        request_id: answer.requestId,
        allowed: answer.allowed,
        ...(answer.summary ? { summary: answer.summary } : {}),
      },
    });
  }
}
