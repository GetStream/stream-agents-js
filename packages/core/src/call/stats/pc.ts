import type { RTCStatsDataType, Trace } from './types.js';

type TracedMethod =
  | 'createOffer'
  | 'createAnswer'
  | 'setLocalDescription'
  | 'setRemoteDescription'
  | 'addIceCandidate';

// Ported from stream-video-js@87866c1d9 packages/client/src/stats/rtc/pc.ts (traceRTCPeerConnection)
/** Traces a peer connection's events and the negotiation methods called on it. */
export const traceRTCPeerConnection = (pc: RTCPeerConnection, trace: Trace) => {
  pc.addEventListener('icecandidate', (e) => {
    trace('onicecandidate', e.candidate);
  });
  pc.addEventListener('track', (e) => {
    const streams = e.streams.map((stream) => `stream:${stream.id}`);
    trace('ontrack', `${e.track.kind}:${e.track.id} ${streams}`);
  });
  pc.addEventListener('signalingstatechange', () => {
    trace('signalingstatechange', pc.signalingState);
  });
  pc.addEventListener('iceconnectionstatechange', () => {
    trace('iceconnectionstatechange', pc.iceConnectionState);
  });
  pc.addEventListener('icegatheringstatechange', () => {
    trace('icegatheringstatechange', pc.iceGatheringState);
  });
  pc.addEventListener('connectionstatechange', () => {
    trace('connectionstatechange', pc.connectionState);
  });
  pc.addEventListener('negotiationneeded', () => {
    trace('negotiationneeded', undefined);
  });
  pc.addEventListener('datachannel', ({ channel }) => {
    trace('datachannel', [channel.id, channel.label]);
  });

  const origClose = pc.close;
  pc.close = function tracedClose(this: RTCPeerConnection) {
    trace('close', undefined);
    return origClose.call(this);
  };

  const methods: TracedMethod[] = [
    'createOffer',
    'createAnswer',
    'setLocalDescription',
    'setRemoteDescription',
    'addIceCandidate',
  ];
  const target = pc as unknown as Record<
    TracedMethod,
    ((...args: unknown[]) => Promise<unknown>) | undefined
  >;
  for (const method of methods) {
    const original = target[method];
    if (!original) continue;

    target[method] = async function tracedMethod(
      this: unknown,
      ...args: unknown[]
    ) {
      try {
        trace(method, args);
        const result = await original.apply(this, args);
        trace(`${method}OnSuccess`, result as RTCStatsDataType);
        return result;
      } catch (err) {
        trace(`${method}OnFailure`, (err as Error).toString());
        throw err;
      }
    };
  }
};
