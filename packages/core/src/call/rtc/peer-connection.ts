import {
  ErrorCode,
  PeerType,
  type TrackType,
  WebsocketReconnectStrategy,
} from '../../generated/sfu/video/sfu/models/models.js';
import { CallingState, type CallState } from '../call-state.js';
import type {
  AllSfuEvents,
  Dispatcher,
  SfuEventListener,
} from '../dispatcher.js';
import { NegotiationError } from '../errors.js';
import { subscribeSerially, toJSON } from '../ice-trickle-buffer.js';
import { withoutConcurrency } from '../internal/concurrency.js';
import { callLogger, type ScopedLogger } from '../internal/logger.js';
import type { MediaPlatform } from '../media-platform.js';
import type { StreamSfuClient } from '../sfu-client.js';
import { traceRTCPeerConnection } from '../stats/pc.js';
import { StatsTracer } from '../stats/stats-tracer.js';
import { Tracer } from '../stats/tracer.js';
import {
  type BasePeerConnectionOpts,
  type OnIceConnected,
  type OnNoLocalCandidates,
  type OnReconnectionNeeded,
  ReconnectReason,
} from './types.js';

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/BasePeerConnection.ts (BasePeerConnection)
/** A base class for the `Publisher` and `Subscriber` classes. */
export abstract class BasePeerConnection {
  protected readonly logger: ScopedLogger;
  protected readonly peerType: PeerType;
  protected readonly pc: RTCPeerConnection;
  protected readonly state: CallState;
  protected readonly dispatcher: Dispatcher;
  protected tag: string;
  protected sfuClient: StreamSfuClient;

  protected onReconnectionNeeded: OnReconnectionNeeded | undefined;
  private onIceConnected: OnIceConnected | undefined;
  private onNoLocalCandidates: OnNoLocalCandidates | undefined;
  private readonly iceRestartDelay: number;
  private iceHasEverConnected = false;
  private localCandidatesGathered = 0;
  private iceRestartTimeout: ReturnType<typeof setTimeout> | undefined;
  private preConnectStuckTimeout: ReturnType<typeof setTimeout> | undefined;
  private noLocalCandidatesTimeout: ReturnType<typeof setTimeout> | undefined;
  protected isIceRestarting = false;
  protected isDisposed = false;

  protected trackIdToTrackType = new Map<string, TrackType>();

  readonly tracer: Tracer | undefined;
  readonly stats: StatsTracer;

  private subscriptions: (() => void)[] = [];
  private unsubscribeIceTrickle: (() => void) | undefined;
  protected readonly lock = Math.random().toString(36).slice(2);

  protected constructor(
    peerType: PeerType,
    {
      platform,
      sfuClient,
      connectionConfig,
      state,
      dispatcher,
      onReconnectionNeeded,
      onIceConnected,
      onNoLocalCandidates,
      tag,
      enableTracing,
      iceRestartDelay = 2500,
      statsTimestampDriftThresholdMs = 0,
    }: BasePeerConnectionOpts,
  ) {
    this.peerType = peerType;
    this.sfuClient = sfuClient;
    this.state = state;
    this.dispatcher = dispatcher;
    this.iceRestartDelay = iceRestartDelay;
    this.tag = tag;
    this.onReconnectionNeeded = onReconnectionNeeded;
    this.onIceConnected = onIceConnected;
    this.onNoLocalCandidates = onNoLocalCandidates;
    this.logger = callLogger(
      peerType === PeerType.SUBSCRIBER ? 'Subscriber' : 'Publisher',
      [tag],
    );
    this.pc = this.createPeerConnection(platform, connectionConfig);
    this.stats = new StatsTracer(
      this.pc,
      peerType,
      this.trackIdToTrackType,
      statsTimestampDriftThresholdMs,
    );
    if (enableTracing) {
      this.tracer = new Tracer(
        `${tag}-${peerType === PeerType.SUBSCRIBER ? 'sub' : 'pub'}`,
      );
      this.tracer.trace('create', {
        url: sfuClient.edgeName,
        ...connectionConfig,
      });
      traceRTCPeerConnection(this.pc, this.tracer.trace);
    }
  }

