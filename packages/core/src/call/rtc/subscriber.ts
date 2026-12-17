import type { SubscriberOffer } from '../../generated/sfu/video/sfu/event/events.js';
import {
  PeerType,
  TrackType,
  WebsocketReconnectStrategy,
} from '../../generated/sfu/video/sfu/models/models.js';
import { NegotiationError } from '../errors.js';
import {
  type PromiseWithResolvers,
  promiseWithResolvers,
} from '../internal/promise.js';
import { pushToIfMissing, removeFromIfPresent } from '../internal/utils.js';
import { BasePeerConnection } from './peer-connection.js';
import { enableStereo } from './sdp.js';
import { toTrackType } from './tracks.js';
import { type BasePeerConnectionOpts, ReconnectReason } from './types.js';

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/Subscriber.ts (Subscriber)
/**
 * Receives the remote audio from the SFU.
 *
 * Deviations (audio-only): only audio tracks are put on participants (a video track logs and is
 * ignored); no self-subscription loopback, E2EE or `clientPublishOptions`.
 */
export class Subscriber extends BasePeerConnection {
  private negotiationFailures = 0;
  private offerTask: PromiseWithResolvers<boolean> | undefined;
  private readonly offerTimeoutMs = 5000;

  constructor(opts: BasePeerConnectionOpts) {
    super(PeerType.SUBSCRIBER, opts);
    this.pc.addEventListener('track', this.handleOnTrack);

    this.on('subscriberOffer', async (subscriberOffer) => {
      this.resolveOfferWait(true);
      try {
        const result = await this.negotiate(subscriberOffer);
        this.negotiationFailures = 0;
        return result;
      } catch (err) {
        const message = 'subscriber.negotiationFailed';
        this.tracer?.trace(message, (err as Error).message);
        this.logger.warn(message, err);

        const failures = ++this.negotiationFailures;
        if (failures < 3) return this.tryRestartIce();

        this.logger.error(`negotiation failed ${failures} times, rejoining`);
        this.onReconnectionNeeded?.(
          WebsocketReconnectStrategy.REJOIN,
          ReconnectReason.SUBSCRIBER_NEGOTIATION_FAILED,
          this.peerType,
        );
      }
    });
  }

  /** Detaches the event handlers from the `RTCPeerConnection` (e.g. for a migration). */
  override detachEventHandlers() {
    super.detachEventHandlers();
    this.pc.removeEventListener('track', this.handleOnTrack);
    this.resolveOfferWait(true);
  }

  /**
   * Resolves `true` once the SFU sends a `subscriberOffer`, or `false` if none arrives within
   * `offerTimeoutMs`. Resolves `true` right away if this subscriber was never negotiated.
   */
  waitForOffer = (): Promise<boolean> => {
    if (!this.pc.remoteDescription) return Promise.resolve(true);
    this.resolveOfferWait(true);
    const task = (this.offerTask = promiseWithResolvers<boolean>());
    setTimeout(() => {
      if (this.offerTask !== task) return;
      this.tracer?.trace('subscriber.offerTimeout', this.offerTimeoutMs);
      this.resolveOfferWait(false);
    }, this.offerTimeoutMs);
    return task.promise;
  };

  private resolveOfferWait = (received: boolean) => {
    this.offerTask?.resolve(received);
    this.offerTask = undefined;
  };

  /** Restarts the ICE connection and renegotiates with the SFU. */
  restartIce = async () => {
    this.logger.debug('Restarting ICE connection');
    if (this.pc.signalingState === 'have-remote-offer') {
      this.logger.debug('ICE negotiation is already in progress');
      return;
    }
    if (this.pc.connectionState === 'new') {
      this.logger.debug(`ICE connection not yet established, skipping restart`);
      return;
    }
    const previousIsIceRestarting = this.isIceRestarting;
    this.isIceRestarting = true;
    try {
      const { response } = await this.sfuClient.iceRestart({
        peerType: PeerType.SUBSCRIBER,
      });
      if (response.error) throw new NegotiationError(response.error);
    } catch (e) {
      // restore the previous state, as our intent for restarting ICE failed
      this.isIceRestarting = previousIsIceRestarting;
      throw e;
    }
  };

