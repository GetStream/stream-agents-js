import {
  DegradationPreference,
  PeerType,
  type PublishOption,
  type TrackInfo,
  TrackType,
} from '../../generated/sfu/video/sfu/models/models.js';
import { NegotiationError } from '../errors.js';
import { isReactNative } from '../internal/browsers.js';
import { withoutConcurrency } from '../internal/concurrency.js';
import { promiseWithResolvers } from '../internal/promise.js';
import { computeAudioLayers } from './layers.js';
import { BasePeerConnection } from './peer-connection.js';
import { extractMid } from './sdp.js';
import { isAudioTrackType } from './tracks.js';
import { TransceiverCache } from './transceiver-cache.js';
import type {
  BasePeerConnectionOpts,
  PublishBundle,
  TrackPublishOptions,
} from './types.js';

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/Publisher.ts (Publisher)
/**
 * Publishes the microphone to the SFU.
 *
 * Deviations (audio-only): there's no E2EE, no Firefox workarounds, no video layers or
 * `changePublishQuality` (it carries video senders only), and no `clientPublishOptions`
 * (`dangerouslyForceCodec`, `dangerouslySetStartBitrateFactor`), which the voice contract
 * doesn't offer.
 */
export class Publisher extends BasePeerConnection {
  private readonly transceiverCache = new TransceiverCache();
  private readonly clonedTracks = new Set<MediaStreamTrack>();
  private publishOptions: PublishOption[];
  private readonly transceiverLockKey = `pub.tx.${this.lock}`;
  private readonly disposed = promiseWithResolvers<void>();

  constructor(
    baseOptions: BasePeerConnectionOpts,
    publishOptions: PublishOption[],
  ) {
    super(PeerType.PUBLISHER_UNSPECIFIED, baseOptions);
    this.publishOptions = publishOptions;

    this.on('iceRestart', (iceRestart) => {
      if (iceRestart.peerType !== PeerType.PUBLISHER_UNSPECIFIED) return;
      this.tryRestartIce();
    });

    this.on('changePublishOptions', (event) => {
      this.publishOptions = event.publishOptions;
      return this.syncPublishOptions();
    });
  }

  /** Disposes this Publisher instance. */
  override async dispose(): Promise<void> {
    await super.dispose();
    this.stopAllTracks();
    this.clonedTracks.clear();
    this.disposed.resolve();
  }

  /**
   * Starts publishing the given track. Consecutive calls replace the track.
   *
   * @param track the track to publish.
   * @param trackType the track type to publish.
   * @param options the publish options to use.
   */
  publish = async (
    track: MediaStreamTrack,
    trackType: TrackType,
    options: TrackPublishOptions = {},
  ) => {
    return withoutConcurrency(this.transceiverLockKey, async () => {
      const publishOptions = this.publishOptions.filter(
        (o) => o.trackType === trackType,
      );
      if (!publishOptions.length) {
        throw new Error(`No publish options found for ${TrackType[trackType]}`);
      }

      for (const publishOption of publishOptions) {
        // a clone, as otherwise the same trackId appears in the SDP in several transceivers
        const trackToPublish = this.cloneTrack(track);

        const bundle = this.transceiverCache.get(publishOption);
        const previousTrack = bundle?.transceiver.sender.track;
        try {
          if (!bundle) {
            await this.addTransceiver(trackToPublish, publishOption, options);
          } else {
            await this.updateTransceiver(bundle, trackToPublish, options);
          }
        } catch (err) {
          // A live clone keeps the capture running, even off the sender. On React Native it
          // shares its native source with the caller's track, so it is left to the caller
          // (and dispose()).
          if (!isReactNative()) this.stopTrack(trackToPublish);
          throw err;
        } finally {
          // replaced, whether or not what came after failed: no sender sends it any more
          const sent = bundle?.transceiver.sender.track;
          if (!isReactNative() && sent !== previousTrack) {
            this.stopTrack(previousTrack);
          }
        }
      }
    });
  };

