// Reads the device's network from `@react-native-community/netinfo` when the app has it, as the
// main entry does, for an app that imports only this one.
import './internal/network';
import * as voiceEntry from '@stream-io/stream-agents/voice';

import { reactNativeMediaPlatform } from './voice/platform';
import { resolveWebRTC } from './voice/webrtc';

// WebRTC's globals, from whichever package the app has, before the call client reads them.
resolveWebRTC();

// TODO(voice-wiring): import `registerMediaPlatform` directly once feat/voice-wiring, which adds
// it to `@stream-io/stream-agents/voice`, is merged in, and drop this shim.
type RegisterMediaPlatform = (platform: voiceEntry.MediaPlatform) => void;
const { registerMediaPlatform } = voiceEntry as unknown as {
  readonly registerMediaPlatform?: RegisterMediaPlatform;
};

// The calls of `@stream-io/stream-agents/voice` run on React Native wherever this entry is
// loaded, with nothing for the app to set up.
registerMediaPlatform?.(reactNativeMediaPlatform);

export { VoiceGlow, type VoiceGlowProps } from './voice/VoiceGlow';
export { VoiceWave, type VoiceWaveProps } from './voice/VoiceWave';
export type { VoiceVisualizationProps } from './voice/types';
export {
  DefaultVoiceViewFactory,
  VoiceView,
  type VoiceViewFactory,
  type VoiceViewProps,
} from './voice/VoiceView';
export {
  VoiceIndicator,
  type VoiceIndicatorProps,
} from './voice/VoiceIndicator';
export { VoiceCaptions, type VoiceCaptionsProps } from './voice/VoiceCaptions';
export { VoiceControls, type VoiceControlsProps } from './voice/VoiceControls';
export {
  VoiceToolApprovalCard,
  type VoiceToolApprovalCardProps,
} from './voice/VoiceToolApprovalCard';

// What this package hands on from the views' shared core.
export * from './shared/voice';