  private createPeerConnection = (
    platform: MediaPlatform,
    connectionConfig?: RTCConfiguration,
  ) => {
    const config: RTCConfiguration = { ...connectionConfig };
    const pc = platform.createPeerConnection(config);
    pc.addEventListener('icecandidate', this.onIceCandidate);
    pc.addEventListener('icecandidateerror', this.onIceCandidateError);
    pc.addEventListener(
      'iceconnectionstatechange',
      this.onIceConnectionStateChange,
    );
    pc.addEventListener('icegatheringstatechange', this.onIceGatherChange);
    pc.addEventListener('signalingstatechange', this.onSignalingChange);
    pc.addEventListener('connectionstatechange', this.onConnectionStateChange);
    return pc;
  };

  /** Disposes the `RTCPeerConnection` instance. */
  async dispose(): Promise<void> {
    this.isDisposed = true;
    this.detachEventHandlers();
    this.pc.close();
    this.tracer?.dispose();
  }

  /**
   * Detaches the event handlers from the `RTCPeerConnection`, and silences its callbacks and
   * pending timers, so a replaced instance can't act on the call while it's kept alive.
   */
  detachEventHandlers() {
    clearTimeout(this.iceRestartTimeout);
    this.iceRestartTimeout = undefined;
    clearTimeout(this.preConnectStuckTimeout);
    this.preConnectStuckTimeout = undefined;
    clearTimeout(this.noLocalCandidatesTimeout);
    this.noLocalCandidatesTimeout = undefined;
    this.onReconnectionNeeded = undefined;
    this.onIceConnected = undefined;
    this.onNoLocalCandidates = undefined;
    const pc = this.pc;
    pc.removeEventListener('icecandidate', this.onIceCandidate);
    pc.removeEventListener('icecandidateerror', this.onIceCandidateError);
    pc.removeEventListener('signalingstatechange', this.onSignalingChange);
    pc.removeEventListener(
      'iceconnectionstatechange',
      this.onIceConnectionStateChange,
    );
    pc.removeEventListener('icegatheringstatechange', this.onIceGatherChange);
    pc.removeEventListener(
      'connectionstatechange',
      this.onConnectionStateChange,
    );
    this.unsubscribeIceTrickle?.();
    this.subscriptions.forEach((unsubscribe) => unsubscribe());
    this.subscriptions = [];
  }

  /** Performs an ICE restart on the `RTCPeerConnection`. */
  protected abstract restartIce(): Promise<void>;

  /**
   * Attempts to restart ICE on the `RTCPeerConnection`, in the background.
   *
   * Deviation (approved): a FAST strategy is still requested on PARTICIPANT_SIGNAL_LOST, and
   * the call handles FAST as REJOIN.
   */
  protected tryRestartIce = () => {
    this.restartIce().catch((e: unknown) => {
      this.logger.error('restartICE() failed, initiating reconnect', e);
      const strategy =
        e instanceof NegotiationError &&
        e.error.code === ErrorCode.PARTICIPANT_SIGNAL_LOST
          ? WebsocketReconnectStrategy.FAST
          : WebsocketReconnectStrategy.REJOIN;
      this.onReconnectionNeeded?.(
        strategy,
        ReconnectReason.RESTART_ICE_FAILED,
        this.peerType,
      );
    });
  };

  /** Handles events one at a time: consecutive events are queued. */
  protected on = <E extends keyof AllSfuEvents>(
    event: E,
    fn: (e: AllSfuEvents[E]) => unknown,
  ): void => {
    const getTag = () => this.tag;
    const listener: SfuEventListener<E> = (e) => {
      const lockKey = this.eventLockKey(event);
      withoutConcurrency(lockKey, async () => fn(e)).catch((err: unknown) => {
        if (this.isDisposed) return;
        this.logger.warn(`Error handling ${event}`, err);
      });
    };
    this.subscriptions.push(this.dispatcher.on(event, getTag, listener));
  };

  /** The per-event `withoutConcurrency` tag serializing the handler for `event`. */
  protected eventLockKey = (event: keyof AllSfuEvents): string => {
    return `pc.${this.lock}.${event}`;
  };

