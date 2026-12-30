import type { AIToolCall } from '../agent-session/types.js';
import type { VoiceCaption } from '../voice/captions.js';
import type { VoiceChatPrompt } from '../voice/chat-prompt.js';
import type { VoicePhase } from '../voice/presence.js';
import type { VoiceToolApproval, VoiceTrouble } from './types.js';

/** What a `VoiceState.preview` shows, and what it tells of what the person did. */
export type VoiceStatePreviewOptions = {
  readonly phase?: VoicePhase | undefined;
  readonly canStart?: boolean | undefined;
  readonly isMuted?: boolean | undefined;
  readonly isCallJoined?: boolean | undefined;
  /** When the call was joined: as the preview is made unless told otherwise, once `isCallJoined`. */
  readonly joinedAt?: number | undefined;
  readonly caption?: VoiceCaption | undefined;
  readonly pendingApproval?: VoiceToolApproval | undefined;
  readonly waitingInChat?: VoiceChatPrompt | undefined;
  readonly toolCalls?: readonly AIToolCall[] | undefined;
  readonly error?: VoiceTrouble | undefined;
  /** The level `audioLevel()` reads while somebody talks. 0.55 unless told otherwise. */
  readonly audioLevel?: number | undefined;
  readonly onStart?: (() => void) | undefined;
  readonly onHangUp?: (() => void) | undefined;
  readonly onDecideTool?:
    ((toolCallId: string, allowed: boolean) => void) | undefined;
};
