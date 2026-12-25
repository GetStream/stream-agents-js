import { StateStore } from '@stream-io/state-store';

import type { MediaCamera, MediaCameraFrame } from '../call/media-platform.js';
import { CameraFrames } from '../voice/camera-frames.js';
import { CallFailedError } from '../errors/index.js';
import { cameraError } from './camera-error.js';

/**
 * How many frames past `CameraFrames.keep` are kept. The session picks frames by id and loads
 * each one after, while sampling goes on: these cover two seconds of that, so a frame it picked
 * is still there to load. The same as React Native's.
 */
export const SPARE_FRAMES = 4;

/** What the page shows of the camera while it is on: its stream, and whether to mirror it. */
export type BrowserCameraPreview = {
  /** The camera's stream while it is on, for a `<video>` to show. */
  readonly stream: MediaStream | undefined;
  /**
   * Whether a preview should be mirrored, as people expect of a camera facing them: a front
   * lens, or a webcam that does not say which way it faces. The frames the agent sees never are.
   */
  readonly mirrored: boolean;
};

/** The page's camera: a `MediaCamera`, and what a preview of it shows. */
export interface BrowserCamera extends MediaCamera {
  readonly preview: StateStore<BrowserCameraPreview>;
}

/**
 * @internal What the browser camera reaches the page through: the globals, unless a test hands
 * in its own.
 */
export type BrowserCameraEnvironment = {
  readonly mediaDevices: () => Pick<MediaDevices, 'getUserMedia'> | undefined;
  readonly document: () => Document;
  readonly window: () => Pick<
    Window,
    'addEventListener' | 'removeEventListener'
  >;
  /** A 2D canvas of `width` by `height` that encodes to a blob: `OffscreenCanvas`. */
  readonly canvas: (width: number, height: number) => EncodingCanvas;
};

/** The part of `OffscreenCanvas` frames are drawn and encoded with. */
export type EncodingCanvas = {
  getContext(
    kind: '2d',
  ): Pick<OffscreenCanvasRenderingContext2D, 'drawImage'> | null;
  convertToBlob(options: { type: string; quality: number }): Promise<Blob>;
};

const PREVIEW_OFF: BrowserCameraPreview = Object.freeze({
  stream: undefined,
  mirrored: false,
});

const globals: BrowserCameraEnvironment = {
  mediaDevices: () =>
    typeof navigator === 'undefined' ? undefined : navigator.mediaDevices,
  document: () => document,
  window: () => window,
  canvas: (width, height) =>
    new OffscreenCanvas(width, height) as unknown as EncodingCanvas,
};

let pageCamera: BrowserCamera | undefined;

/**
 * This page's camera, for the agent to look through: the one `session.camera` turns on in a
 * browser. One per page: turning it on for another session turns it off for the one before.
 *
 * It prefers the back lens, where there is one, at 1280×720, and falls back to whichever camera
 * the browser offers. Twice a second it keeps a frame, upright and never mirrored, at most 1024
 * pixels on its longest side, encoded as JPEG at once; the newest few are kept by id for the
 * agent to ask for. It goes off by itself when the page is hidden or leaves, and when the camera
 * goes away, and stays off until turned on again. It needs `OffscreenCanvas`: Safari 16.4 or
 * later, and every current Chrome, Edge and Firefox.
 *
 * Nothing touches the page until it is turned on, so importing it is safe where there is no DOM.
 */
export function browserCamera(): BrowserCamera {
  return (pageCamera ??= createBrowserCamera());
}

