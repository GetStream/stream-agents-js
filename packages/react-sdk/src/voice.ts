// A spoken conversation with an agent, over `VoiceState` from `@stream-io/stream-agents/voice`:
// the counterpart of iOS's StreamAgentsVoice views, on the core's own audio-only call client.

import { setSdkInfo } from '@stream-io/stream-agents/voice';

// Calls made from here say they come from the React SDK, and which version.
setSdkInfo({ type: 'REACT', version: __STREAM_AGENTS_REACT_VERSION__ });

export {
  DefaultVoiceViewFactory,
  VoiceView,
  type VoiceViewFactory,
  type VoiceViewProps,
} from './voice/VoiceView.js';
export {
  VoiceIndicator,
  type VoiceIndicatorProps,
} from './voice/VoiceIndicator.js';
export {
  VoiceCaptions,
  type VoiceCaptionsProps,
} from './voice/VoiceCaptions.js';
export { VoiceCallBar, type VoiceCallBarProps } from './voice/VoiceCallBar.js';
export {
  VoiceChatPromptView,
  type VoiceChatPromptViewProps,
} from './voice/VoiceChatPromptView.js';
export { VoiceTopBar, type VoiceTopBarProps } from './voice/VoiceTopBar.js';
export {
  VoiceControls,
  type VoiceControlsProps,
} from './voice/VoiceControls.js';
export {
  VoiceToolApprovalCard,
  type VoiceToolApprovalCardProps,
} from './voice/VoiceToolApprovalCard.js';
export { VoiceGlow, type VoiceGlowProps } from './voice/VoiceGlow.js';
export { VoiceWave, type VoiceWaveProps } from './voice/VoiceWave.js';
export type {
  VoiceGlowRendering,
  VoiceVisualizationProps,
} from './voice/types.js';
export { useAudioLevel } from './voice/useAudioLevel.js';
export {
  VoiceCameraPreview,
  type VoiceCameraPreviewProps,
} from './voice/VoiceCameraPreview.js';

// What this package hands on from the views' shared core.
export * from './shared/voice.js';
export {
  useVoicePermission,
  type VoicePermission,
  type VoicePermissionOptions,
} from './voice/useVoicePermission.js';
