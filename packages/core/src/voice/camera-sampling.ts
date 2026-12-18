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
    let generation = 0;
    this.stream = call.camera.state.mediaStream$.subscribe((stream) => {
      const current = ++generation;
      this.stopTrack?.();
      this.stopTrack = undefined;
      const track = stream?.getVideoTracks()[0];
      if (track && !this.stopped) {
        this.stopTrack = sample(track, (capturedAt, jpeg) => {
          // A camera turned off as this frame arrived showed nothing the agent should see.
          if (!this.stopped && current === generation) {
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
  private generation = 0;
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
      this.generation++;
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
    if (
      this.stopped ||
      this.busy ||
      !this.video.srcObject ||
      width === 0 ||
      height === 0
    ) {
      return;
    }
    const generation = this.generation;
    this.busy = true;
    const capturedAt = Date.now();
    try {
      const scale = Math.min(
        1,
        CameraFrames.longestSide / Math.max(width, height),
      );
      this.canvas.width = Math.round(width * scale);
      this.canvas.height = Math.round(height * scale);
      const context = this.canvas.getContext('2d');
      if (!context) return;
      context.drawImage(
        this.video,
        0,
        0,
        this.canvas.width,
        this.canvas.height,
      );
      const blob = await new Promise<Blob | null>((resolve) =>
        this.canvas.toBlob(resolve, 'image/jpeg', CameraFrames.quality),
      );
      if (!blob || this.stopped || generation !== this.generation) return;
      const bytes = await blob.arrayBuffer();
      // The camera may have been turned off or switched during either encoding step.
      if (!this.stopped && generation === this.generation) {
        this.frames.record(base64(new Uint8Array(bytes)), capturedAt);
      }
    } catch {
      // A track can disappear during drawing or encoding. Try the next sample.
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