/** @internal A browser camera of its own, on `environment`: for tests. */
export function createBrowserCamera(
  environment: BrowserCameraEnvironment = globals,
): BrowserCamera {
  const preview = new StateStore<BrowserCameraPreview>(PREVIEW_OFF);
  const kept = new Map<number, Blob>();
  let counter = 0;
  /** Moved on by each start and stop, so what an earlier one finishes lands nowhere. */
  let generation = 0;
  let running: Running | undefined;
  /**
   * Who turned the camera on last, while it is on or still waiting on the browser: a later start
   * tells them it went off, and a start of theirs still waiting rejects rather than resolving
   * with a camera it no longer has.
   */
  let holder:
    | { readonly onEnded: (failure?: unknown) => void; takenOver: boolean }
    | undefined;

  const stop = (): void => {
    generation++;
    holder = undefined;
    const current = running;
    running = undefined;
    kept.clear();
    if (current) {
      current.release();
    }
    if (preview.getLatestValue() !== PREVIEW_OFF) {
      preview.next(PREVIEW_OFF);
    }
  };

  const start = async (
    onFrame: (frame: MediaCameraFrame) => void,
    onEnded: (failure?: unknown) => void,
  ): Promise<void> => {
    // One camera per page: whoever had it before, on or still waiting on the browser, is told
    // it went off. They may stop it as they hear so: what is this start's is read after.
    const before = holder;
    stop();
    if (before) {
      before.takenOver = true;
      before.onEnded(undefined);
    }
    const mine = generation;
    const me = { onEnded, takenOver: false };
    holder = me;
    const devices = environment.mediaDevices();
    if (!devices?.getUserMedia) {
      // Browsers offer no camera to a page that is not on HTTPS.
      holder = undefined;
      throw notOffered();
    }
    let stream: MediaStream;
    try {
      stream = await devices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
    } catch (error) {
      // Failed, it is nobody's to be told about later.
      if (holder === me) holder = undefined;
      const code = codeOf(error);
      throw code === 'disabled' ? notOffered(error) : cameraError(code, error);
    }
    if (mine !== generation) {
      // Stopped while the browser asked: nothing is left holding the camera.
      for (const track of stream.getTracks()) {
        track.stop();
      }
      if (me.takenOver) {
        // Not resolved as on: the camera is another start's now, and this one was told so.
        throw new CallFailedError(
          new Error(
            'the camera was turned on for another session on this page',
          ),
        );
      }
      return;
    }
    if (environment.document().visibilityState === 'hidden') {
      // Hidden while the browser asked, which nothing listened for yet: it goes off as it would
      // have once on.
      for (const track of stream.getTracks()) {
        track.stop();
      }
      stop();
      onEnded();
      return;
    }
    running = run(stream, mine, onFrame, onEnded);
  };

  /** Samples `stream` until stopped, or until it ends by itself. */
  const run = (
    stream: MediaStream,
    mine: number,
    onFrame: (frame: MediaCameraFrame) => void,
    onEnded: (failure?: unknown) => void,
  ): Running => {
    const page = environment.document();
    const view = environment.window();
    const track = stream.getVideoTracks()[0];
    const video = page.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    // Never attached: a video nobody sees still decodes once it plays.
    video.play().catch(() => undefined);

    const ended = (failure?: unknown) => {
      if (mine !== generation) {
        return;
      }
      stop();
      onEnded(failure);
    };
    const onTrackEnded = () => ended(cameraError('disconnected'));
    const onVisibility = () => {
      if (page.visibilityState === 'hidden') {
        ended();
      }
    };
    const onPageHide = () => ended();
    track?.addEventListener('ended', onTrackEnded);
    page.addEventListener('visibilitychange', onVisibility);
    view.addEventListener('pagehide', onPageHide);

    let busy = false;
    const sample = async (): Promise<void> => {
      const { videoWidth: width, videoHeight: height } = video;
      if (busy || mine !== generation || width === 0 || height === 0) {
        return;
      }
      busy = true;
      const capturedAt = Date.now();
      try {
        const scale = Math.min(
          1,
          CameraFrames.longestSide / Math.max(width, height),
        );
        const canvas = environment.canvas(
          Math.round(width * scale),
          Math.round(height * scale),
        );
        const context = canvas.getContext('2d');
        if (!context) {
          return;
        }
        context.drawImage(
          video,
          0,
          0,
          Math.round(width * scale),
          Math.round(height * scale),
        );
        const blob = await canvas.convertToBlob({
          type: 'image/jpeg',
          quality: CameraFrames.quality,
        });
        if (mine !== generation) {
          return;
        }
        counter += 1;
        const id = counter;
        kept.set(id, blob);
        for (const old of kept.keys()) {
          if (kept.size <= CameraFrames.keep + SPARE_FRAMES) {
            break;
          }
          kept.delete(old);
        }
        onFrame({ id, capturedAt });
      } catch {
        // A frame the browser could not draw or encode, as while the track is switching: the
        // next one is tried.
      } finally {
        busy = false;
      }
    };
    const timer = setInterval(() => void sample(), CameraFrames.every);

    const facing = track?.getSettings?.().facingMode;
    preview.next(
      Object.freeze({
        stream,
        mirrored: facing === undefined || facing === 'user',
      }),
    );

    return {
      onEnded,
      release: () => {
        clearInterval(timer);
        track?.removeEventListener('ended', onTrackEnded);
        page.removeEventListener('visibilitychange', onVisibility);
        view.removeEventListener('pagehide', onPageHide);
        video.pause();
        video.srcObject = null;
        for (const each of stream.getTracks()) {
          each.stop();
        }
      },
    };
  };

  return {
    preview,
    start,
    stop,
    jpeg: async (id: number): Promise<string> => {
      const blob = kept.get(id);
      if (!blob) {
        throw new Error(`frame ${id} is no longer kept`);
      }
      return base64(new Uint8Array(await blob.arrayBuffer()));
    },
  };
}

/** The camera while it is on: who to tell if it is taken over, and what lets it go. */
type Running = {
  readonly onEnded: (failure?: unknown) => void;
  readonly release: () => void;
};

/**
 * The browser's `disabled`: no camera for this page, as on HTTP, or where a Permissions-Policy
 * keeps an iframe from it. `cameraError('disabled')` is React Native's too, so says neither.
 */
function notOffered(cause?: unknown): Error {
  const message =
    'the camera is turned off for this page: browsers offer it only to a page served over ' +
    'HTTPS or from localhost, and a policy can keep it from an iframe';
  return new CallFailedError(
    cause === undefined ? new Error(message) : new Error(message, { cause }),
  );
}

/** The code `cameraError` takes, from what `getUserMedia` rejected with. */
function codeOf(error: unknown): string | undefined {
  const name =
    typeof error === 'object' && error !== null && 'name' in error
      ? String((error as { name: unknown }).name)
      : undefined;
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'no-permission';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return 'no-camera';
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return 'in-use';
    case 'SecurityError':
      return 'disabled';
    default:
      return undefined;
  }
}

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}
