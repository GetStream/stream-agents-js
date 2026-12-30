/**
 * The JavaScript client for the Stream acceleration backend.
 *
 * Everything here runs in a browser and on a server. What only a server may do is not a
 * matter of which file it is in but of what it is authenticated as: a `Backend` holding an
 * API secret reaches every operation, and one holding a user's token reaches the
 * conversations that user owns and nothing about how an agent is configured.
 *
 * Reading an agent directory needs a filesystem, so `loadFolder` lives in
 * `@stream-io/stream-agents/node`.
 */

export { Backend } from './backend/backend.js';
export {
  DEFAULT_URL,
  type BackendOptions,
  type StreamCredentials,
  type StreamUser,
  type TokenSource,
  type WebSocketConstructor,
  type WebSocketLike,
} from './backend/options.js';
export { VERSION } from './backend/client-info.js';
export { type UserTokenOptions, type VerifiedToken } from './backend/tokens.js';

export { StreamAgents, type StreamAgentsOptions } from './client/client.js';
export {
  type Method,
  type PathsWith,
  type RequestOptions,
  type Result,
  type Schemas,
} from './client/client.js';

export {
  agentsLoggerSystem,
  LogLevelEnum,
  type AgentsLoggerScope,
  type ConfigureLoggersOptions,
  type LogLevel,
  type Sink,
} from './logger.js';

export { AgentHandle } from './resources/handle.js';

export type { AgentHistoryList } from './agent-history/list.js';
export { AgentHistoryState } from './agent-history/state.js';
export {
  type AgentHistoryFilter,
  type AgentHistoryItem,
  type AgentHistoryListOptions,
  type AgentHistoryListValue,
  type AgentHistoryStateOptions,
  type AgentHistoryStateValue,
} from './agent-history/types.js';

export {
  Connections,
  type Authorization,
  type AuthorizationOptions,
  type Connection,
  type ConnectionFilter,
  type ConnectionOptions,
  type ConnectionUser,
} from './resources/connections.js';

export {
  ApiKeyCredentials,
  BearerToken,
  ClientCredentials,
  type ConnectionCredentialValues,
} from './resources/connection-credentials.js';

export {
  Conversations,
  type ToolApprovalAnswer,
} from './resources/conversations.js';

export { Memories } from './resources/memories.js';

export {
  SimulationRuns,
  Simulations,
  type SimulationRunQuery,
} from './resources/simulations.js';
export {
  ScheduledTasks,
  type ScheduledTaskQuery,
} from './resources/scheduled-tasks.js';
export { Router, type RouterOptions } from './resources/router.js';

export { SpendLimits } from './resources/spend-limits/spend-limits.js';
export {
  type GrantFilter,
  type GrantSpec,
  type LimitFilter,
  type LimitInterval,
  type LimitLevel,
  type LimitReset,
  type LimitSpec,
  type LimitSubject,
  type LimitTarget,
  type SubjectIds,
} from './resources/spend-limits/types.js';
export {
  Teams,
  type TeamLimit,
  type TeamLimitTarget,
} from './resources/teams.js';
export {
  OutboundCall,
  Phone,
  PhoneCall,
  PhoneCalls,
  type BuyNumber,
  type NumberSearch,
  type PlaceCallOptions,
  type Voicemail,
} from './resources/phone.js';
export { USD, type Amount } from './resources/usd.js';

export { Sessions } from './resources/sessions/sessions.js';
export {
  type CreateSessionOptions,
  type SessionFilter,
  type SessionQuery,
  type SessionSearch,
  type SessionSort,
  type SessionSortField,
  type SessionSpec,
} from './resources/sessions/types.js';

export { AgentResponse } from './session/responses/agent-response.js';
export { Items } from './session/responses/items.js';
export { Responses } from './session/responses/responses.js';
export {
  type AudioSource,
  type BranchResponseOptions,
  type Branching,
  type CreateResponseOptions,
  type FileSource,
  type ImageSource,
  type ResponseRef,
  type UIAction,
} from './session/responses/types.js';
export type { FinalResponse, WaitOptions } from './session/live-response.js';

export {
  branchErrorOf,
  supportBranchOf,
  type BranchErrorCode,
  type SupportBranch,
} from './chat/branches/marks.js';
export { type RewoundTo } from './chat/branches/rewinds.js';

export { browserStore } from './resources/guests/stores.js';
export {
  claimGuestUser,
  forgetGuest,
  guestUser,
} from './resources/guests/guests.js';
export {
  type Guest,
  type GuestStore,
  type GuestUserOptions,
} from './resources/guests/types.js';

