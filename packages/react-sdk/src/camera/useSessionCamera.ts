import type { Session, SessionCameraState } from '@stream-io/stream-agents';
import { useStateStore } from '@stream-io/stream-agents/react';
import { useCallback } from 'react';

const cameraOf = ({
  failure,
  isCameraEnabled,
  isCameraStarting,
}: SessionCameraState) => ({ failure, isCameraEnabled, isCameraStarting });

/**
 * This device's camera for `session`'s agent to look through on a voice call: whether it is on or
 * coming on, why turning it on last failed, and a setter. The agent's vision skill asks what the
 * camera showed when a question was put; the frames stay in the page until it does. In a text
 * chat it asks for none. Turning it on asks for the camera permission, from a click.
 *
 * ```tsx
 * const { isCameraEnabled, setCameraEnabled } = useSessionCamera(session);
 * <button onClick={() => setCameraEnabled(!isCameraEnabled)}>Camera</button>
 * ```
 */
export const useSessionCamera = (session: Session) => {
  const { failure, isCameraEnabled, isCameraStarting } = useStateStore(
    session.camera.state,
    cameraOf,
  );
  const setCameraEnabled = useCallback(
    (enabled: boolean): void => {
      // A failure shows in `failure`.
      session.camera.setCameraEnabled(enabled).catch(() => undefined);
    },
    [session],
  );
  return { failure, isCameraEnabled, isCameraStarting, setCameraEnabled };
};
