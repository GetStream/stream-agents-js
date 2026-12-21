import type { ICETrickle } from '../generated/sfu/video/sfu/models/models.js';
import { PeerType } from '../generated/sfu/video/sfu/models/models.js';
import { withoutConcurrency } from './internal/concurrency.js';
import { callLogger } from './internal/logger.js';

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/helpers/iceCandiates.ts (toJSON)
/** The ICE candidate as the SFU's `ICETrickle` carries it. */
export const toJSON = (candidate: RTCIceCandidate): string => {
  if (!candidate.usernameFragment) {
    // react-native-webrtc doesn't include usernameFragment in the candidate
    const usernameFragment = parseUfragFromCandidate(candidate.candidate);
    return JSON.stringify({ ...candidate, usernameFragment });
  }
  return JSON.stringify(candidate.toJSON());
};

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/helpers/iceCandiates.ts (parseIceUfrag)
export const parseIceUfrag = (sdp: string | undefined): string | undefined =>
  sdp?.match(/^a=ice-ufrag:(\S+)/m)?.[1];

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/helpers/iceCandiates.ts (getCandidateUfrag)
export const getCandidateUfrag = (
  ice: RTCIceCandidateInit,
): string | undefined =>
  ice.usernameFragment ?? parseUfragFromCandidate(ice.candidate);

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/helpers/iceCandiates.ts (parseUfragFromCandidate)
const parseUfragFromCandidate = (candidate: string | undefined) => {
  const segments = candidate?.split(' ') ?? [];
  const index = segments.indexOf('ufrag');
  return index !== -1 ? segments[index + 1] : undefined;
};

type CandidateListener = (candidate: RTCIceCandidateInit) => void;

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/IceTrickleBuffer.ts (CandidateGenerationBuffer)
/**
 * One peer connection's trickled candidates, generation-aware: replays the active generation to
 * each new subscriber, then forwards matching live candidates. stream-video-js builds this on an
 * rxjs `Observable` and `Subject`; `subscribe` is the same contract without rxjs.
 */
export class CandidateGenerationBuffer {
  private readonly store: RTCIceCandidateInit[] = [];
  private readonly live = new Set<CandidateListener>();
  private completed = false;
  private readonly seenUfrags = new Set<string>();
  private activeUfrag: string | undefined;

  /** Calls `listener` with the stored candidates of the active generation, then live ones. */
  subscribe = (listener: CandidateListener): (() => void) => {
    for (const candidate of this.store.slice()) {
      if (this.isCurrent(candidate)) listener(candidate);
    }
    if (this.completed) return () => {};
    const onLive: CandidateListener = (candidate) => {
      if (this.isCurrent(candidate)) listener(candidate);
    };
    this.live.add(onLive);
    return () => {
      this.live.delete(onLive);
    };
  };

  push = (candidate: RTCIceCandidateInit) => {
    this.store.push(candidate);
    if (this.completed) return;
    for (const listener of [...this.live]) listener(candidate);
  };

  updateActiveGeneration = (ufrag: string | undefined) => {
    if (ufrag) this.seenUfrags.add(ufrag);
    this.activeUfrag = ufrag;
    // evict superseded generations (seen before, no longer current); keep future ones
    for (let i = this.store.length - 1; i >= 0; i--) {
      const candidateUfrag = getCandidateUfrag(this.store[i]!);
      if (
        candidateUfrag &&
        candidateUfrag !== this.activeUfrag &&
        this.seenUfrags.has(candidateUfrag)
      ) {
        this.store.splice(i, 1);
      }
    }
  };

  dispose = () => {
    this.store.length = 0;
    this.completed = true;
    this.live.clear();
  };

  /** Fails open: a candidate or an active generation that is unknown counts as current. */
  private isCurrent = (candidate: RTCIceCandidateInit): boolean => {
    const candidateUfrag = getCandidateUfrag(candidate);
    if (!candidateUfrag || !this.activeUfrag) return true;
    return candidateUfrag === this.activeUfrag;
  };
}

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/IceTrickleBuffer.ts (IceTrickleBuffer)
/** The candidates the SFU trickles before a peer connection can take them, per peer type. */
export class IceTrickleBuffer {
  readonly subscriber = new CandidateGenerationBuffer();
  readonly publisher = new CandidateGenerationBuffer();

  push = (iceTrickle: ICETrickle) => {
    const iceCandidate = toIceCandidate(iceTrickle);
    if (!iceCandidate) return;

    switch (iceTrickle.peerType) {
      case PeerType.SUBSCRIBER:
        this.subscriber.push(iceCandidate);
        break;
      case PeerType.PUBLISHER_UNSPECIFIED:
        this.publisher.push(iceCandidate);
        break;
      default:
        callLogger('sfu-client').warn(
          'ICETrickle, Unknown peer type',
          iceTrickle.peerType,
        );
    }
  };

  updateActiveGeneration = (peerType: PeerType, sdp: string | undefined) => {
    const ufrag = parseIceUfrag(sdp);
    switch (peerType) {
      case PeerType.SUBSCRIBER:
        this.subscriber.updateActiveGeneration(ufrag);
        break;
      case PeerType.PUBLISHER_UNSPECIFIED:
        this.publisher.updateActiveGeneration(ufrag);
        break;
      default:
        callLogger('sfu-client').warn(
          'updateActiveGeneration, Unknown peer type',
          peerType,
        );
    }
  };

  dispose = () => {
    this.subscriber.dispose();
    this.publisher.dispose();
  };
}

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/IceTrickleBuffer.ts (toIceCandidate)
const toIceCandidate = (
  iceTrickle: ICETrickle,
): RTCIceCandidateInit | undefined => {
  try {
    return JSON.parse(iceTrickle.iceCandidate) as RTCIceCandidateInit;
  } catch (e) {
    callLogger('sfu-client').error(
      `Failed to parse ICE Trickle`,
      e,
      iceTrickle,
    );
    return undefined;
  }
};

// Ported from stream-video-js@87866c1d9 packages/client/src/store/rxUtils.ts (createSafeAsyncSubscription)
/** Subscribes `handler` to the buffer, running one call at a time in arrival order. */
export const subscribeSerially = (
  buffer: CandidateGenerationBuffer,
  handler: (candidate: RTCIceCandidateInit) => Promise<void>,
): (() => void) => {
  const tag = Symbol();
  return buffer.subscribe((candidate) => {
    withoutConcurrency(tag, () => handler(candidate)).catch(() => undefined);
  });
};