export {
  CallFailedError,
  CallNotHeldError,
  ConfigurationError,
  EventsOverrunError,
  HostingRefusedError,
  NoCallError,
  NoFrames,
  RouterError,
  SocketClosedError,
  SocketSilentError,
  StreamAgentsError,
  ToolApprovalIgnoredError,
  ToolCallNotYoursError,
  UnnamedTurnError,
  type RouterErrorType,
} from './errors/index.js';

export { Socket, type Frame, type Message } from './socket/socket.js';
export { flag, text } from './socket/fields.js';

export { ToolCallContext } from './tools/context.js';
export { ToolOutput, type ToolOutputPart } from './tools/output.js';
export { Tools } from './tools/tools.js';
export {
  type ParameterSchema,
  type StandardIssue,
  type StandardToolSchema,
  type Tool,
  type ToolApproval,
  type ToolCallFields,
  type ToolCallUpdate,
  type ToolConversation,
  type ToolLine,
  type ToolUser,
  type ToolsOptions,
} from './tools/types.js';
export {
  type AskedQuestion,
  openQuestion,
  type UserAnswer,
  type UserQuestion,
  type UserQuestionKind,
  UserQuestions,
  type UserQuestionsValue,
} from './tools/cards/user-questions.js';
export {
  type PlanItem,
  type PlanItemStatus,
  type TaskPlan,
  TaskPlans,
  type TaskPlansValue,
} from './tools/cards/task-plans.js';

export { LiveReasoning } from './session/reasoning.js';
export { compileUIPrompt, uiPascalName } from './ui/prompt.js';
export { validateOpenUIProgram } from './ui/openui-validate.js';
export {
  type UIBlueprint,
  type UIDeclaration,
  type UIPortableComponent,
} from './ui/types.js';

export {
  type ConnectionState,
  type ReconnectOptions,
  type Resumption,
} from './socket/reconnect.js';
export { network } from './socket/network.js';
export type {
  ForegroundReporter,
  NetworkMonitor,
  NetworkState,
  NetworkStatusReporter,
} from '@stream-io/ws';
export {
  toolCallTitle,
  turnToolCalls,
  type ToolCallStatus,
} from './session/tool-calls.js';
export { mergeOpenUIStatements } from './ui/openui-program.js';
export {
  type ReasoningStep,
  type ToolCallStep,
  type TranscriptCaptureStatus,
  type TranscriptFinality,
  type Turn,
  type TurnStep,
  type TurnUI,
} from './session/conversation.js';
export { isLive } from './session/fold/is-live.js';
export type {
  AgentFailure,
  ClientState,
  DispatchState,
  SessionActivity,
  SessionState,
  ToolCall,
} from './session/state-types.js';

export { CameraFrames, type CameraFrame } from './voice/camera-frames.js';
export {
  SessionCamera,
  type SessionCameraState,
} from './camera/session-camera.js';
export {
  type BrowserCamera,
  type BrowserCameraPreview,
  browserCamera,
} from './camera/browser-camera.js';
export { cameraError } from './camera/camera-error.js';

export type { ChatChannel } from './chat/connection/channel.js';
export type { ChatChannelState, ChatMessage } from './chat/connection/types.js';
export type { ChatClient, StreamClients } from './stream/types.js';

export { Session } from './session/session.js';
export { Voice } from './session/voice.js';
export {
  connectorScopeRequiredOf,
  type ConnectorScopeRequired,
} from './session/connector-scope.js';
export type { ConsentConfirmation, ConsentStatus } from './session/consent.js';
export {
  type ForkOptions,
  type Participant,
  type AttachOptions,
  type ResumeOptions,
  type SessionChat,
  type SessionEvent,
  type SessionOptions,
  type ToolApprovalRequest,
  type ToolDecision,
} from './session/types.js';

export { Speech } from './voice/speech/speech.js';
export {
  type HeardSpeech,
  type SpeechOptions,
  type SpeechSnapshot,
} from './voice/speech/types.js';

export { Agent } from './agent/agent.js';
export { daytona, type Sandbox } from './agent/sandbox.js';
export { userIdOf } from './agent/user-id.js';
export {
  type AgentOptions,
  type CallOptions,
  type ChatOptions,
  type ConnectorDeclaration,
  type Declaration,
  type Folder,
  type Harness,
  type Pipeline,
  type Skill,
  type StartCallOptions,
  type SyncStamp,
  type WaitForCallOptions,
} from './agent/types.js';

export {
  DEFAULT_CALL_TYPE,
  DEFAULT_MONITOR_URL,
  Edge,
  type Call,
  type EdgeOptions,
  type User,
} from './agent/edge.js';

export type {
  InboundCall,
  InboundImage,
  InboundMessage,
} from './agent/inbound.js';

export { Dispatch } from './agent/dispatch/dispatch.js';
export {
  type CallHandler,
  type DispatchOptions,
  type HostOptions,
  type MessageHandler,
} from './agent/dispatch/types.js';
