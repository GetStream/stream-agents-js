/**
 * Voice on React Native without Stream Video: an audio-only call client of this package's own,
 * on the audio-only WebRTC build. Opted into by importing it:
 *
 * ```ts
 * import { VoiceSession } from "@stream-io/stream-agents/voice";
 * ```
 *
 * Web apps, and React Native apps that also use Stream Video, stay on
 * `@stream-io/stream-agents/video`. `VoiceSession` and `VoiceState` here are that entry's,
 * less the Stream Video client: the call is audio only, and the camera stays on the device.
 *
 * Importing it plugs in the call client; `registerMediaPlatform` hands it the platform, which
 * `@stream-io/stream-agents-react-native` does as it loads.
 */

import { plugCallClient } from './voice-call/register.js';

plugCallClient();

export { registerMediaPlatform } from './voice-call/register.js';

export type {
  DeviceState,
  MediaCamera,
  MediaCameraFrame,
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
export { VoiceSession } from './voice-call/session.js';
export { VoiceState } from './voice-call/state.js';
export type { VoiceStatePreviewOptions } from './voice-call/preview.js';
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
