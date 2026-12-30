/**
 * Voice with an agent, in the browser and on React Native, on this package's own audio-only call
 * client: no Stream Video SDK. Opted into by importing it:
 *
 * ```ts
 * import { VoiceSession } from "@stream-io/stream-agents/voice";
 * ```
 *
 * In a browser the call runs on the page's own WebRTC, and plays the agent through `<audio>`
 * elements of its own, as Stream Video does: nothing to render. On React Native,
 * `@stream-io/stream-agents-react-native` registers the platform as it loads, on the audio-only
 * WebRTC build or else the full one. The camera stays on the device: the agent looks through it
 * with `session.camera`, which sends it frames, not video.
 *
 * Importing it plugs in the call client; `registerMediaPlatform` hands it another platform.
 */

import { plugCallClient } from './voice-call/register.js';

plugCallClient();

export { registerMediaPlatform } from './voice-call/register.js';
export { type SdkName, setSdkInfo } from './call/client-details.js';

export type {
  AudioPlayback,
  AudioPlaybackContext,
  AudioPlaybackState,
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
// `AudioLevel` reads the Web Audio API: in a browser; React Native, which has none, reads the
// microphone's level through `MediaPlatform.localLevel` instead.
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
export type { VoiceChatPrompt } from './voice/chat-prompt.js';
export { VoiceMeter } from './voice/meter.js';
