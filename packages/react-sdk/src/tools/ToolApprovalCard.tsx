import type { AIToolApproval } from '@stream-io/stream-agents/chat';

import { ApprovalCard } from './ApprovalCard.js';

export type ToolApprovalCardProps = {
  readonly approval: AIToolApproval;
  /** Called with the person's answer. */
  readonly onDecide: (allowed: boolean) => void;
  readonly className?: string | undefined;
};

/**
 * Asks the person a tool call's question, such as "Share your location?", with the agent's reason,
 * what allowing it shares and what the call will send (`arguments`), and an Allow and a Don't Allow
 * button. The buttons wait while the
 * answer is on its way (`isSending`), and one that could not be sent (`failed`) can be given again.
 */
export const ToolApprovalCard = (props: ToolApprovalCardProps) => (
  <ApprovalCard {...props} layout="chat" />
);
