import {
  Codec,
  PeerType,
  PerformanceStats,
  TrackType,
} from '../../generated/sfu/video/sfu/models/models.js';
import { withoutConcurrency } from '../internal/concurrency.js';
import type {
  PendingDelta,
  RTCCodecStats,
  RTCMediaSourceStats,
} from './types.js';

type AnyStats = RTCStats & Record<string, unknown>;

// Ported from stream-video-js@87866c1d9 packages/client/src/stats/rtc/StatsTracer.ts (StatsTracer)
/**
 * Samples a peer connection's stats: the encode or decode performance stats, and the
 * delta-compressed sample appended to the chain the reporter delivers.
 */
export class StatsTracer {
  private readonly pc: RTCPeerConnection;
  private readonly peerType: PeerType;
  private readonly trackIdToTrackType: Map<string, TrackType>;
  private readonly driftThresholdMs: number;
  private readonly maxPendingDeltas: number;
  // serializes takeSample() so overlapping callers can't interleave their getStats()
  private readonly sampleTag = Symbol('statsTracerSample');

  private costOverrides?: Map<TrackType, number>;

  private previousSample: Record<string, AnyStats> = {};
  private frameTimeHistory: number[] = [];
  private fpsHistory: number[] = [];

  /** The un-acked delta chain, re-sent in full until `commitDeltas` confirms it. */
  private pendingDeltas: PendingDelta[] = [];

  constructor(
    pc: RTCPeerConnection,
    peerType: PeerType,
    trackIdToTrackType: Map<string, TrackType>,
    statsTimestampDriftThresholdMs: number = 0,
    maxPendingDeltas: number = 50,
  ) {
    this.pc = pc;
    this.peerType = peerType;
    this.trackIdToTrackType = trackIdToTrackType;
    this.driftThresholdMs = statsTimestampDriftThresholdMs;
    this.maxPendingDeltas = maxPendingDeltas;
  }

  takeSample = (): Promise<PerformanceStats[]> => {
    return withoutConcurrency(this.sampleTag, async () => {
      const stats = await this.pc.getStats();
      const now = Date.now();
      const currentStats = toObjectWithCorrectedTimestamp(
        stats,
        now,
        this.driftThresholdMs,
      );

      // Sustained delivery failure: drop the stale chain and re-anchor on a full snapshot.
      if (this.pendingDeltas.length >= this.maxPendingDeltas) {
        this.pendingDeltas = [];
        this.previousSample = {};
      }

      const performanceStats = this.withOverrides(
        this.peerType === PeerType.SUBSCRIBER
          ? this.getDecodeStats(currentStats)
          : this.getEncodeStats(currentStats),
      );

      const delta = deltaCompression(this.previousSample, currentStats);

      this.previousSample = currentStats;
      this.pendingDeltas.push({ delta, ts: now });
      this.frameTimeHistory = this.frameTimeHistory.slice(-2);
      this.fpsHistory = this.fpsHistory.slice(-2);

      return performanceStats;
    });
  };

  getPendingDeltas = (): PendingDelta[] => this.pendingDeltas.slice();

  commitDeltas = (sent: PendingDelta[]): void => {
    if (sent.length === 0) return;
    const committed = new Set(sent);
    this.pendingDeltas = this.pendingDeltas.filter((d) => !committed.has(d));
  };

  clearPendingDeltas = (): void => {
    this.pendingDeltas = [];
  };

  private getEncodeStats = (
    currentStats: Record<string, AnyStats>,
  ): PerformanceStats[] => {
    const encodeStats: PerformanceStats[] = [];
    for (const rtp of Object.values(currentStats)) {
      if (rtp.type !== 'outbound-rtp') continue;

      const {
        codecId,
        framesSent = 0,
        kind,
        id,
        totalEncodeTime = 0,
        framesPerSecond = 0,
        frameHeight = 0,
        frameWidth = 0,
        targetBitrate = 0,
        mediaSourceId,
      } = rtp as unknown as RTCOutboundRtpStreamStats;

      if (kind === 'audio' || !this.previousSample[id]) continue;
      const prevRtp = this.previousSample[
        id
      ] as unknown as RTCOutboundRtpStreamStats;

      const deltaTotalEncodeTime =
        totalEncodeTime - (prevRtp.totalEncodeTime || 0);
      const deltaFramesSent = framesSent - (prevRtp.framesSent || 0);
      const framesEncodeTime =
        deltaFramesSent > 0
          ? (deltaTotalEncodeTime / deltaFramesSent) * 1000
          : 0;

      this.frameTimeHistory.push(framesEncodeTime);
      this.fpsHistory.push(framesPerSecond);

      let trackType = TrackType.VIDEO;
      if (mediaSourceId && currentStats[mediaSourceId]) {
        const mediaSource = currentStats[
          mediaSourceId
        ] as unknown as RTCMediaSourceStats;
        trackType =
          this.trackIdToTrackType.get(mediaSource.trackIdentifier) || trackType;
      }

      encodeStats.push({
        trackType,
        ...withCodec(getCodecFromStats(currentStats, codecId)),
        avgFrameTimeMs: average(this.frameTimeHistory),
        avgFps: average(this.fpsHistory),
        targetBitrate: Math.round(targetBitrate),
        videoDimension: { width: frameWidth, height: frameHeight },
      });
    }
    return encodeStats;
  };

