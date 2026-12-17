import type {
  PublishOption,
  TrackType,
} from '../../generated/sfu/video/sfu/models/models.js';
import type { PublishBundle } from './types.js';

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/TransceiverCache.ts (TransceiverCache)
/**
 * The publisher's transceivers, by publish option. Deviation (audio-only): no video layer
 * cache; audio tracks announce no layers.
 */
export class TransceiverCache {
  private readonly cache: PublishBundle[] = [];

  /**
   * The order in which transceivers were added to the peer connection: some engines don't
   * reliably report trackId and `mid`.
   */
  private readonly transceiverOrder: RTCRtpTransceiver[] = [];

  add = (bundle: PublishBundle) => {
    this.cache.push(bundle);
    this.transceiverOrder.push(bundle.transceiver);
  };

  /**
   * Retires a failed sender from the reusable cache. A transceiver that never reached an
   * m-section also leaves the creation history; one that is associated keeps its slot.
   */
  remove = (transceiver: RTCRtpTransceiver) => {
    const index = this.cache.findIndex((b) => b.transceiver === transceiver);
    if (index !== -1) this.cache.splice(index, 1);
    if (transceiver.mid) return;
    const orderIndex = this.transceiverOrder.indexOf(transceiver);
    if (orderIndex !== -1) this.transceiverOrder.splice(orderIndex, 1);
  };

  get = (publishOption: PublishOption): PublishBundle | undefined => {
    return this.getBy(publishOption.id, publishOption.trackType);
  };

  getBy = (publishOptionId: number, trackType: TrackType) => {
    return this.cache.find(
      (bundle) =>
        bundle.publishOption.id === publishOptionId &&
        bundle.publishOption.trackType === trackType,
    );
  };

  update = (publishOption: PublishOption, patch: Partial<PublishBundle>) => {
    const bundle = this.get(publishOption);
    if (bundle) Object.assign(bundle, patch);
  };

  has = (publishOption: PublishOption): boolean => {
    return !!this.get(publishOption);
  };

  find = (
    predicate: (bundle: PublishBundle) => boolean,
  ): PublishBundle | undefined => {
    return this.cache.find(predicate);
  };

  items = (): PublishBundle[] => {
    return this.cache;
  };

  indexOf = (transceiver: RTCRtpTransceiver): number => {
    return this.transceiverOrder.indexOf(transceiver);
  };
}
