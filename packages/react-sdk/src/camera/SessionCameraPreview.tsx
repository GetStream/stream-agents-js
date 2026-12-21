import {
  browserCamera,
  type Session,
  type SessionCameraState,
} from '@stream-io/stream-agents';
import { useStateStore } from '@stream-io/stream-agents/react';
import type { CSSProperties } from 'react';

import { CameraVideo } from './CameraVideo.js';

export type SessionCameraPreviewProps = {
  /** The session whose camera to show: `session.camera`. */
  readonly session: Session;
  readonly className?: string | undefined;
  readonly style?: CSSProperties | undefined;
};

const cameraOf = ({ isCameraEnabled }: SessionCameraState) => ({
  isCameraEnabled,
});

/**
 * What this device's camera shows while `session.camera` is on: the picture the agent looks at
 * when it asks. Draws nothing while the camera is off. Fills its bounds, cropping the picture's
 * edges rather than leaving bars; a camera facing the person is shown mirrored.
 *
 * ```tsx
 * <SessionCameraPreview session={session} style={{ width: 120, height: 160 }} />
 * ```
 */
export const SessionCameraPreview = ({
  className,
  session,
  style,
}: SessionCameraPreviewProps) => {
  const { isCameraEnabled } = useStateStore(session.camera.state, cameraOf);
  if (!isCameraEnabled) {
    return null;
  }
  return (
    <CameraVideo camera={browserCamera()} className={className} style={style} />
  );
};
