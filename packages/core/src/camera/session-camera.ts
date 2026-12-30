import { StateStore } from '@stream-io/state-store';

import type { MediaCamera } from '../call/media-platform.js';
import {
  callFailure,
  ConfigurationError,
  type StreamAgentsError,
} from '../errors/index.js';
import { publishChanged } from '../internal/state.js';
import { agentsLoggerSystem } from '../logger.js';
import { isLive } from '../session/fold/is-live.js';
import type { Session } from '../session/session.js';
import { CameraFrames } from '../voice/camera-frames.js';
import { pluggedVoiceCalls } from '../voice-call/calls.js';
import { browserCamera } from './browser-camera.js';

const logger = agentsLoggerSystem.getLogger('agents:session');

/** Whether the camera is on or coming on, and why turning it on last failed. */
export type SessionCameraState = {
  /** Whether this device's camera is on, for the agent to look through. */
  readonly isCameraEnabled: boolean;
  /** Whether the camera is coming on, such as while the person answers the permission prompt. */
  readonly isCameraStarting: boolean;
  /**
   * Why turning the camera on last failed: it still rejects, this is the same error kept for a
   * screen to show, and the next turn-on that works clears it. A camera that fails once on only
   * goes off, as on Android: `isCameraEnabled` says so.
   */
  readonly failure: StreamAgentsError | undefined;
};

/**
 * What turned each camera on last. A device has one camera and every session shares it, so a
 * session stops it only while no other has started it since.
 */
const startedLast = new WeakMap<MediaCamera, Looking>();

const OFF: SessionCameraState = Object.freeze({
  isCameraEnabled: false,
  isCameraStarting: false,
  failure: undefined,
});

/**
 * This device's camera, for a session's agent to look through: `session.camera`, as in the Swift
 * and Kotlin SDKs. On a voice call, the agent's vision skill asks what the camera showed when a
 * question was put, with `get_video_frames`, and the session answers with frames it sampled twice
 * a second. They are kept on this device until asked for, and never sent on the call. In a text
 * chat the router asks for none, so the agent can't see through it there. A `VoiceSession` turns
 * this same camera on and off.
 *
 * The camera is React Native's, from `@stream-io/stream-agents-react-native`, where the app has
 * it, and the page's otherwise: see `browserCamera`. It prefers the back lens. Turning it on asks
 * for the camera permission where it was not given yet. It goes off by itself when the session
 * ends, when the app goes to the background or the page leaves, and when the camera fails or goes
 * away, and stays off until turned on again. Turned off, what it showed is forgotten.
 *
 * ```ts
 * await session.camera.setCameraEnabled(true);
 * session.camera.state.subscribe(({ isCameraEnabled }) => render(isCameraEnabled));
 * ```
 */
export class SessionCamera {
  /** Whether the camera is on or coming on, and why turning it on last failed. */
  readonly state = new StateStore<SessionCameraState>(OFF);

  private readonly session: Session;
  /** What the camera showed lately, while it is on, for the agent to look at. */
  private readonly frames = new CameraFrames();
  /** The camera while it is on, or being turned on. */
  private looking: Looking | undefined;
  /**
   * The camera turned on last, on or off since: the next one turned on waits for it to settle,
   * so a camera turned off while it was starting is stopped before another starts.
   */
  private lastLooked: Looking | undefined;

  /** @internal Made by `session.camera`, once per session. */
  constructor(session: Session) {
    this.session = session;
    session.state.subscribeWithSelector(
      ({ connection }) => ({ connection }),
      (state) => {
        if (!isLive(state)) {
          this.stopLooking();
        }
      },
    );
  }

