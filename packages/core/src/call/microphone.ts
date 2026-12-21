import { StateStore } from '@stream-io/state-store';

import { TrackType } from '../generated/sfu/video/sfu/models/models.js';
import { CallingState } from './call-state.js';
import { settled, withoutConcurrency } from './internal/concurrency.js';
import { callLogger } from './internal/logger.js';
import type { MediaPlatform } from './media-platform.js';

// Ported from stream-video-js@87866c1d9 packages/client/src/devices/devices.ts (audioDeviceConstraints)
const DEFAULT_CONSTRAINTS: MediaTrackConstraints = {
  autoGainControl: true,
  noiseSuppression: true,
  echoCancellation: true,
};

/** What the microphone needs from the call. */
export type MicrophoneCall = {
  readonly callingState: CallingState;
  publish(stream: MediaStream, trackType: TrackType): Promise<void>;
  stopPublish(...trackTypes: TrackType[]): Promise<void>;
  isPublishing(trackType: TrackType): boolean;
  canPublish(trackType: TrackType): boolean;
};

export type MicrophoneState = {
  enabled: boolean;
  mediaStream: MediaStream | undefined;
};

// Ported from stream-video-js@87866c1d9 packages/client/src/devices/DeviceManager.ts (DeviceManager)
/**
 * The microphone: stream-video-js's `MicrophoneManager` in its default `stop-tracks` mode, the
 * part an audio-only agent call uses. Enabling captures a new stream from the platform and
 * publishes it once the call is JOINED; disabling unpublishes it and stops its tracks.
 *
 * Not ported: device selection and persistence, filters, noise cancellation, speaking-while-
 * muted detection, track-ended recovery and call-settings media constraints (`extra_opts`).
 */
export class Microphone {
  readonly state = new StateStore<MicrophoneState>({
    enabled: false,
    mediaStream: undefined,
  });

  private readonly logger = callLogger('Microphone');
  private readonly statusChangeConcurrencyTag = Symbol('micStatusChange');
  private readonly call: MicrophoneCall;
  private readonly platform: MediaPlatform;
  private publishDeferred = false;
  private optimisticEnabled = false;

  constructor(call: MicrophoneCall, platform: MediaPlatform) {
    this.call = call;
    this.platform = platform;
  }

  get enabled(): boolean {
    return this.state.getLatestValue().enabled;
  }

  get mediaStream(): MediaStream | undefined {
    return this.state.getLatestValue().mediaStream;
  }

  // Ported from stream-video-js@87866c1d9 packages/client/src/devices/DeviceManager.ts (enable)
  enable = async () => {
    if (this.optimisticEnabled) return;
    this.optimisticEnabled = true;
    await withoutConcurrency(this.statusChangeConcurrencyTag, async () => {
      try {
        await this.unmuteStream();
        this.state.partialNext({ enabled: true });
      } catch (err) {
        this.optimisticEnabled = this.enabled;
        throw err;
      }
    });
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/devices/DeviceManager.ts (disable)
  disable = async (forceStop = false) => {
    if (!forceStop && !this.optimisticEnabled) return;
    this.optimisticEnabled = false;
    await withoutConcurrency(this.statusChangeConcurrencyTag, async () => {
      try {
        await this.muteStream();
        this.state.partialNext({ enabled: false });
      } catch (err) {
        this.optimisticEnabled = this.enabled;
        throw err;
      }
    });
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/devices/DeviceManager.ts (statusChangeSettled)
  statusChangeSettled = () => settled(this.statusChangeConcurrencyTag);

  // Ported from stream-video-js@87866c1d9 packages/client/src/devices/DeviceManager.ts (syncPublishedStream)
  /**
   * Publishes the stream enabled while the call wasn't JOINED, once it is: after a join, a
   * rejoin or a MIGRATE.
   */
  syncPublishedStream = async () => {
    await this.statusChangeSettled();
    if (this.call.callingState !== CallingState.JOINED) return;
    if (!this.publishDeferred) return;
    this.publishDeferred = false;
    const { mediaStream } = this;
    if (!this.enabled || !mediaStream) return;
    if (this.call.isPublishing(TrackType.AUDIO)) return;
    // Deviation: stream-video-js keeps a stream it can't publish. Here a microphone is never left
    // capturing unheard: one the call may not publish, or whose publish failed, is turned off.
    if (!this.call.canPublish(TrackType.AUDIO)) {
      this.logger.warn(
        'No permission to publish AUDIO: turning the microphone off',
      );
      await this.disable(true);
      return;
    }
    try {
      await this.publishStream(mediaStream);
    } catch (err) {
      await this.disable(true).catch((e: unknown) => {
        this.logger.warn('Failed to turn the unpublished microphone off', e);
      });
      throw err;
    }
  };

  private publishStream = (stream: MediaStream) => {
    this.publishDeferred = false;
    return this.call.publish(stream, TrackType.AUDIO);
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/devices/DeviceManager.ts (muteStream)
  private muteStream = async () => {
    const { mediaStream } = this;
    if (!mediaStream) return;
    this.logger.debug('Stopping stream');
    this.publishDeferred = false;
    await this.call.stopPublish(TrackType.AUDIO);
    mediaStream.getTracks().forEach((t) => t.stop());
    try {
      releaseStream(mediaStream);
    } finally {
      this.state.partialNext({ mediaStream: undefined });
    }
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/devices/DeviceManager.ts (unmuteStream)
  private unmuteStream = async () => {
    this.logger.debug('Starting stream');
    let stream: MediaStream;
    const current = this.mediaStream;
    if (current && current.getTracks().every((t) => t.readyState === 'live')) {
      stream = current;
      current.getTracks().forEach((t) => {
        t.enabled = true;
      });
    } else {
      stream = await this.platform.getMicrophone(DEFAULT_CONSTRAINTS);
    }
    if (this.call.callingState === CallingState.JOINED) {
      try {
        await this.publishStream(stream);
      } catch (err) {
        if (this.mediaStream === stream) {
          // the device keeps the reused stream: leave it as it was
          stream.getTracks().forEach((t) => {
            t.enabled = false;
          });
        } else {
          stream.getTracks().forEach((t) => {
            if (t.readyState === 'live') t.stop();
          });
          releaseStream(stream);
        }
        throw err;
      }
    } else {
      this.publishDeferred = true;
    }
    if (this.mediaStream !== stream) {
      this.state.partialNext({ mediaStream: stream });
    }
  };
}

/** Disposes a react-native-webrtc stream; a no-op elsewhere. */
const releaseStream = (mediaStream: MediaStream) => {
  const release = (mediaStream as MediaStream & { release?: () => void })
    .release;
  if (typeof release === 'function') release.call(mediaStream);
};