  private handleOnTrack = (e: RTCTrackEvent) => {
    const { streams, track } = e;
    const [primaryStream] = streams;
    if (!primaryStream) {
      return this.logger.error(
        `[onTrack]: Received a track without a stream`,
        track.id,
      );
    }
    // example: `e3f6aaf8-b03d-4911-be36-83f47d37a76a:TRACK_TYPE_AUDIO`
    const [trackId = '', rawTrackType = ''] = primaryStream.id.split(':');
    const participantToUpdate = this.state.participants.find(
      (p) => p.trackLookupPrefix === trackId,
    );
    this.logger.debug(
      `[onTrack]: Got remote ${rawTrackType} track for userId: ${participantToUpdate?.userId}`,
      track.id,
      track,
    );

    const trackType = toTrackType(rawTrackType);
    if (!trackType) {
      return this.logger.error(`Unknown track type: ${rawTrackType}`);
    }

    const trackDebugInfo = `${participantToUpdate?.userId} ${rawTrackType}:${trackId}`;
    track.addEventListener('mute', () => {
      this.logger.info(`[onTrack]: Track muted: ${trackDebugInfo}`);
      this.setRemoteTrackInterrupted(trackId, trackType, true);
    });
    track.addEventListener('unmute', () => {
      this.logger.info(`[onTrack]: Track unmuted: ${trackDebugInfo}`);
      this.setRemoteTrackInterrupted(trackId, trackType, false);
    });
    track.addEventListener('ended', () => {
      this.logger.info(`[onTrack]: Track ended: ${trackDebugInfo}`);
      this.setRemoteTrackInterrupted(trackId, trackType, false);
      this.state.removeOrphanedTrack(primaryStream.id);
    });

    if (track.muted) {
      this.setRemoteTrackInterrupted(trackId, trackType, true);
    }

    this.trackIdToTrackType.set(track.id, trackType);

    if (!participantToUpdate) {
      this.logger.warn(
        `[onTrack]: Received track for unknown participant: ${trackId}`,
        e,
      );
      this.state.registerOrphanedTrack({
        id: primaryStream.id,
        trackLookupPrefix: trackId,
        track: primaryStream,
        trackType,
      });
      return;
    }

    if (trackType !== TrackType.AUDIO) {
      this.logger.error(
        `Unsupported track type for an audio-only call: ${rawTrackType}`,
      );
      return;
    }

    // the previous stream is disposed below: usually a migration replaced it
    const previousStream = participantToUpdate.audioStream;

    // replace the previous stream with the new one
    this.state.updateParticipant(participantToUpdate.sessionId, {
      audioStream: primaryStream,
    });

    if (previousStream) {
      this.logger.info(
        `[onTrack]: Cleaning up previous remote ${track.kind} tracks for userId: ${participantToUpdate.userId}`,
      );
      previousStream.getTracks().forEach((t) => {
        t.stop();
        previousStream.removeTrack(t);
      });
    }
  };

  private setRemoteTrackInterrupted = (
    trackId: string,
    trackType: TrackType,
    interrupted: boolean,
  ) => {
    if (trackType !== TrackType.AUDIO) return;
    const target = this.state.participants.find(
      (p) => p.trackLookupPrefix === trackId,
    );
    if (!target) return;
    if (target.isLocalParticipant) return;
    this.state.updateParticipant(target.sessionId, (p) => {
      const current = p.interruptedTracks ?? [];
      const has = current.includes(trackType);
      if (interrupted === has) return {};
      const next = interrupted
        ? pushToIfMissing([...current], trackType)
        : removeFromIfPresent([...current], trackType);
      return { interruptedTracks: next };
    });
  };

  private negotiate = async (subscriberOffer: SubscriberOffer) => {
    // the generation committed on the peer connection: a failed negotiation restores it
    const previousSdp = this.pc.currentRemoteDescription?.sdp;
    try {
      await this.pc.setRemoteDescription({
        type: 'offer',
        sdp: subscriberOffer.sdp,
      });

      this.addTrickledIceCandidates();

      const answer = await this.pc.createAnswer();
      if (answer.sdp) {
        answer.sdp = enableStereo(subscriberOffer.sdp, answer.sdp);
      }
      await this.pc.setLocalDescription(answer);

      await this.sfuClient.sendAnswer({
        peerType: PeerType.SUBSCRIBER,
        sdp: answer.sdp || '',
        negotiationId: subscriberOffer.negotiationId,
      });
    } catch (err) {
      if (this.pc.signalingState === 'have-remote-offer') {
        await this.pc
          .setRemoteDescription({ type: 'rollback' })
          .catch((e: unknown) => {
            this.logger.warn('Failed to rollback after negotiation error', e);
          });
        const { iceTrickleBuffer } = this.sfuClient;
        iceTrickleBuffer.updateActiveGeneration(this.peerType, previousSdp);
      }
      throw err;
    } finally {
      this.isIceRestarting = false;
    }
  };
}