  /**
   * Turns the camera on or off. Turning it on resolves once it is on, and rejects when it can't
   * be had, keeping why in `failure`: the person did not allow it, the device has none, the page
   * is not on HTTPS, or the session has ended. Turning it on while it is on, or being turned on,
   * is that one.
   */
  async setCameraEnabled(enabled: boolean): Promise<void> {
    if (!enabled) {
      this.stopLooking();
      return;
    }
    if (this.looking) {
      return this.looking.started;
    }
    if (!isLive(this.session.state.getLatestValue())) {
      const cause = new ConfigurationError(
        'this session has ended, so there is no agent to look through the camera',
      );
      this.failed(cause);
      throw cause;
    }
    let camera: MediaCamera;
    try {
      camera = deviceCamera();
    } catch (cause) {
      this.failed(cause);
      throw cause;
    }
    const before = this.lastLooked?.started.catch(() => undefined);
    const looking: Looking = {
      camera,
      started: Promise.resolve(),
      unprovide: undefined,
    };
    this.looking = looking;
    this.lastLooked = looking;
    const current = () => this.looking === looking;
    looking.started = (async () => {
      await before;
      if (!current()) {
        return;
      }
      startedLast.set(camera, looking);
      try {
        await camera.start(
          ({ id, capturedAt }) => {
            if (current()) {
              this.frames.record(() => camera.jpeg(id), capturedAt);
            }
          },
          (failure) => {
            if (!current()) {
              return;
            }
            this.stopLooking();
            // As on Android, it only goes off: nothing asked for it to fail. Gone to the
            // background is not a failure at all.
            if (failure !== undefined) {
              logger.warn('The camera went off', failure);
            }
          },
        );
      } catch (cause) {
        if (current()) {
          this.looking = undefined;
          stopCamera(looking);
          this.failed(cause);
        }
        throw cause;
      }
      if (!current()) {
        // Turned off, or the session ended, while it started: not left looking for nobody.
        stopCamera(looking);
        return;
      }
      looking.unprovide = this.session.provideCameraFrames(this.frames);
      publishChanged(this.state, {
        isCameraEnabled: true,
        isCameraStarting: false,
        failure: undefined,
      });
    })();
    publishChanged(this.state, {
      ...this.state.getLatestValue(),
      isCameraStarting: true,
    });
    return looking.started;
  }

  /** Turns the camera off, if it is on or being turned on, and forgets what it showed. */
  private stopLooking(): void {
    const looking = this.looking;
    if (!looking) {
      return;
    }
    this.looking = undefined;
    looking.unprovide?.();
    looking.unprovide = undefined;
    stopCamera(looking);
    this.frames.clear();
    publishChanged(this.state, {
      ...this.state.getLatestValue(),
      isCameraEnabled: false,
      isCameraStarting: false,
    });
  }

  private failed(cause: unknown): void {
    publishChanged(this.state, {
      ...this.state.getLatestValue(),
      isCameraStarting: false,
      failure: callFailure(cause),
    });
  }
}

/** The camera turned on: started once `started` settles, until it is stopped. */
type Looking = {
  readonly camera: MediaCamera;
  started: Promise<void>;
  /** Stops the session answering the agent from this camera's frames. */
  unprovide: (() => void) | undefined;
};

/** Stops the camera `looking` turned on, unless another session has turned it on since. */
function stopCamera(looking: Looking): void {
  const last = startedLast.get(looking.camera);
  if (last === undefined || last === looking) {
    looking.camera.stop();
  }
}

/**
 * The camera to look through: the registered platform's, as React Native's is, else the page's,
 * where there is a page.
 */
function deviceCamera(): MediaCamera {
  const { platform } = pluggedVoiceCalls();
  if (platform?.camera) {
    return platform.camera;
  }
  if (typeof document !== 'undefined' && typeof window !== 'undefined') {
    return browserCamera();
  }
  if (platform) {
    throw new ConfigurationError(
      'this device offers no camera to look through: with ' +
        '@stream-io/stream-agents-react-native, set camera: true in its config plugin, or ' +
        'opt in as its README says, and build the app again',
    );
  }
  throw new ConfigurationError(
    'this device offers no camera to look through: the camera works in a browser, and on ' +
      'React Native once the app imports @stream-io/stream-agents-react-native/voice, which ' +
      'brings the camera',
  );
}
