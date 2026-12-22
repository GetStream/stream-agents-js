// The shapes `@stream-io/stream-agents/voice` hands out. They follow `./video`'s, with the slim
// `VoiceCall` in place of Stream Video's `Call`. They are written out here rather
// than derived from `../voice/*`, whose declarations import `@stream-io/video-client`, which an
// app on `./voice` does not have. The transport-free parts (`VoicePhase`, `VoiceCaption`) are
// shared.

import type { AIToolCall } from '../agent-session/types.js';
import type { StreamAgentsError } from '../errors/index.js';
import type { AgentFailure } from '../session/state-types.js';
import type { ToolApprovalRequest } from '../session/types.js';
import type { VoiceCaption } from '../voice/captions.js';
import type { VoicePhase } from '../voice/presence.js';
import type { VoiceCall } from '../call/types.js';

/** What the agent is doing, as a voice visualization shows it. Same as `./video`'s. */
export type VoiceStatus =
  'connecting' | 'idle' | 'listening' | 'thinking' | 'speaking';

/** A call with an agent, as one value: `voice.state`. `./video`'s, less the client. */
export type VoiceSessionState = {
  /** The call this device is on, once it has joined. */
  readonly call: VoiceCall | undefined;
  readonly status: VoiceStatus;
  /** Whether this device's microphone is off. */
  readonly isMuted: boolean;
  /** Whether this device's camera is on, for the agent to look through. */
  readonly isCameraEnabled: boolean;
  /** Whether the camera is coming on, such as while the person answers the permission prompt. */
  readonly isCameraStarting: boolean;
  /**
   * Why joining, the microphone or the camera failed, or why the session ended under the call.
   */
  readonly failure: StreamAgentsError | undefined;
};

/** What went wrong on a call, for a screen to say. Same as `./video`'s. */
export type VoiceTrouble =
  | { readonly kind: 'call'; readonly failure: StreamAgentsError }
  | { readonly kind: 'agent'; readonly failure: AgentFailure };

/** A tool's question waiting for the person, and how their answer is getting on. Same as `./video`'s. */
export type VoiceToolApproval = {
  readonly request: ToolApprovalRequest;
  readonly isSending: boolean;
  readonly failed: boolean;
};

/** A call with an agent as a screen shows it, as one value. `./video`'s, less the client. */
export type VoiceStateValue = {
  readonly phase: VoicePhase;
  readonly isActive: boolean;
  readonly canStart: boolean;
  readonly isMuted: boolean;
  readonly isCallJoined: boolean;
  /** Whether this device's camera is on, for the agent to look through. */
  readonly isCameraEnabled: boolean;
  /** Whether the camera is coming on, such as while the person answers the permission prompt. */
  readonly isCameraStarting: boolean;
  /** The call this device is on. Nothing to bind for playback: WebRTC plays it natively. */
  readonly call: VoiceCall | undefined;
  readonly caption: VoiceCaption | undefined;
  readonly pendingApproval: VoiceToolApproval | undefined;
  readonly toolCalls: readonly AIToolCall[];
  readonly error: VoiceTrouble | undefined;
};
