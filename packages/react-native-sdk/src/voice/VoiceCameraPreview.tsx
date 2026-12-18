import type { StateStore } from '@stream-io/state-store';
import { useStateStore } from '@stream-io/stream-agents/react';
import type { VoiceSession, VoiceState } from '@stream-io/stream-agents/voice';
import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

import StreamAgentsCameraPreview from '../native-specs/StreamAgentsCameraPreviewNativeComponent';

export type VoiceCameraPreviewProps = {
  /** The call whose camera to show: a `VoiceState`, or the `VoiceSession` under it. */
  readonly voice: VoiceState | VoiceSession;
  readonly style?: StyleProp<ViewStyle> | undefined;
};

type Camera = { readonly isCameraEnabled: boolean };

const cameraOf = ({ isCameraEnabled }: Camera): Camera => ({ isCameraEnabled });

/**
 * What this device's camera shows while `voice` has it on: the picture the agent looks at when
 * it asks, drawn by the same capture session its frames come from. Draws nothing while the
 * camera is off. Fills its bounds, cropping the picture's edges rather than leaving bars; a
 * front lens is shown mirrored. The counterpart of Android's `VoiceCameraPreview`.
 *
 * ```tsx
 * <VoiceCameraPreview voice={voice} style={{ width: 120, height: 160 }} />
 * ```
 */
export const VoiceCameraPreview = ({
  style,
  voice,
}: VoiceCameraPreviewProps) => {
  // Either state is read, never written, here: both say whether the camera is on alike.
  const { isCameraEnabled } = useStateStore(
    voice.state as unknown as StateStore<Camera>,
    cameraOf,
  );
  if (!isCameraEnabled) {
    return null;
  }
  return (
    <StreamAgentsCameraPreview
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={style}
    />
  );
};