  /** Appends the trickled ICE candidates to the `RTCPeerConnection`. */
  protected addTrickledIceCandidates = () => {
    // declare the ICE generation this negotiation established, so the buffer only replays
    // candidates of the current generation
    const { iceTrickleBuffer } = this.sfuClient;
    const sdp = this.pc.remoteDescription?.sdp;
    iceTrickleBuffer.updateActiveGeneration(this.peerType, sdp);

    const { subscriber, publisher } = iceTrickleBuffer;
    const buffer =
      this.peerType === PeerType.SUBSCRIBER ? subscriber : publisher;

    this.unsubscribeIceTrickle?.();
    this.unsubscribeIceTrickle = subscribeSerially(
      buffer,
      async (candidate) => {
        return this.pc.addIceCandidate(candidate).catch((e: unknown) => {
          if (this.isDisposed) return;
          this.logger.warn(`ICE candidate error`, e, candidate);
        });
      },
    );
  };

  /** Sets the SFU client to use. */
  setSfuClient = (sfuClient: StreamSfuClient) => {
    this.sfuClient = sfuClient;
    this.tag = sfuClient.tag;
  };

  /** `RTCPeerConnection.getStats()`. */
  getStats = (selector?: MediaStreamTrack | null) => {
    return this.pc.getStats(selector);
  };

  /** Maps the given track ID to the corresponding track type. */
  getTrackType = (trackId: string): TrackType | undefined => {
    return this.trackIdToTrackType.get(trackId);
  };

  /** Whether ICE has reached `connected`/`completed` at least once. */
  hasIceEverConnected = () => this.iceHasEverConnected;

  /**
   * Whether the latest ICE gathering round completed without a single local candidate, and
   * none arrived within the grace period after it.
   */
  hasNoLocalCandidates = () =>
    this.pc.iceGatheringState === 'complete' &&
    this.localCandidatesGathered === 0 &&
    !this.noLocalCandidatesTimeout;

  /** Whether neither the ICE nor the peer connection state is `failed` or `closed`. */
  isHealthy = () => {
    const failedStates = new Set<
      RTCIceConnectionState | RTCPeerConnectionState
    >(['failed', 'closed']);

    const iceState = this.pc.iceConnectionState;
    const connectionState = this.pc.connectionState;
    return !failedStates.has(iceState) && !failedStates.has(connectionState);
  };

  /** Whether ICE hasn't dropped: anything but `disconnected`, `failed` or `closed`. */
  isIceIntact = () => {
    const iceState = this.pc.iceConnectionState;
    return (
      iceState !== 'disconnected' &&
      iceState !== 'failed' &&
      iceState !== 'closed'
    );
  };

  /** Trickles a local ICE candidate to the SFU. */
  private onIceCandidate = (e: RTCPeerConnectionIceEvent) => {
    const { candidate } = e;
    if (!candidate) {
      this.logger.debug('null ice candidate');
      return;
    }
    if (candidate.candidate) {
      this.localCandidatesGathered++;
      clearTimeout(this.noLocalCandidatesTimeout);
      this.noLocalCandidatesTimeout = undefined;
    }

    const iceCandidate = toJSON(candidate);
    this.sfuClient
      .iceTrickle({ peerType: this.peerType, iceCandidate })
      .catch((err: unknown) => {
        if (this.isDisposed) return;
        this.logger.warn(`ICETrickle failed`, err);
      });
  };

  private onConnectionStateChange = async () => {
    const state = this.pc.connectionState;
    this.logger.debug(`Connection state changed`, state);
    if (this.tracer && (state === 'connected' || state === 'failed')) {
      try {
        // sample stats into the delivery chain at connect/fail; the reporter ships it
        await this.stats.takeSample();
      } catch (err) {
        this.tracer.trace('getstatsOnFailure', (err as Error).toString());
      }
    }

    // we can't recover from a failed connection state (contrary to ICE)
    if (state === 'failed') {
      const reason = this.iceHasEverConnected
        ? ReconnectReason.CONNECTION_FAILED
        : ReconnectReason.ICE_NEVER_CONNECTED;
      clearTimeout(this.preConnectStuckTimeout);
      this.preConnectStuckTimeout = undefined;
      this.onReconnectionNeeded?.(
        WebsocketReconnectStrategy.REJOIN,
        reason,
        this.peerType,
      );
      return;
    }

    this.handleConnectionStateUpdate(state);
  };

  private onIceConnectionStateChange = () => {
    const state = this.pc.iceConnectionState;
    this.logger.debug(`ICE connection state changed`, state);
    this.handleConnectionStateUpdate(state);
  };

