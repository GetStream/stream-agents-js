/**
 * The written conversation: `AgentChat`, `AgentSessionState` and what they hand over.
 *
 * ```ts
 * import { AgentSessionState } from "@stream-io/stream-agents/chat";
 * ```
 *
 * The conversation is read through this package's own Stream Chat client, unless the app
 * handed its stream-chat 10 client over with `client.use({ chat })`.
 */

export { LiveUI } from './live-ui.js';
export {
  AgentSessionState,
  type AIMessage,
  type AIToolApproval,
  type AIToolAuthorization,
  type AIToolCall,
  type AIToolCallStatus,
  type AgentSessionPreviewOptions,
  type AgentSessionStateOptions,
  type AgentSessionStateValue,
  previewMessage,
  type CreateAgentSession,
  type AgentSessionResponseOptions,
  type MessageAttachment,
  type MessageBranch,
  type MessagePart,
  type AIMessageRating,
  type MessageRating,
  type MessageRole,
  type OtherPart,
  type ReasoningPart,
  type SessionConnectionState,
  type SourcePart,
  type TextPart,
  type ThinkingStatus,
  type ToolPart,
  type UIPart,
} from './agent-session-state.js';
export {
  AgentChat,
  type AgentActivity,
  type AgentChatFailure,
  type AgentChatMessage,
  type AgentChatOptions,
  type AgentChatSendOptions,
  type AgentChatState,
  type OpenAgentSession,
  type ReasoningText,
} from './agent-chat.js';
export {
  AGENT_ACTIVITY_STATES,
  agentChatTransport,
  type AgentChatTransportOptions,
  type AgentTransport,
  type AgentTransportActivity,
  type AgentTransportFeed,
  type AgentTransportRequest,
} from './agent-chat-transport.js';
export {
  AgentBranchError,
  ConversationClosedError,
  ToolCallNotShownError,
} from './errors/index.js';
