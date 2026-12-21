import type { Session, SessionCameraState } from '@stream-io/stream-agents';
import { useStateStore } from '@stream-io/stream-agents/react';
import { useCallback } from 'react';

const cameraOf = ({ failure, isCameraEnabled }: SessionCameraState) => ({
  failure,
  isCameraEnabled,
});

/**
 * This device's camera for `session`'s agent to look through, in a text chat as on a call:
 * whether it is on, why turning it on last failed, and a setter. The agent's vision skill asks
 * what the camera showed when a question was put; the frames stay in the page until it does.
 * Turning it on asks for the camera permission, from a click.
 *
 * ```tsx
 * const { isCameraEnabled, setCameraEnabled } = useSessionCamera(session);
 * <button onClick={() => setCameraEnabled(!isCameraEnabled)}>Camera</button>
 * ```
 */
export const useSessionCamera = (session: Session) => {
  const { failure, isCameraEnabled } = useStateStore(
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
  return { failure, isCameraEnabled, setCameraEnabled };
};