  /** Adds a new transceiver carrying the given track to the peer connection. */
  private addTransceiver = async (
    track: MediaStreamTrack,
    publishOption: PublishOption,
    options: TrackPublishOptions,
  ) => {
    const trackType = publishOption.trackType;
    const sendEncodings = isAudioTrackType(publishOption.trackType)
      ? computeAudioLayers(publishOption, options)
      : undefined;
    // networkPriority is left unset on purpose: a non-default value takes audio out of
    // libwebrtc's bitrate allocation
    const priority: RTCPriorityType | undefined = isAudioTrackType(trackType)
      ? 'high'
      : undefined;
    if (priority && sendEncodings?.[0]) sendEncodings[0].priority = priority;
    const transceiver = this.pc.addTransceiver(track, {
      direction: 'sendonly',
      ...(sendEncodings && { sendEncodings }),
    });
    // claim the cache entry in the task that created the transceiver
    this.transceiverCache.add({ publishOption, transceiver, options });
    this.trackIdToTrackType.set(track.id, trackType);
    this.logger.debug(`Added ${TrackType[trackType]} transceiver`);

    await this.setDegradationPreference(transceiver.sender, publishOption);

    await this.negotiate();
  };

  /**
   * Applies the SFU's degradation preference. Audio tracks carry no content hint, so it's the
   * SFU's preference or `maintain-framerate`.
   */
  private setDegradationPreference = async (
    sender: RTCRtpSender,
    publishOption: PublishOption,
  ) => {
    const params = sender.getParameters();
    params.degradationPreference =
      toRTCDegradationPreference(publishOption.degradationPreference) ??
      'maintain-framerate';
    await sender.setParameters(params);
  };

  /** Updates the transceiver with the given track. */
  private updateTransceiver = async (
    bundle: PublishBundle,
    track: MediaStreamTrack | null,
    options: TrackPublishOptions = {},
  ) => {
    const { transceiver, publishOption } = bundle;
    const trackType = publishOption.trackType;
    const sender = transceiver.sender;
    if (sender.track) this.trackIdToTrackType.delete(sender.track.id);
    await sender.replaceTrack(track);
    if (track) {
      this.trackIdToTrackType.set(track.id, trackType);
    }
    if (isAudioTrackType(trackType)) {
      await this.updateAudioPublishOptions(trackType, options);
    }
    if (track && !bundle.negotiated) {
      await this.negotiate();
    }
  };

  /** Updates the publish options for the given track type. */
  private updateAudioPublishOptions = async (
    trackType: TrackType,
    options: TrackPublishOptions,
  ) => {
    for (const publishOption of this.publishOptions) {
      if (publishOption.trackType !== trackType) continue;
      const bundle = this.transceiverCache.get(publishOption);
      if (!bundle) continue;

      const { transceiver, options: current } = bundle;
      if (current.audioBitrateProfile !== options.audioBitrateProfile) {
        const encodings = computeAudioLayers(publishOption, options);
        if (encodings && encodings.length > 0) {
          const params = transceiver.sender.getParameters();
          const [currentEncoding] = params.encodings;
          const [targetEncoding] = encodings;
          if (
            currentEncoding &&
            targetEncoding &&
            currentEncoding.maxBitrate !== targetEncoding.maxBitrate
          ) {
            // computeAudioLayers always sets it; `delete` mirrors assigning `undefined`
            if (targetEncoding.maxBitrate === undefined)
              delete currentEncoding.maxBitrate;
            else currentEncoding.maxBitrate = targetEncoding.maxBitrate;
          }
          await transceiver.sender.setParameters(params);
        }
      }
      this.transceiverCache.update(publishOption, { options });
    }
  };

  /** Synchronizes the current Publisher state with the provided publish options. */
  private syncPublishOptions = async () => {
    return withoutConcurrency(this.transceiverLockKey, async () => {
      // enable publishing with new options
      for (const publishOption of this.publishOptions) {
        const { trackType } = publishOption;
        if (!this.isPublishing(trackType)) continue;
        if (this.transceiverCache.has(publishOption)) continue;

        const item = this.transceiverCache.find(
          (i) =>
            !!i.transceiver.sender.track &&
            i.publishOption.trackType === trackType,
        );
        if (!item) continue;

        // clone the track of the existing transceiver for the same track type
        const track = this.cloneTrack(item.transceiver.sender.track!);
        await this.addTransceiver(track, publishOption, item.options);
      }

      // stop publishing with options not required anymore
      for (const item of this.transceiverCache.items()) {
        const { publishOption, transceiver } = item;
        const hasPublishOption = this.publishOptions.some(
          (option) =>
            option.id === publishOption.id &&
            option.trackType === publishOption.trackType,
        );
        if (hasPublishOption) continue;
        // it is safe to stop the track here, it is a clone
        this.stopTrack(transceiver.sender.track);
        await this.updateTransceiver(item, null);
      }
    });
  };

