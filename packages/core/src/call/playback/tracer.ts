/**
 * What playback traces to: the call's `Tracer`, or whatever `AudioPlaybackContext.trace` writes
 * to. The tags and the data are stream-video-js's.
 */
export type PlaybackTracer = {
  readonly trace: (tag: string, data: unknown) => void;
};
