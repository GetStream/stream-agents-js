import type { Call } from '@stream-io/video-client';
import type { AIToolCall } from '../agent-session/types.js';
import type { StreamAgentsError } from '../errors/index.js';
import type { ToolApprovalRequest } from '../session/types.js';
import type { AgentFailure } from '../session/state-types.js';
import type { VoiceCaption } from './captions.js';
import type { VoicePhase } from './presence.js';

/**
 * What went wrong on a call, for a screen to say: the Kotlin SDK's `VoiceTrouble`.
 *
 * - `call`: joining, the microphone, or the session under the call failed, as one of this
 *   package's errors. The phase is `failed` when it took the call with it.
 * - `agent`: a part of the agent failed while the call stays up: its speech recognition,
 *   model or voice, named by `failure.context` (`stt`, `llm`, `sts`, `tts`). It clears once the
 *   agent hears, answers or speaks again.
 */
export type VoiceTrouble =
  | { readonly kind: 'call'; readonly failure: StreamAgentsError }
  | { readonly kind: 'agent'; readonly failure: AgentFailure };

/** A tool's question waiting for the person, and how their answer is getting on. */
export type VoiceToolApproval = {
  readonly request: ToolApprovalRequest;
  /** The answer is on its way. */
  readonly isSending: boolean;
  /** The answer could not be sent, and the question still waits. */
  readonly failed: boolean;
};

/** A call with an agent as a screen shows it, as one value: `voice.state`. */
export type VoiceStateValue = {
  /** Where the call is, and what the agent is doing on it. */
  readonly phase: VoicePhase;
  /** Whether the call is being joined or is on: the phase is neither `idle` nor `failed`. */
  readonly isActive: boolean;
  /**
   * Whether `start()` can join a call: false once this voice is closed, and for an
   * `AgentSessionState`'s voice once `end()` ended its session.
   */
  readonly canStart: boolean;
  /** Whether this device's microphone is off. */
  readonly isMuted: boolean;
  /** Whether this device is on the call. */
  readonly isCallJoined: boolean;
  /** Whether this device's camera is on, for the agent to look through. */
  readonly isCameraEnabled: boolean;
  /** The call this device is on, to play the agent: `<ParticipantsAudio />` or `bindAudioElement`. */
  readonly call: Call | undefined;
  /** What is being said, a sentence at a time. */
  readonly caption: VoiceCaption | undefined;
  /** The question a tool asks before its call runs, waiting for `decideTool`. */
  readonly pendingApproval: VoiceToolApproval | undefined;
  /**
   * The tool calls of the agent's answer on the call, as the chat shows them: all of them until the
   * agent starts to talk; then only those running, waiting on the person, or failed; none once the
   * answer is done.
   */
  readonly toolCalls: readonly AIToolCall[];
  /** What went wrong, or undefined. */
  readonly error: VoiceTrouble | undefined;
};

/** What a `VoiceState.preview` shows, and what it tells of what the person did. */
export type VoiceStatePreviewOptions = {
  readonly phase?: VoicePhase | undefined;
  readonly canStart?: boolean | undefined;
  readonly isMuted?: boolean | undefined;
  readonly isCallJoined?: boolean | undefined;
  readonly caption?: VoiceCaption | undefined;
  readonly pendingApproval?: VoiceToolApproval | undefined;
  readonly toolCalls?: readonly AIToolCall[] | undefined;
  readonly error?: VoiceTrouble | undefined;
  /** The level `audioLevel()` reads while somebody talks. 0.55 unless told otherwise. */
  readonly audioLevel?: number | undefined;
  readonly onStart?: (() => void) | undefined;
  readonly onHangUp?: (() => void) | undefined;
  readonly onDecideTool?:
    ((toolCallId: string, allowed: boolean) => void) | undefined;
};