  private handleConnectionStateUpdate = (
    state: RTCIceConnectionState | RTCPeerConnectionState,
  ) => {
    // fire `onIceConnected` once per peer-connection lifetime, the first time ICE connects
    if (
      (state === 'connected' || state === 'completed') &&
      !this.iceHasEverConnected
    ) {
      this.iceHasEverConnected = true;
      this.onIceConnected?.(this.peerType);
    }

    const { callingState } = this.state;
    if (callingState === CallingState.OFFLINE) return;
    if (callingState === CallingState.RECONNECTING) return;

    // do nothing when ICE is restarting
    if (this.isIceRestarting) return;

    // pre-connect: a restart is futile, `failed` escalates and `disconnected` waits
    if (!this.iceHasEverConnected) {
      if (state === 'failed') {
        this.logger.info('ICE failed before connected, escalating to REJOIN');
        clearTimeout(this.preConnectStuckTimeout);
        this.preConnectStuckTimeout = undefined;
        this.onReconnectionNeeded?.(
          WebsocketReconnectStrategy.REJOIN,
          ReconnectReason.ICE_NEVER_CONNECTED,
          this.peerType,
        );
        return;
      }
      if (state === 'disconnected') {
        this.logger.info('ICE disconnected before connected, wait to recover');
        clearTimeout(this.preConnectStuckTimeout);
        this.preConnectStuckTimeout = setTimeout(() => {
          if (
            !this.iceHasEverConnected &&
            this.pc.iceConnectionState === 'disconnected'
          ) {
            this.logger.info(
              'ICE stuck in pre-connect disconnected, escalating to REJOIN',
            );
            this.onReconnectionNeeded?.(
              WebsocketReconnectStrategy.REJOIN,
              ReconnectReason.ICE_NEVER_CONNECTED,
              this.peerType,
            );
          }
        }, this.iceRestartDelay * 2);
        return;
      }
    }

    switch (state) {
      case 'failed':
        // in the `failed` state, we try to restart ICE immediately
        this.logger.info('restartICE due to failed connection');
        this.tryRestartIce();
        break;

      case 'disconnected':
        // the connection may recover by itself: restart after a delay
        this.logger.info('disconnected connection, scheduling restartICE');
        clearTimeout(this.iceRestartTimeout);
        this.iceRestartTimeout = setTimeout(() => {
          const currentState = this.pc.iceConnectionState;
          if (currentState === 'disconnected' || currentState === 'failed') {
            this.tryRestartIce();
          }
        }, this.iceRestartDelay);
        break;

      case 'connected':
      case 'completed':
        // clear any scheduled restartICE since the connection is healthy
        if (this.iceRestartTimeout) {
          this.logger.info('connected connection, canceling restartICE');
          clearTimeout(this.iceRestartTimeout);
          this.iceRestartTimeout = undefined;
        }
        // clear the pre-connect watchdog if it was armed
        clearTimeout(this.preConnectStuckTimeout);
        this.preConnectStuckTimeout = undefined;
        break;
    }
  };

  private onIceCandidateError = (e: Event) => {
    const errorMessage =
      typeof RTCPeerConnectionIceErrorEvent !== 'undefined' &&
      e instanceof RTCPeerConnectionIceErrorEvent
        ? `${e.errorCode}: ${e.errorText}`
        : e;
    this.logger.debug('ICE Candidate error', errorMessage);
  };

  private onIceGatherChange = () => {
    const state = this.pc.iceGatheringState;
    this.logger.debug(`ICE Gathering State`, state);
    if (state === 'gathering') {
      this.localCandidatesGathered = 0;
      clearTimeout(this.noLocalCandidatesTimeout);
      this.noLocalCandidatesTimeout = undefined;
    } else if (
      state === 'complete' &&
      this.localCandidatesGathered === 0 &&
      !this.iceHasEverConnected
    ) {
      clearTimeout(this.noLocalCandidatesTimeout);
      this.noLocalCandidatesTimeout = setTimeout(() => {
        this.noLocalCandidatesTimeout = undefined;
        this.logger.info('ICE gathering completed without local candidates');
        this.onNoLocalCandidates?.(this.peerType);
      }, 2000);
    }
  };

  private onSignalingChange = () => {
    this.logger.debug(`Signaling state changed`, this.pc.signalingState);
  };
}
