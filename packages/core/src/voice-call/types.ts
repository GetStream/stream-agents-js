// The shapes `@stream-io/stream-agents/voice` hands out, over this package's own audio-only call
// client. The transport-free parts (`VoicePhase`, `VoiceCaption`) are shared with `../voice/*`.

import type { AIToolCall } from '../agent-session/types.js';
import type { StreamAgentsError } from '../errors/index.js';
import type { AgentFailure } from '../session/state-types.js';
import type { ToolApprovalRequest } from '../session/types.js';
import type { VoiceCaption } from '../voice/captions.js';
import type { VoiceChatPrompt } from '../voice/chat-prompt.js';
import type { VoicePhase } from '../voice/presence.js';
import type { VoiceCall } from '../call/types.js';

/** What the agent is doing, as a voice visualization shows it. */
export type VoiceStatus =
  'connecting' | 'idle' | 'listening' | 'thinking' | 'speaking';

/** A call with an agent, as one value: `voice.state`. */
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
   * Whether the browser's autoplay policy keeps the agent from being heard: `resumeAudio()`
   * from a tap plays it, and so does any click, tap or key press on the page. Always false on
   * React Native.
   */
  readonly isAudioBlocked: boolean;
  /**
   * The output device the call plays on, as `setAudioOutput` picked it; undefined for the
   * default. Kept from one call to the next.
   */
  readonly audioOutput: string | undefined;
  /**
   * Why joining, the microphone or the camera failed, or why the session ended under the call.
   */
  readonly failure: StreamAgentsError | undefined;
};

/** What went wrong on a call, for a screen to say. */
export type VoiceTrouble =
  | { readonly kind: 'call'; readonly failure: StreamAgentsError }
  | { readonly kind: 'agent'; readonly failure: AgentFailure };

/** A tool's question waiting for the person, and how their answer is getting on. */
export type VoiceToolApproval = {
  readonly request: ToolApprovalRequest;
  readonly isSending: boolean;
  readonly failed: boolean;
};

/** A call with an agent as a screen shows it, as one value. */
export type VoiceStateValue = {
  readonly phase: VoicePhase;
  readonly isActive: boolean;
  readonly canStart: boolean;
  readonly isMuted: boolean;
  readonly isCallJoined: boolean;
  /** When this device joined the call, in milliseconds since the epoch: what its length counts from. */
  readonly joinedAt: number | undefined;
  /** Whether this device's camera is on, for the agent to look through. */
  readonly isCameraEnabled: boolean;
  /** Whether the camera is coming on, such as while the person answers the permission prompt. */
  readonly isCameraStarting: boolean;
  /**
   * Whether the browser's autoplay policy keeps the agent from being heard: show a "Tap to hear
   * the agent" button that calls `resumeAudio()`. Always false on React Native.
   */
  readonly isAudioBlocked: boolean;
  /** The output device the call plays on, as `setAudioOutput` picked it; undefined for the default. */
  readonly audioOutput: string | undefined;
  /**
   * The call this device is on. Nothing to bind for playback: the call plays itself, through
   * WebRTC on React Native and through `<audio>` elements of its own in a browser.
   */
  readonly call: VoiceCall | undefined;
  readonly caption: VoiceCaption | undefined;
  readonly pendingApproval: VoiceToolApproval | undefined;
  /**
   * What the agent put in the chat on this call that waits for the person, such as a choice:
   * until they answer, by voice or in the chat, or the chat is opened (`markChatSeen()`).
   */
  readonly waitingInChat: VoiceChatPrompt | undefined;
  readonly toolCalls: readonly AIToolCall[];
  readonly error: VoiceTrouble | undefined;
};
