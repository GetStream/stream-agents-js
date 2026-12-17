/**
 * Voice on React Native without Stream Video: an audio-only call client of this package's own,
 * on the audio-only WebRTC build. Opted into by importing it:
 *
 * ```ts
 * import { VoiceSession } from "@stream-io/stream-agents/voice";
 * ```
 *
 * Web apps, and React Native apps that also use Stream Video, stay on
 * `@stream-io/stream-agents/video`.
 *
 * Wave 0 skeleton: the types the streams build against. `VoiceSession` and `VoiceState` land
 * with S6.
 */

export type {
  DeviceState,
  MediaPlatform,
  PlatformDetails,
} from './call/media-platform.js';
export type {
  VoiceCall,
  VoiceCallCredentials,
  VoiceCallOptions,
  VoiceCallState,
  VoiceCallingState,
  VoiceParticipant,
} from './call/types.js';
export type {
  VoiceSessionState,
  VoiceStateValue,
  VoiceStatus,
  VoiceToolApproval,
  VoiceTrouble,
} from './voice-call/types.js';
// `AudioLevel` reads the Web Audio API, which React Native does not have: the microphone's
// level comes from `MediaPlatform.localLevel` instead.
export { levelFromRms, rootMeanSquare } from './voice/audio-level.js';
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
