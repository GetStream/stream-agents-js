import { browserCamera } from '@stream-io/stream-agents';
import { useStateStore } from '@stream-io/stream-agents/react';
import type { VoiceSession, VoiceState } from '@stream-io/stream-agents/voice';
import type { CSSProperties } from 'react';

import { CameraVideo } from '../camera/CameraVideo.js';

export type VoiceCameraPreviewProps = {
  /** The call whose camera to show: a `VoiceState`, or the `VoiceSession` under it. */
  readonly voice: VoiceState | VoiceSession;
  readonly className?: string | undefined;
  readonly style?: CSSProperties | undefined;
};

const cameraOf = ({
  isCameraEnabled,
}: {
  readonly isCameraEnabled: boolean;
}) => ({
  isCameraEnabled,
});

/**
 * What this device's camera shows while `voice` has it on: the picture the agent looks at when
 * it asks, from the same stream its frames are drawn from. Draws nothing while the camera is
 * off. Fills its bounds, cropping the picture's edges rather than leaving bars; a camera facing
 * the person is shown mirrored. The counterpart of React Native's `VoiceCameraPreview`.
 *
 * ```tsx
 * <VoiceCameraPreview voice={voice} style={{ width: 120, height: 160 }} />
 * ```
 */
export const VoiceCameraPreview = ({
  className,
  style,
  voice,
}: VoiceCameraPreviewProps) => {
  // Either state is read, never written, here: both say whether the camera is on alike.
  const { isCameraEnabled } = useStateStore(
    voice.state as unknown as VoiceState['state'],
    cameraOf,
  );
  if (!isCameraEnabled) {
    return null;
  }
  return (
    <CameraVideo camera={browserCamera()} className={className} style={style} />
  );
};
