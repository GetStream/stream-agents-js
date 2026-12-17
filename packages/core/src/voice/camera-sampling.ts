import type { Call } from '@stream-io/video-client';
import {
  CameraFrames,
  type CameraTrackSampler,
  cameraTrackSampler,
} from './camera-frames.js';

/**
 * Samples the call's own camera into `frames`: drawn in the page where there is a DOM, else
 * through the sampler the React Native package registered. Undefined where there is neither.
 */
export function startSampling(
  call: Call,
  frames: CameraFrames,
): { stop(): void } | undefined {
  if (typeof document !== 'undefined') {
    return new FrameSampler(call, frames);
  }
  const sample = cameraTrackSampler();
  return sample ? new TrackSampler(call, frames, sample) : undefined;
}

/**
 * Hands each video track the camera publishes to a registered sampler, and keeps what it
 * samples until stopped. A new track, as when the camera comes back on, is sampled in place of
 * the last.
 */
class TrackSampler {
  private readonly stream: { unsubscribe(): void };
  private stopTrack: (() => void) | undefined;
  private stopped = false;

  constructor(call: Call, frames: CameraFrames, sample: CameraTrackSampler) {
    this.stream = call.camera.state.mediaStream$.subscribe((stream) => {
      this.stopTrack?.();
      this.stopTrack = undefined;
      const track = stream?.getVideoTracks()[0];
      if (track && !this.stopped) {
        this.stopTrack = sample(track, (capturedAt, jpeg) => {
          // A camera turned off as this frame arrived showed nothing the agent should see.
          if (!this.stopped) {
            frames.record(jpeg, capturedAt);
          }
        });
      }
    });
  }

  stop(): void {
    this.stopped = true;
    this.stream.unsubscribe();
    this.stopTrack?.();
    this.stopTrack = undefined;
  }
}

/**
 * Keeps a frame of the call's own camera twice a second, scaled down and encoded as JPEG,
 * for the agent to look at. Draws the camera's stream into a video element nobody sees, and
 * that onto a canvas.
 */
class FrameSampler {
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly video: HTMLVideoElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly stream: { unsubscribe(): void };
  private busy = false;
  private stopped = false;

  constructor(
    call: Call,
    private readonly frames: CameraFrames,
  ) {
    this.video = document.createElement('video');
    this.video.muted = true;
    this.video.playsInline = true;
    this.canvas = document.createElement('canvas');
    this.stream = call.camera.state.mediaStream$.subscribe((stream) => {
      this.video.srcObject = stream ?? null;
      if (stream) {
        this.video.play().catch(() => undefined);
      }
    });
    this.timer = setInterval(() => void this.capture(), CameraFrames.every);
  }

  stop(): void {
    this.stopped = true;
    clearInterval(this.timer);
    this.timer = undefined;
    this.stream.unsubscribe();
    this.video.srcObject = null;
  }

  private async capture(): Promise<void> {
    const { videoWidth: width, videoHeight: height } = this.video;
    if (this.busy || width === 0 || height === 0) {
      return;
    }
    this.busy = true;
    const capturedAt = Date.now();
    try {
      const scale = Math.min(
        1,
        CameraFrames.longestSide / Math.max(width, height),
      );
      this.canvas.width = Math.round(width * scale);
      this.canvas.height = Math.round(height * scale);
      this.canvas
        .getContext('2d')
        ?.drawImage(this.video, 0, 0, this.canvas.width, this.canvas.height);
      const blob = await new Promise<Blob | null>((resolve) =>
        this.canvas.toBlob(resolve, 'image/jpeg', CameraFrames.quality),
      );
      // A camera turned off while this was encoding showed nothing the agent should see.
      if (blob && !this.stopped) {
        this.frames.record(
          base64(new Uint8Array(await blob.arrayBuffer())),
          capturedAt,
        );
      }
    } finally {
      this.busy = false;
    }
  }
}

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}