  /**
   * Whether the given track type is being published to the SFU.
   *
   * @param trackType the track type to check. If omitted, checks if any track is published.
   */
  isPublishing = (trackType?: TrackType): boolean => {
    for (const item of this.transceiverCache.items()) {
      if (trackType && item.publishOption.trackType !== trackType) continue;

      const track = item.transceiver.sender.track;
      if (!track) continue;

      if (track.readyState === 'live' && track.enabled) return true;
    }
    return false;
  };

  /**
   * Re-arms the encoder of the given track type: takes the published track off each matching
   * sender and puts it back. In WebKit, after a system audio session interruption (Siri, a phone
   * call), the encoder can stop producing packets though the track is live and unmuted; this
   * resets it without renegotiating. A no-op when nothing is published.
   *
   * Deviation: under the transceiver lock, as a publish at the same time would see no track.
   */
  refreshTrack = async (trackType: TrackType) => {
    const refreshing = withoutConcurrency(this.transceiverLockKey, async () => {
      for (const item of this.transceiverCache.items()) {
        if (item.publishOption.trackType !== trackType) continue;
        const { sender } = item.transceiver;
        const { track } = sender;
        if (!track || track.readyState !== 'live') continue;
        try {
          await sender.replaceTrack(null);
          await sender.replaceTrack(track);
          this.logger.debug(`Refreshed ${TrackType[trackType]} sender`);
        } catch (err) {
          this.logger.warn(`Failed to refresh ${TrackType[trackType]}`, err);
        }
      }
    });
    return Promise.race([refreshing, this.disposed.promise]);
  };

  /**
   * Stops the cloned tracks of the given types. Settles once this Publisher is disposed, as
   * dispose() stops every track.
   */
  stopTracks = async (...trackTypes: TrackType[]) => {
    const stopping = withoutConcurrency(
      this.eventLockKey('changePublishQuality'),
      async () => {
        for (const item of this.transceiverCache.items()) {
          const { publishOption, transceiver } = item;
          if (!trackTypes.includes(publishOption.trackType)) continue;
          this.stopTrack(transceiver.sender.track);
        }
      },
    );
    return Promise.race([stopping, this.disposed.promise]);
  };

  /**
   * Takes the published track of the given track types off its sender, without stopping it.
   * On React Native a clone shares its native source with the device track.
   */
  detachTracks = async (...trackTypes: TrackType[]) => {
    const detaching = withoutConcurrency(this.transceiverLockKey, async () => {
      for (const item of this.transceiverCache.items()) {
        if (!trackTypes.includes(item.publishOption.trackType)) continue;
        const { sender } = item.transceiver;
        if (!sender.track) continue;
        this.trackIdToTrackType.delete(sender.track.id);
        await sender.replaceTrack(null);
      }
    });
    return Promise.race([detaching, this.disposed.promise]);
  };

  /** Stops all the cloned tracks. Takes no lock, as it runs after the peer connection closes. */
  stopAllTracks = () => {
    for (const item of this.transceiverCache.items()) {
      this.stopTrack(item.transceiver.sender.track);
    }
    for (const track of this.clonedTracks) {
      this.stopTrack(track);
    }
  };

  /** Restarts the ICE connection and renegotiates with the SFU. */
  restartIce = async (): Promise<void> => {
    this.logger.debug('Restarting ICE connection');
    const signalingState = this.pc.signalingState;
    if (this.isIceRestarting || signalingState === 'have-local-offer') {
      this.logger.debug('ICE restart is already in progress');
      return;
    }
    await this.negotiate({ iceRestart: true });
  };