  private getDecodeStats = (
    currentStats: Record<string, AnyStats>,
  ): PerformanceStats[] => {
    let rtp: RTCInboundRtpStreamStats | undefined = undefined;
    let max = 0;
    for (const item of Object.values(currentStats)) {
      if (item.type !== 'inbound-rtp') continue;
      const rtpItem = item as unknown as RTCInboundRtpStreamStats;
      const { kind, frameWidth = 0, frameHeight = 0 } = rtpItem;
      const area = frameWidth * frameHeight;
      if (kind === 'video' && area > max) {
        rtp = rtpItem;
        max = area;
      }
    }

    if (!rtp || !this.previousSample[rtp.id]) return [];
    const prevRtp = this.previousSample[
      rtp.id
    ] as unknown as RTCInboundRtpStreamStats;

    const {
      framesDecoded = 0,
      framesPerSecond = 0,
      totalDecodeTime = 0,
      trackIdentifier,
    } = rtp;
    const deltaTotalDecodeTime =
      totalDecodeTime - (prevRtp.totalDecodeTime || 0);
    const deltaFramesDecoded = framesDecoded - (prevRtp.framesDecoded || 0);
    const framesDecodeTime =
      deltaFramesDecoded > 0
        ? (deltaTotalDecodeTime / deltaFramesDecoded) * 1000
        : 0;

    this.frameTimeHistory.push(framesDecodeTime);
    this.fpsHistory.push(framesPerSecond);

    const trackType =
      this.trackIdToTrackType.get(trackIdentifier) || TrackType.VIDEO;

    return [
      PerformanceStats.create({
        trackType,
        ...withCodec(getCodecFromStats(currentStats, rtp.codecId)),
        avgFrameTimeMs: average(this.frameTimeHistory),
        avgFps: average(this.fpsHistory),
        videoDimension: {
          width: rtp.frameWidth ?? 0,
          height: rtp.frameHeight ?? 0,
        },
      }),
    ];
  };

  private withOverrides = (
    performanceStats: PerformanceStats[],
  ): PerformanceStats[] => {
    if (this.costOverrides) {
      for (const s of performanceStats) {
        const override = this.costOverrides.get(s.trackType);
        if (override !== undefined) {
          s.avgFrameTimeMs = override + (s.avgFrameTimeMs || 0) / 1000;
        }
      }
    }
    return performanceStats;
  };

  /** @internal for testing only, as in stream-video-js. */
  setCost = (cost: number, trackType = TrackType.VIDEO) => {
    if (!this.costOverrides) this.costOverrides = new Map();
    this.costOverrides.set(trackType, cost);
  };
}

// Ported from stream-video-js@87866c1d9 packages/client/src/stats/rtc/StatsTracer.ts (toObjectWithCorrectedTimestamp)
const toObjectWithCorrectedTimestamp = (
  report: RTCStatsReport,
  wallNow: number,
  thresholdMs: number,
): Record<string, AnyStats> => {
  const obj: Record<string, AnyStats> = {};
  const correct = thresholdMs > 0;
  report.forEach((v: AnyStats, k: string) => {
    const drift = Math.abs(v.timestamp - wallNow);
    obj[k] = correct && drift > thresholdMs ? { ...v, timestamp: wallNow } : v;
  });
  return obj;
};

// Ported from stream-video-js@87866c1d9 packages/client/src/stats/rtc/StatsTracer.ts (deltaCompression)
const deltaCompression = (
  oldStats: Record<string, Record<string, unknown>>,
  newStatsInput: Record<string, unknown>,
): Record<string, unknown> => {
  const newStats = JSON.parse(JSON.stringify(newStatsInput)) as Record<
    string,
    Record<string, unknown>
  >;

  for (const [id, report] of Object.entries(newStats)) {
    delete report['id'];
    const old = oldStats[id];
    if (!old) continue;
    for (const [name, value] of Object.entries(report)) {
      if (value === old[name]) delete report[name];
    }
  }

  let timestamp = -Infinity;
  const values = Object.values(newStats);
  for (const report of values) {
    const ts = report['timestamp'] as number;
    if (ts > timestamp) timestamp = ts;
  }
  for (const report of values) {
    if (report['timestamp'] === timestamp) report['timestamp'] = 0;
  }
  const result: Record<string, unknown> = newStats;
  result['timestamp'] = timestamp;
  return result;
};

const average = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;

// Ported from stream-video-js@87866c1d9 packages/client/src/stats/rtc/StatsTracer.ts (getCodecFromStats)
const getCodecFromStats = (
  stats: Record<string, AnyStats>,
  codecId: string | undefined,
): Codec | undefined => {
  if (!codecId || !stats[codecId]) return;
  const codecStats = stats[codecId] as unknown as RTCCodecStats;
  // `Codec.create` skips `undefined` fields: leaving them out is the same message
  const name = codecStats.mimeType.split('/').pop();
  return Codec.create({
    ...(name !== undefined && { name }),
    ...(codecStats.clockRate !== undefined && {
      clockRate: codecStats.clockRate,
    }),
    payloadType: codecStats.payloadType,
    ...(codecStats.sdpFmtpLine !== undefined && {
      fmtp: codecStats.sdpFmtpLine,
    }),
  });
};

/** `codec` for a `PerformanceStats`, left out when unknown (as `undefined` is in stream-video-js). */
const withCodec = (codec: Codec | undefined) => (codec ? { codec } : {});
