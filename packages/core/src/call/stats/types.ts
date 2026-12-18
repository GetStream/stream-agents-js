// Ported from stream-video-js@87866c1d9 packages/client/src/stats/rtc/types.ts (RTCStatsDataType, Trace, TraceRecord, TraceSlice, PendingDelta)
export type RTCStatsDataType =
  object | string | number | boolean | null | undefined;

export type TraceKey = string;
export type Trace = (tag: string, data: RTCStatsDataType) => void;

export type TraceRecord = [
  tag: string,
  id: string | null,
  data: RTCStatsDataType,
  timestamp: number,
];

export type TraceSlice = {
  snapshot: TraceRecord[];
  rollback: () => void;
};

/**
 * One not-yet-delivered, delta-compressed stats sample. Each delta is computed against the
 * sample before it, so the list is a chain the server applies in order.
 */
export type PendingDelta = {
  delta: Record<string, unknown>;
  ts: number;
};

// Ported from stream-video-js@87866c1d9 packages/client/src/stats/types.ts (RTCMediaSourceStats)
export interface RTCMediaSourceStats {
  id: string;
  type: 'media-source';
  timestamp: number;
  kind: string;
  trackIdentifier: string;
  audioLevel?: number;
  framesPerSecond?: number;
  width?: number;
  height?: number;
}

// Ported from stream-video-js@87866c1d9 packages/client/src/stats/types.ts (RTCCodecStats)
export type RTCCodecStats = {
  id: string;
  timestamp: number;
  type: 'codec';
  clockRate?: number;
  mimeType: string;
  payloadType: number;
  sdpFmtpLine?: string;
  transportId?: string;
};
