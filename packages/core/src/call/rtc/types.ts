import type {
  AudioBitrateProfile,
  PeerType,
  PublishOption,
  WebsocketReconnectStrategy,
} from '../../generated/sfu/video/sfu/models/models.js';
import type { CallState } from '../call-state.js';
import type { Dispatcher } from '../dispatcher.js';
import type { MediaPlatform } from '../media-platform.js';
import type { StreamSfuClient } from '../sfu-client.js';

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/types.ts (ReconnectReason)
/**
 * Canonical reasons the client uses to trigger a reconnection. Free-form strings are still
 * accepted (e.g. an SFU error message), but only these influence reconnect-loop behaviour.
 */
export const ReconnectReason = {
  /** ICE never reached `connected`/`completed`, escalate to REJOIN. */
  ICE_NEVER_CONNECTED: 'ice_never_connected',
  /** RTCPeerConnection.connectionState became `failed`. */
  CONNECTION_FAILED: 'connection_failed',
  /** `restartIce()` rejected. */
  RESTART_ICE_FAILED: 'restart_ice_failed',
  /** Subscriber renegotiation kept failing, escalate to REJOIN. */
  SUBSCRIBER_NEGOTIATION_FAILED: 'subscriber_negotiation_failed',
  /** SFU `goAway` event, migrate to a new SFU. */
  GO_AWAY: 'go_away',
  /** Network came back online after going offline. */
  NETWORK_BACK_ONLINE: 'network_back_online',
  /** SFU error event with no descriptive message. */
  SFU_ERROR: 'sfu_error',
} as const;

export type ReconnectReason =
  (typeof ReconnectReason)[keyof typeof ReconnectReason] | (string & {});

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/types.ts (OnReconnectionNeeded)
export type OnReconnectionNeeded = (
  kind: WebsocketReconnectStrategy,
  reason: ReconnectReason,
  peerType: PeerType,
) => void;

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/types.ts (OnIceConnected)
export type OnIceConnected = (peerType: PeerType) => void;

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/types.ts (OnNoLocalCandidates)
export type OnNoLocalCandidates = (peerType: PeerType) => void;

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/types.ts (BasePeerConnectionOpts)
/**
 * Deviation: no `clientPublishOptions`, `e2ee`, `onPeerConnectionStateChange` (it feeds the
 * `ClientEventReporter`, not ported) or `onRemoteTrackUnmute` (first-frame telemetry, same);
 * `platform` creates the peer connection instead of the global `RTCPeerConnection`.
 */
export type BasePeerConnectionOpts = {
  platform: MediaPlatform;
  sfuClient: StreamSfuClient;
  state: CallState;
  connectionConfig?: RTCConfiguration | undefined;
  dispatcher: Dispatcher;
  onReconnectionNeeded?: OnReconnectionNeeded | undefined;
  onIceConnected?: OnIceConnected | undefined;
  onNoLocalCandidates?: OnNoLocalCandidates | undefined;
  tag: string;
  enableTracing: boolean;
  iceRestartDelay?: number | undefined;
  statsTimestampDriftThresholdMs?: number | undefined;
};

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/types.ts (TrackPublishOptions)
export type TrackPublishOptions = {
  audioBitrateProfile?: AudioBitrateProfile | undefined;
};

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/types.ts (PublishBundle)
export type PublishBundle = {
  publishOption: PublishOption;
  transceiver: RTCRtpTransceiver;
  options: TrackPublishOptions;
  negotiated?: boolean;
};