  /**
   * Initiates a new offer/answer exchange with the currently connected SFU.
   *
   * @param options the optional offer options to use.
   */
  private negotiate = async (options?: RTCOfferOptions): Promise<void> => {
    return withoutConcurrency(`publisher.negotiate.${this.lock}`, async () => {
      const offer = await this.pc.createOffer(options);
      try {
        this.isIceRestarting = options?.iceRestart ?? false;
        await this.pc.setLocalDescription(offer);

        // the announced tracks have to be read after `setLocalDescription`:
        // `transceiver.mid` is null until the offer is applied
        const tracks = this.getAnnouncedTracks(offer.sdp);
        if (!tracks.length)
          throw new Error(`Can't negotiate without any tracks`);

        const { sdp = '' } = offer;
        const { response } = await this.sfuClient.setPublisher({ sdp, tracks });
        if (response.error) throw new NegotiationError(response.error);

        const { sdp: answerSdp } = response;
        await this.pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });

        for (const bundle of this.transceiverCache.items()) {
          if (bundle.transceiver.sender.track) bundle.negotiated = true;
        }
      } catch (err) {
        // negotiation failed, rollback to the previous state
        if (this.pc.signalingState === 'have-local-offer') {
          await this.pc.setLocalDescription({ type: 'rollback' });
        }
        throw err;
      } finally {
        this.isIceRestarting = false;
      }

      this.addTrickledIceCandidates();
    });
  };

  /** The tracks that are being published. */
  getPublishedTracks = (): MediaStreamTrack[] => {
    const tracks: MediaStreamTrack[] = [];
    for (const { transceiver } of this.transceiverCache.items()) {
      const track = transceiver.sender.track;
      if (track && track.readyState === 'live') tracks.push(track);
    }
    return tracks;
  };

  /**
   * The tracks to announce to the SFU.
   * @param sdp an optional SDP to extract the `mid` from.
   */
  getAnnouncedTracks = (sdp: string | undefined): TrackInfo[] => {
    const trackInfos: TrackInfo[] = [];
    for (const bundle of this.transceiverCache.items()) {
      if (!bundle.transceiver.sender.track) continue;
      trackInfos.push(this.toTrackInfo(bundle, sdp));
    }
    return trackInfos;
  };

  /** The tracks to announce when reconnecting, leaving those stopped by a codec switch out. */
  getAnnouncedTracksForReconnect = (): TrackInfo[] => {
    const sdp = this.pc.localDescription?.sdp;
    const trackInfos: TrackInfo[] = [];
    for (const publishOption of this.publishOptions) {
      const bundle = this.transceiverCache.get(publishOption);
      const track = bundle?.transceiver.sender.track;
      if (!bundle || !track || track.readyState !== 'live') continue;
      trackInfos.push(this.toTrackInfo(bundle, sdp));
    }
    return trackInfos;
  };

  /** Converts the given transceiver to a `TrackInfo` object. Audio tracks announce no layers. */
  private toTrackInfo = (
    bundle: PublishBundle,
    sdp: string | undefined,
  ): TrackInfo => {
    const { transceiver, publishOption } = bundle;
    const track = transceiver.sender.track!;
    const isTrackLive = track.readyState === 'live';

    const isAudioTrack = isAudioTrackType(publishOption.trackType);
    const transceiverIndex = this.transceiverCache.indexOf(transceiver);
    const audioSettings = this.state.settings?.audio;
    const stereo =
      publishOption.trackType === TrackType.SCREEN_SHARE_AUDIO ||
      (isAudioTrack && !!audioSettings?.hifi_audio_enabled);

    return {
      trackId: track.id,
      layers: [],
      trackType: publishOption.trackType,
      mid: extractMid(transceiver, transceiverIndex, sdp),
      stereo,
      dtx: isAudioTrack && !!audioSettings?.opus_dtx_enabled,
      red: isAudioTrack && !!audioSettings?.redundant_coding_enabled,
      muted: !isTrackLive,
      ...(publishOption.codec && { codec: publishOption.codec }),
      publishOptionId: publishOption.id,
      selfSubAudioVideo: false,
    };
  };

  private cloneTrack = (track: MediaStreamTrack): MediaStreamTrack => {
    const clone = track.clone();
    this.clonedTracks.add(clone);
    return clone;
  };

  private stopTrack = (track: MediaStreamTrack | null | undefined) => {
    if (!track) return;
    try {
      track.stop();
    } catch (err) {
      this.logger.warn('Failed to stop track', err);
    }
    this.clonedTracks.delete(track);
  };
}

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/helpers/degradationPreference.ts (toRTCDegradationPreference)
const toRTCDegradationPreference = (
  preference: DegradationPreference,
): RTCDegradationPreference | undefined => {
  switch (preference) {
    case DegradationPreference.BALANCED:
      return 'balanced';
    case DegradationPreference.MAINTAIN_FRAMERATE:
      return 'maintain-framerate';
    case DegradationPreference.MAINTAIN_RESOLUTION:
      return 'maintain-resolution';
    case DegradationPreference.MAINTAIN_FRAMERATE_AND_RESOLUTION:
      // not in the DOM typedefs yet
      return 'maintain-framerate-and-resolution' as RTCDegradationPreference;
    default:
      return undefined;
  }
};
