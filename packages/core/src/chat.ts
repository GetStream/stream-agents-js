/**
 * The written conversation: `AgentChat`, `AgentSessionState` and what they hand over.
 *
 * ```ts
 * import { AgentSessionState } from "@stream-io/stream-agents/chat";
 * ```
 *
 * The conversation is read through this package's own Stream Chat client, unless the app
 * handed its stream-chat 9 or 10 client over with `client.use({ chat })`.
 */

export { LiveUI } from './chat/live-ui.js';
export { AgentSessionState } from './agent-session/state.js';
export {
  type AIMessage,
  type AIToolApproval,
  type AIToolAuthorization,
  type AIToolCall,
  type AIToolCallStatus,
  type AgentSessionPreviewOptions,
  type AgentSessionStateOptions,
  type AgentSessionStateValue,
  type CreateAgentSession,
  type AgentSessionResponseOptions,
  type MessageAttachment,
  type MessageBranch,
  type MessagePart,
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
  type VoiceCallOutcome,
  type VoiceCallRecord,
  type VoiceCallsValue,
} from './agent-session/types.js';
export { previewMessage } from './agent-session/preview.js';
export {
  AgentChat,
  type AgentChatFailure,
  type AgentChatState,
  type ReasoningText,
} from './chat/agent-chat/agent-chat.js';
export {
  type AgentActivity,
  type AgentChatMessage,
  type AgentChatOptions,
  type AgentChatSendOptions,
  type OpenAgentSession,
} from './chat/agent-chat/types.js';
export { AGENT_ACTIVITY_STATES } from './chat/transport/activity.js';
export { agentChatTransport } from './chat/transport/transport.js';
export {
  type AgentChatTransportOptions,
  type AgentTransport,
  type AgentTransportActivity,
  type AgentTransportFeed,
  type AgentTransportRequest,
} from './chat/transport/types.js';
export {
  AgentBranchError,
  ConversationClosedError,
  ToolApprovalIgnoredError,
  ToolCallNotShownError,
} from './errors/index.js';
