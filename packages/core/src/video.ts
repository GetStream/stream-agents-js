/**
 * Stream Video for `session.video()` and `VoiceSession`, opted into by importing this once:
 *
 * ```ts
 * import { VoiceSession } from "@stream-io/stream-agents/video";
 * ```
 *
 * Its own entry point so `@stream-io/video-client` is resolved only for an app that asked for it.
 */

import { StreamVideoClient } from '@stream-io/video-client';

import { registerVideo } from './stream/video-registry.js';

registerVideo(StreamVideoClient);

export {
  VoiceSession,
  type VoiceSessionState,
  type VoiceStatus,
} from './voice/session.js';
export { VoiceState } from './voice/state.js';
export {
  type VoiceStatePreviewOptions,
  type VoiceStateValue,
  type VoiceToolApproval,
  type VoiceTrouble,
} from './voice/state-types.js';
export {
  AudioLevel,
  levelFromRms,
  rootMeanSquare,
} from './voice/audio-level.js';
export {
  type OnCallPhase,
  type VoicePhase,
  VoicePresence,
  samePhase,
} from './voice/presence.js';
export {
  type VoiceCaption,
  VoiceCaptionTracker,
  sentenceIn,
} from './voice/captions.js';
export { VoiceMeter } from './voice/meter.js';
