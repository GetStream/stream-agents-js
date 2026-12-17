import type { MediaPlatform } from '../media-platform.js';
import { removeCodecsExcept } from './sdp.js';

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/codecs.ts (getGenericSdp)
/**
 * Returns a generic SDP for the given direction.
 * We use this SDP to send it as part of our JoinRequest so that the SFU
 * can use it to determine the client's codec capabilities.
 *
 * Deviation (audio-only): stream-video-js adds a video transceiver too; an audio-only binary
 * has no video codecs to announce, so only the audio transceiver is added. The temporary peer
 * connection comes from the platform instead of the global `RTCPeerConnection`.
 *
 * @param platform the platform that creates the temporary peer connection.
 * @param direction the direction of the transceiver.
 * @param codecToKeep the codec mime type to keep (audio/opus).
 * @param fmtpProfileToKeep optional fmtp profile to keep.
 */
export const getGenericSdp = async (
  platform: MediaPlatform,
  direction: RTCRtpTransceiverDirection,
  codecToKeep: string | undefined,
  fmtpProfileToKeep: string | undefined,
): Promise<string> => {
  const tempPc = platform.createPeerConnection({});
  tempPc.addTransceiver('audio', { direction });

  const offer = await tempPc.createOffer();
  const { sdp: baseSdp = '' } = offer;
  const sdp = codecToKeep
    ? removeCodecsExcept(baseSdp, codecToKeep, fmtpProfileToKeep)
    : baseSdp;

  tempPc.getTransceivers().forEach((t) => {
    t.stop?.();
  });
  tempPc.close();
  return sdp;
};
