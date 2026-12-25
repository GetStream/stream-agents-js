import { StateStore } from '@stream-io/state-store';
import {
  browserCamera,
  ConfigurationError,
  type Session,
  type SessionCameraState,
} from '@stream-io/stream-agents';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { SessionCameraPreview, useSessionCamera } from '../src/index.js';
import { byLabel, click, render } from './render.js';

/** A session whose camera only records what it is told, as the core's would turn on and off. */
const fakeSession = (refuse?: unknown) => {
  const told: boolean[] = [];
  const state = new StateStore<SessionCameraState>({
    isCameraEnabled: false,
    isCameraStarting: false,
    failure: undefined,
  });
  const camera = {
    state,
    setCameraEnabled: async (enabled: boolean) => {
      told.push(enabled);
      if (enabled && refuse) {
        state.next({
          isCameraEnabled: false,
          isCameraStarting: false,
          failure: refuse as never,
        });
        throw refuse;
      }
      state.next({
        isCameraEnabled: enabled,
        isCameraStarting: false,
        failure: undefined,
      });
    },
  };
  return { session: { camera } as unknown as Session, told, state };
};

const CameraButton = ({ session }: { readonly session: Session }) => {
  const { failure, isCameraEnabled, setCameraEnabled } =
    useSessionCamera(session);
  return (
    <>
      <button
        aria-label="Camera"
        aria-pressed={isCameraEnabled}
        onClick={() => setCameraEnabled(!isCameraEnabled)}
        type="button"
      />
      {failure && <p role="alert">{failure.message}</p>}
    </>
  );
};

describe('useSessionCamera', () => {
  it("turns the session's camera on and off and follows it", async () => {
    const { session, told } = fakeSession();
    const { container } = render(<CameraButton session={session} />);

    await act(async () => click(byLabel(container, 'Camera')));
    expect(byLabel(container, 'Camera').getAttribute('aria-pressed')).toBe(
      'true',
    );
    await act(async () => click(byLabel(container, 'Camera')));
    expect(told).toEqual([true, false]);
    expect(byLabel(container, 'Camera').getAttribute('aria-pressed')).toBe(
      'false',
    );
  });

  it('shows why the camera could not be turned on, without throwing', async () => {
    const { session } = fakeSession(
      new ConfigurationError('the camera was not allowed'),
    );
    const { container } = render(<CameraButton session={session} />);

    await act(async () => click(byLabel(container, 'Camera')));
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      'the camera was not allowed',
    );
  });
});

describe('SessionCameraPreview', () => {
  afterEach(() => {
    act(() =>
      browserCamera().preview.next({ stream: undefined, mirrored: false }),
    );
  });

  it("shows the page camera while the session's camera is on, and nothing otherwise", () => {
    const { session, state } = fakeSession();
    const stream = new MediaStream();
    browserCamera().preview.next({ stream, mirrored: true });
    const { container } = render(<SessionCameraPreview session={session} />);
    expect(container.querySelector('video')).toBeNull();

    act(() =>
      state.next({
        isCameraEnabled: true,
        isCameraStarting: false,
        failure: undefined,
      }),
    );
    const video = container.querySelector('video');
    expect(video?.srcObject).toBe(stream);
    expect(video?.className).toContain('--mirrored');

    act(() =>
      state.next({
        isCameraEnabled: false,
        isCameraStarting: false,
        failure: undefined,
      }),
    );
    expect(container.querySelector('video')).toBeNull();
  });
});
