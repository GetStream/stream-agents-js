// Reads the device's network from `@react-native-community/netinfo` when the app has it, as the
// main entry does, for an app that imports only this one.
import './internal/network';
import {
  registerMediaPlatform,
  setSdkInfo,
} from '@stream-io/stream-agents/voice';

import { reactNativeMediaPlatform } from './voice/platform';
import { resolveWebRTC } from './voice/webrtc';

// WebRTC's globals, from whichever package the app has, before the call client reads them.
resolveWebRTC();

// The calls of `@stream-io/stream-agents/voice` run on React Native wherever this entry is
// loaded, with nothing for the app to set up.
registerMediaPlatform(reactNativeMediaPlatform);
// The call servers count these calls as this SDK's, at this package's release, as stream-video-js's
// React Native SDK reports itself.
setSdkInfo({
  type: 'REACT_NATIVE',
  version: (require('../package.json') as { version: string }).version,
});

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
export {
  VoiceChatPromptView,
  type VoiceChatPromptViewProps,
} from './voice/VoiceChatPromptView';
export { VoiceTopBar, type VoiceTopBarProps } from './voice/VoiceTopBar';
export { VoiceCallBar, type VoiceCallBarProps } from './voice/VoiceCallBar';
export {
  useVoicePermission,
  type VoicePermission,
} from './voice/useVoicePermission';
export { VoiceControls, type VoiceControlsProps } from './voice/VoiceControls';
export {
  VoiceCameraPreview,
  type VoiceCameraPreviewProps,
} from './voice/VoiceCameraPreview';
export {
  VoiceToolApprovalCard,
  type VoiceToolApprovalCardProps,
} from './voice/VoiceToolApprovalCard';

// What this package hands on from the views' shared core.
export * from './shared/voice';
