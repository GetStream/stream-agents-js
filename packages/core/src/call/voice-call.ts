import { StateStore } from '@stream-io/state-store';

import { Timestamp } from '../generated/sfu/google/protobuf/timestamp.js';
import type { ReconnectDetails } from '../generated/sfu/video/sfu/event/events.js';
import {
  ErrorCode,
  ParticipantSource,
  PeerType,
  type PublishOption,
  TrackType,
  WebsocketReconnectStrategy,
} from '../generated/sfu/video/sfu/models/models.js';
import { type CallParticipant, CallingState, CallState } from './call-state.js';
import { getClientDetails } from './client-details.js';
import {
  CoordinatorClient,
  type Credentials,
  type JoinCallData,
  type JoinCallRequest,
  type JoinCallResponse,
  type StatsOptions,
} from './coordinator.js';
import { Dispatcher } from './dispatcher.js';
import { ErrorFromResponse, NegotiationError, SfuJoinError } from './errors.js';
import { registerEventHandlers } from './events.js';
import {
  hasPending,
  settled,
  singleFlight,
  withoutConcurrency,
} from './internal/concurrency.js';
import { callLogger } from './internal/logger.js';
import { makeSafePromise } from './internal/promise.js';
import {
  pushToIfMissing,
  retryInterval,
  SlidingWindowRateLimiter,
  sleep,
} from './internal/utils.js';
import { LocationHint } from './location.js';
import { ConfigurationError } from '../errors/configuration-error.js';
import { isAndroidChromium, isReactNative } from './internal/browsers.js';
import type { AudioPlayback, MediaPlatform } from './media-platform.js';
import { Microphone } from './microphone.js';
import { MuteStateSync } from './mute-state-sync.js';
import { CallOfflineState } from './offline.js';
import { getGenericSdp } from './rtc/codecs.js';
import { Publisher } from './rtc/publisher.js';
import { toRtcConfiguration } from './rtc/rtc-configuration.js';
import { Subscriber } from './rtc/subscriber.js';
import { isAudioTrackType } from './rtc/tracks.js';
import { type BasePeerConnectionOpts, ReconnectReason } from './rtc/types.js';
import { StreamSfuClient } from './sfu-client.js';
import { SfuStatsReporter } from './stats/sfu-stats-reporter.js';
import {
  countRemoteAudioSenders,
  createInboundAudioStallDetector,
} from './stats/inbound-audio-stall.js';
import { Tracer } from './stats/tracer.js';
import type { RTCStatsDataType } from './stats/types.js';
import type {
  VoiceCall,
  VoiceCallingState,
  VoiceCallOptions,
  VoiceCallState,
  VoiceParticipant,
} from './types.js';

/** Knobs the tests (and S5's fake SFU) turn; production code leaves them out. */
export type VoiceCallInternals = {
  /** Where the location hint is fetched from; the CDN by default. */
  readonly locationHintUrl?: string | undefined;
  /** How long the location hint may take, in ms; 2000 by default. */
  readonly locationHintTimeout?: number | undefined;
  /** How long a coordinator request may take, in ms; 5000 by default. */
  readonly coordinatorTimeout?: number | undefined;
  /** How long the SFU's `joinResponse` may take, in ms; 5000 by default. */
  readonly joinResponseTimeout?: number | undefined;
  /** How long an SFU Twirp request may take, in ms; 5000 by default. */
  readonly rpcRequestTimeout?: number | undefined;
};

const SEND_AUDIO = 'send-audio';

// Ported from stream-video-js@87866c1d9 packages/client/src/Call.ts (Call)
/**
 * One audio-only call on the SFU: stream-video-js's `Call` cut to what an audio-only agent call
 * does — the coordinator's join, the SFU's socket, two peer connections, reconnects, the
 * microphone, mute state and the stats.
 *
 * Deviations from stream-video-js (see the PR's parity table):
 * - audio-only: no video transceiver in the generic SDPs, no video publish/subscribe options,
 *   no video or screen share subscriptions, no `SUBSCRIBER_VIDEO_PAUSE` capability;
 * - a FAST reconnect is handled as a REJOIN;
 * - no `ClientEventReporter`;
 * - going offline and back follows `MediaPlatform.onNetworkChange` and always rejoins;
 * - the microphone follows `join({ muted })` and `setMuted()` instead of the call settings;
 * - a platform audio session that fails to start fails the join.
 */
export class VoiceCallClient implements VoiceCall {
  readonly cid: string;
  readonly type: string;
  readonly id: string;
  readonly state: StateStore<VoiceCallState>;

  /** @internal */
  readonly callState = new CallState();
  /** @internal */
  readonly tracer = new Tracer(null);
  readonly logger = callLogger('Call');

  private readonly platform: MediaPlatform;
  private readonly userId: string;
  private readonly apiKey: string;
  private readonly coordinator: CoordinatorClient;
  private readonly locationHint: LocationHint;
  private readonly internals: VoiceCallInternals;

  /** The event dispatcher dedicated to this call. */
  private readonly dispatcher = new Dispatcher();
  private readonly microphone: Microphone;
  private readonly muteStateSync: MuteStateSync;
  private readonly offlineState: CallOfflineState;

  private publisher: Publisher | undefined;
  private subscriber: Subscriber | undefined;
  private currentPublishOptions: PublishOption[] | undefined;
  private sfuStatsReporter: SfuStatsReporter | undefined;
  private lastStatsOptions: StatsOptions | undefined;
  private sfuClient: StreamSfuClient | undefined;
  private sfuClientTag = 0;
  private unifiedSessionId: string | undefined;
  private ownCapabilitiesSeen: string[] = [];

  private readonly reconnectConcurrencyTag = Symbol('reconnectConcurrencyTag');
  private reconnectAttempts = 0;
  private reconnectStrategy = WebsocketReconnectStrategy.UNSPECIFIED;
  private reconnectReason = '';
  private fastReconnectDeadlineSeconds: number = 0;
  private disconnectionTimeoutSeconds: number = 0;

  // 10 attempts per rolling 120 s window
  private readonly rejoinRateLimiter = new SlidingWindowRateLimiter(10, 120000);
  // backstop for slow REJOIN loops: 20 attempts per rolling 30 min window
  private readonly rejoinLongWindowRateLimiter = new SlidingWindowRateLimiter(
    20,
    30 * 60 * 1000,
  );
  // in-flight `doJoin` runs, awaited before acting on peer connections without local candidates
  private readonly joinTasks = new Set<Promise<void>>();
  private noLocalCandidatesCheckScheduled = false;
  // "network doesn't support WebRTC" detector
  private maxIceFailuresWithoutConnect = 2;
  private iceFailuresWithoutConnect = 0;
  // consecutive-negotiation-failure detector
  private maxConsecutiveNegotiationFailures = 3;
  private consecutiveNegotiationFailures = 0;
  // the order of publishing tracks, to restore them after a reconnection
  private trackPublishOrder: TrackType[] = [];
  private joinCallData: JoinCallData | undefined;
  private hasJoinedOnce = false;
  private audioSessionStarted = false;
  private leaveGeneration = 0;
  private leavesInProgress = 0;
  private credentials: Credentials | undefined;
  private initialized = false;
  private readonly joinLeaveConcurrencyTag = Symbol('joinLeaveConcurrencyTag');
  private readonly ownCapabilitiesTag = Symbol('ownCapabilities');
  private pendingSubscriptionUpdate: ReturnType<typeof setTimeout> | undefined;
  private readonly remoteAudio = new Map<
    string,
    { stream: MediaStream; detach: () => void; publishes: boolean }
  >();
  /**
   * Plays the remote audio where the platform does not do it by itself, as in a browser:
   * stream-video-js's `DynascaleManager` audio half. Undefined on React Native.
   */
  private readonly playback: AudioPlayback | undefined;
  /** Stops the inbound audio stall detector of the current join. */
  private stopInboundAudioStallDetector: (() => void) | undefined;
  /** Whether `join()` turns the microphone on: its `muted`, or the latest `setMuted()`. */
  private mutedIntent: boolean | undefined;

  /** Hooks run when the call is left, e.g. to remove event handlers. */
  private readonly leaveCallHooks: Set<() => void> = new Set();

  constructor(options: VoiceCallOptions, internals: VoiceCallInternals = {}) {
    const { type, id, credentials, platform } = options;
    this.type = type;
    this.id = id;
    this.cid = `${type}:${id}`;
    this.platform = platform;
    this.userId = credentials.userId;
    this.apiKey = credentials.apiKey;
    this.internals = internals;
    this.coordinator = new CoordinatorClient({
      baseURL: credentials.baseUrl,
      apiKey: credentials.apiKey,
      userId: credentials.userId,
      token: credentials.token,
      ...(internals.coordinatorTimeout !== undefined && {
        timeout: internals.coordinatorTimeout,
      }),
    });
    this.locationHint = new LocationHint(
      internals.locationHintUrl,
      internals.locationHintTimeout,
    );
    this.offlineState = new CallOfflineState({
      state: this.callState,
      logger: this.logger,
      isLeaving: () => this.leavesInProgress > 0,
      hasPendingReconnect: () => hasPending(this.reconnectConcurrencyTag),
      discardSfuConnection: () =>
        this.sfuClient?.close(
          StreamSfuClient.DISPOSE_OLD_SOCKET,
          'Closing WS to reconnect after going online',
        ),
      reconnect: this.reconnectAfterOffline,
      setStatsPaused: (paused) =>
        paused ? this.sfuStatsReporter?.stop() : this.sfuStatsReporter?.start(),
    });

    this.callState.setCallingState(CallingState.IDLE);

    const getCallingState = () => this.callState.callingState;
    this.microphone = new Microphone(
      {
        get callingState() {
          return getCallingState();
        },
        publish: (stream, trackType) => this.publish(stream, trackType),
        stopPublish: (...trackTypes) => this.stopPublish(...trackTypes),
        refreshPublishedTrack: async (trackType) =>
          this.publisher?.refreshTrack(trackType),
        isPublishing: (trackType) => !!this.publisher?.isPublishing(trackType),
        canPublish: (trackType) => this.canPublish(trackType),
      },
      platform,
    );
    this.muteStateSync = new MuteStateSync(
      this.cid,
      this.callState,
      () => this.sfuClient,
      (trackType) => !!this.publisher?.isPublishing(trackType),
    );

    this.playback = platform.createAudioPlayback?.({
      trace: (tag, data) => this.tracer.trace(tag, data as RTCStatsDataType),
      callSettings: () => this.callState.settings,
      watchCallSettings: (listener) =>
        this.callState.store.subscribeWithSelector(
          (s) => ({ settings: s.settings }),
          listener,
        ),
    });

    this.state = new StateStore<VoiceCallState>(this.project());
    this.callState.store.subscribe(() => this.state.next(this.project()));
    this.microphone.state.subscribe(() => this.state.next(this.project()));
    this.playback?.state.subscribe(() => this.state.next(this.project()));

    // Ported from stream-video-js@beec92140 packages/client/src/Call.ts (the microphone's release)
    // on iOS, a released mic restarts the silent audio element
    let hadMicrophoneStream = false;
    this.microphone.state.subscribe(({ mediaStream, enabled }) => {
      if (mediaStream) {
        hadMicrophoneStream = true;
      } else if (hadMicrophoneStream && !enabled) {
        hadMicrophoneStream = false;
        this.playback?.microphoneReleased();
      }
    });

    // Deviation: a page that captures may play audio without a gesture in WebKit, so what was
    // blocked before the microphone came on, as when joined muted, is played once it is.
    this.microphone.state.subscribeWithSelector(
      ({ enabled }) => ({ enabled }),
      ({ enabled }) => {
        if (!enabled || !this.state.getLatestValue().isAudioBlocked) return;
        this.resumeAudio().catch((err: unknown) => {
          this.logger.warn('Failed to play what was blocked', err);
        });
      },
    );
  }

  /**
   * How loud the participant `sessionId` is now, from 0 to 1, as this device hears them: with
   * Web Audio in a browser. Null where it can't be measured, as on React Native.
   */
  remoteAudioLevel = (sessionId: string): number | null =>
    this.playback?.remoteLevel(sessionId) ?? null;

  /**
   * Plays the remote audio that the browser's autoplay policy blocked, as stream-video-js's
   * `call.resumeAudio()` does. Call it from a user gesture; any click, tap or key press on the
   * page does it too. Nothing to do on React Native.
   */
  resumeAudio = async (): Promise<void> => {
    await this.playback?.resume();
  };

  /**
   * Plays the remote audio on the output device `deviceId`, or the browser's default with
   * `undefined`. Rejects where the platform can't pick one: React Native, which follows the
   * audio route, and a browser without `setSinkId`, such as iOS Safari.
   * A device the browser then refuses, such as one unplugged, is logged rather than rejected,
   * as Stream Video does, and `audioOutput` still names it.
   */
  setAudioOutput = async (deviceId: string | undefined): Promise<void> => {
    if (!this.playback) {
      throw new ConfigurationError(
        'this platform plays the call on the output it picks itself',
      );
    }
    await this.playback.setOutputDevice(deviceId);
  };

  /**
   * Keeps remote audio able to play without another user gesture: on iOS, a silent element
   * plays. Call it from a user gesture, such as the tap that starts a call; `join` calls it too.
   */
  keepAudioUnlocked = (): void => {
    this.playback?.keepUnlocked();
  };

  // --- VoiceCall ---

  /**
   * Joins the call, starts the platform's audio session, then turns the microphone on unless
   * `muted` (or `setMuted(true)` since). An audio session that fails leaves the call and
   * rejects the join with its error. A microphone that fails leaves the call joined and muted,
   * as stream-video-js's `applyDeviceConfig` does: the call is still heard. A join asked for
   * while another is under way gets that one's promise, as stream-video-js's `join` is a
   * `singleFlight`.
   */
  join = singleFlight(
    async (
      options: { readonly create?: boolean; readonly muted?: boolean } = {},
    ): Promise<void> => {
      const { create, muted } = options;
      if (muted !== undefined) this.mutedIntent = muted;
      // a leave asked for from here on supersedes this join, even before it has set LEFT
      const joinLeaveGeneration = this.leaveGeneration;
      const supersededByLeave = () =>
        this.leaveGeneration !== joinLeaveGeneration || this.hasLeft();
      // Ported from stream-video-js@beec92140 packages/client/src/Call.ts (join)
      // A duplicate join on a live call is refused before the unlock, so the release below
      // never lets go of the live call's.
      const { callingState } = this.callState;
      if ([CallingState.JOINED, CallingState.JOINING].includes(callingState)) {
        throw new Error(`Illegal State: call.join() shall be called only once`);
      }
      this.playback?.keepUnlocked();
      try {
        await this.joinCall(create !== undefined ? { create } : {});
      } catch (error) {
        this.playback?.releaseUnlock();
        throw error;
      }
      if (supersededByLeave()) return;
      try {
        await this.startAudioSession(joinLeaveGeneration);
      } catch (err) {
        // a leave that superseded this join wins
        if (supersededByLeave()) return;
        this.logger.warn('Failed to start the audio session', err);
        await this.leave({ reason: 'audio session failed' }).catch(
          (e: unknown) => {
            this.logger.warn(
              'Failed to leave after the audio session failed',
              e,
            );
          },
        );
        throw err;
      }
      if (supersededByLeave()) return;
      try {
        // a microphone turned on while joining waits for JOINED: publish it now, as
        // stream-video-js's `applyDeviceConfig({ publish: true })` does after the join
        await this.microphone.syncPublishedStream();
        if (supersededByLeave()) return;
        const turnOn = !(this.mutedIntent ?? false);
        if (!turnOn || this.microphone.enabled) return;
        if (!this.canPublish(TrackType.AUDIO)) return;
        await this.microphone.enable();
      } catch (err) {
        this.logger.warn('Mic init failed', err);
      }
    },
  );

  // TypeScript keeps a `callingState` check's narrowing across the awaits in `join()`
  private hasLeft = () => this.callState.callingState === CallingState.LEFT;

  /**
   * Starts the platform's audio session once per join, before the first publish; a rejection
   * fails the join. Deviation (approved): stream-video-js starts its native call manager
   * without waiting, so a call without audio carries on unnoticed. Rejoins and migrations
   * don't start it again.
   *
   * `joinLeaveGeneration` is the join's: a leave asked for since the join began, which may not
   * have set LEFT yet, means not starting it, or stopping it once started, as that leave may
   * already be past stopping it.
   */
  private startAudioSession = async (joinLeaveGeneration: number) => {
    const session = this.platform.audioSession;
    if (!session || this.audioSessionStarted) return;
    if (this.leaveGeneration !== joinLeaveGeneration) return;
    await session.start();
    if (this.leaveGeneration !== joinLeaveGeneration) {
      // a leave ran while the session started, and found nothing to stop
      await session.stop().catch((err: unknown) => {
        this.logger.warn('Failed to stop the audio session', err);
      });
      return;
    }
    this.audioSessionStarted = true;
  };

  setMuted = async (muted: boolean) => {
    // what `join()` turns the microphone to, also when asked for while it joins
    this.mutedIntent = muted;
    const { callingState } = this.callState;
    if (
      callingState === CallingState.IDLE ||
      callingState === CallingState.LEFT
    ) {
      return;
    }
    if (muted) {
      await this.microphone.disable();
      return;
    }
    // Not even captured where the call's capabilities, once known, don't allow sending audio:
    // `publish` would refuse it anyway, after the device had been opened.
    const { ownCapabilities } = this.callState;
    if (ownCapabilities.length > 0 && !this.canPublish(TrackType.AUDIO)) {
      throw new Error(`No permission to publish ${TrackType[TrackType.AUDIO]}`);
    }
    await this.microphone.enable();
  };

  /**
   * Leaves the call. A leave asked for while another is under way waits for it; one asked for
   * once the call is left rejects with `Cannot leave call that has already been left.`, as
   * stream-video-js's `Call.leave` does.
   */
  leave = async ({ reason }: { readonly reason?: string } = {}) => {
    await this.leaveCall(reason !== undefined ? { message: reason } : {});
  };

  // --- projection to VoiceCallState ---

  private project = (): VoiceCallState => {
    const { callingState, participants } =
      this.callState.store.getLatestValue();
    const voiceParticipants = participants.map(toVoiceParticipant);
    return {
      callingState: toVoiceCallingState(callingState),
      participants: voiceParticipants,
      localParticipant: voiceParticipants.find((p) => p.isLocal),
      isMuted: !this.microphone.enabled,
      isAudioBlocked: this.playback?.state.getLatestValue().isBlocked ?? false,
      audioOutput: this.playback?.state.getLatestValue().outputDeviceId,
    };
  };

  // --- setup ---

  // Ported from stream-video-js@87866c1d9 packages/client/src/Call.ts (setup)
  private setup = async () => {
    await withoutConcurrency(this.joinLeaveConcurrencyTag, async () => {
      if (this.initialized) return;

      this.leaveCallHooks.add(
        this.dispatcher.on('changePublishOptions', '*', (event) => {
          this.currentPublishOptions = event.publishOptions;
        }),
      );

      this.leaveCallHooks.add(
        registerEventHandlers(
          {
            state: this.callState,
            logger: this.logger,
            hasPermission: (capability) =>
              this.callState.ownCapabilities.includes(capability),
            leave: (options) => this.leaveCall(options),
            disableMicrophone: () => this.microphone.disable(),
          },
          this.dispatcher,
        ),
      );
      this.registerEffects();
      this.registerReconnectHandlers();

      if (this.callState.callingState === CallingState.LEFT) {
        this.callState.setCallingState(CallingState.IDLE);
      }

      this.initialized = true;
    });
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/Call.ts (registerEffects)
  private registerEffects = () => {
    this.leaveCallHooks.add(
      // handle the case when the user permissions are modified
      this.callState.store.subscribeWithSelector(
        (s) => [s.ownCapabilities, s.callGrants] as const,
        () => {
          const ownCapabilities = this.callState.ownCapabilities;
          if (isShallowArrayEqual(ownCapabilities, this.ownCapabilitiesSeen))
            return;
          this.ownCapabilitiesSeen = ownCapabilities;
          withoutConcurrency(this.ownCapabilitiesTag, () =>
            this.handleOwnCapabilitiesUpdated(),
          ).catch(() => undefined);
        },
      ),
    );

    // remote audio goes to the platform's output
    this.leaveCallHooks.add(
      this.callState.store.subscribeWithSelector(
        (s) => [s.participants] as const,
        ([participants]) => this.syncRemoteAudio(participants),
      ),
    );
    this.leaveCallHooks.add(() => this.syncRemoteAudio([]));
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/Call.ts (handleOwnCapabilitiesUpdated)
  private handleOwnCapabilitiesUpdated = async () => {
    if (!this.publisher) return;
    // check if the user still has publishing permissions and stop publishing if not
    if (this.canPublish(TrackType.AUDIO)) return;
    try {
      if (this.microphone.enabled) await this.microphone.disable();
    } catch (err) {
      this.logger.error(
        `Can't disable mic/camera/screenshare after revoked permissions`,
        err,
      );
    }
  };

  /**
   * Hands each remote participant's audio stream to the playback, and takes it back; a
   * participant who publishes audio again has a paused element played again, as
   * stream-video-js's `bindAudioElement` does.
   */
  private syncRemoteAudio = (participants: CallParticipant[]) => {
    const playback = this.playback;
    if (!playback) return;
    const current = new Map<
      string,
      { stream: MediaStream; publishes: boolean }
    >();
    for (const p of participants) {
      if (p.isLocalParticipant || !p.audioStream) continue;
      current.set(p.sessionId, {
        stream: p.audioStream,
        publishes: p.publishedTracks.includes(TrackType.AUDIO),
      });
    }
    for (const [sessionId, entry] of this.remoteAudio) {
      const now = current.get(sessionId);
      if (now?.stream === entry.stream) {
        if (now.publishes && !entry.publishes) playback.republished(sessionId);
        entry.publishes = now.publishes;
        continue;
      }
      // a new stream replaces the old one in the same element, by the attach below
      if (!now) entry.detach();
      this.remoteAudio.delete(sessionId);
    }
    for (const [sessionId, { stream, publishes }] of current) {
      if (this.remoteAudio.has(sessionId)) continue;
      try {
        this.remoteAudio.set(sessionId, {
          stream,
          publishes,
          detach: playback.attach(stream, sessionId),
        });
      } catch (err) {
        this.logger.warn('Failed to attach remote audio', err);
      }
    }
  };

  private canPublish = (trackType: TrackType) =>
    trackType === TrackType.AUDIO &&
    this.callState.ownCapabilities.includes(SEND_AUDIO);

  // --- leave ---

  // Ported from stream-video-js@87866c1d9 packages/client/src/Call.ts (leave)
  private leaveCall = async ({ message }: { message?: string } = {}) => {
    if (this.callState.callingState === CallingState.LEFT) {
      throw new Error('Cannot leave call that has already been left.');
    }

    // before the first await: `reconnect()` reads it to tell a teardown from a live call
    this.leavesInProgress += 1;
    await withoutConcurrency(this.joinLeaveConcurrencyTag, async () => {
      const callingState = this.callState.callingState;

      if (callingState === CallingState.LEFT) {
        return;
      }

      this.leaveGeneration += 1;

      // stream-video-js "waits until JOINED" here with a subscription to `callingState$`, a
      // BehaviorSubject that replays JOINING at once, so the wait settles right away: the join
      // in flight sees the leave through `supersededByLeave()` instead. Kept as it behaves.
      if (callingState === CallingState.JOINING) {
        await Promise.resolve();
      }

      // release a reconnect waiting for the network; it sees the leave and stops
      this.offlineState.dispose();

      const leaveReason = message ?? 'user is leaving the call';
      this.tracer.trace('call.leaveReason', leaveReason);
      // await the final sample, taken from the still-live peer connections
      await this.sfuStatsReporter?.flush();
      this.sfuStatsReporter?.stop();
      this.sfuStatsReporter = undefined;
      this.lastStatsOptions = undefined;

      await this.subscriber?.dispose();
      this.subscriber = undefined;

      await this.publisher?.dispose();
      this.publisher = undefined;

      await this.sfuClient?.leaveAndClose(leaveReason);
      this.sfuClient = undefined;
      clearTimeout(this.pendingSubscriptionUpdate);
      this.pendingSubscriptionUpdate = undefined;

      this.callState.setCallingState(CallingState.LEFT);
      this.callState.setParticipants([]);
      this.callState.removeAllOrphanedTracks();

      // reset the reconnect accumulators, so a later join starts with a fresh budget
      this.rejoinRateLimiter.reset();
      this.rejoinLongWindowRateLimiter.reset();
      this.iceFailuresWithoutConnect = 0;
      this.consecutiveNegotiationFailures = 0;
      this.reconnectStrategy = WebsocketReconnectStrategy.UNSPECIFIED;
      this.reconnectReason = '';
      this.reconnectAttempts = 0;

      // call all leave call hooks, e.g. to clean up event handlers
      this.leaveCallHooks.forEach((hook) => hook());
      this.leaveCallHooks.clear();
      this.stopInboundAudioStallDetector?.();
      this.stopInboundAudioStallDetector = undefined;
      await this.playback?.dispose();
      this.initialized = false;
      this.hasJoinedOnce = false;
      this.unifiedSessionId = undefined;
      this.credentials = undefined;
      this.ownCapabilitiesSeen = [];

      if (this.audioSessionStarted) {
        this.platform.audioSession?.stop().catch((err: unknown) => {
          this.logger.warn('Failed to stop the audio session', err);
        });
      }
      this.audioSessionStarted = false;

      // the microphone's `stopOnLeave`
      await this.microphone.disable(true);
    }).finally(() => {
      this.leavesInProgress -= 1;
    });
  };

  // --- join ---

  // Ported from stream-video-js@87866c1d9 packages/client/src/Call.ts (join)
  private joinCall = singleFlight(
    async ({
      maxJoinRetries = 3,
      ...data
    }: JoinCallData & { maxJoinRetries?: number } = {}) => {
      const callingState = this.callState.callingState;

      // a duplicate join on a live call is refused without tearing that call down
      if ([CallingState.JOINED, CallingState.JOINING].includes(callingState)) {
        throw new Error(`Illegal State: call.join() shall be called only once`);
      }

      // a leave() landing at any point from here on supersedes this join
      const joinLeaveGeneration = this.leaveGeneration;
      const supersededByLeave = () =>
        this.leaveGeneration !== joinLeaveGeneration;

      await this.setup();
      if (supersededByLeave()) {
        this.logger.debug('Join superseded by leave; not registering');
        return;
      }

      // count the join failures per SFU; at 2, `migrating_from` asks for another SFU
      const sfuJoinFailures = new Map<string, number>();
      const joinData: JoinCallData = data;
      maxJoinRetries = Math.max(maxJoinRetries, 1);
      for (let attempt = 0; attempt < maxJoinRetries; attempt++) {
        // also covers a leave that lands during the backoff below
        if (supersededByLeave()) {
          this.logger.debug('Join superseded by leave; not attempting');
          return;
        }
        try {
          this.logger.trace(`Joining call (${attempt})`, this.cid);
          await this.doJoin(data);
          delete joinData.migrating_from;
          delete joinData.migrating_from_list;
          return;
        } catch (err) {
          if (supersededByLeave()) {
            this.logger.debug('Join superseded by leave; not retrying');
            return;
          }
          this.logger.warn(`Failed to join call (${attempt})`, this.cid);
          if (
            (err instanceof ErrorFromResponse && err.unrecoverable) ||
            (err instanceof SfuJoinError && err.unrecoverable)
          ) {
            throw err;
          }

          const switchSfu =
            err instanceof SfuJoinError &&
            SfuJoinError.isJoinErrorCode(err.errorEvent);

          const sfuId = this.credentials?.server.edge_name;
          if (sfuId) {
            const failures = (sfuJoinFailures.get(sfuId) || 0) + 1;
            sfuJoinFailures.set(sfuId, failures);
            if (switchSfu || failures >= 2) {
              joinData.migrating_from = sfuId;
              joinData.migrating_from_list = Array.from(sfuJoinFailures.keys());
            }
          }

          if (attempt === maxJoinRetries - 1) {
            throw err;
          }
        }
        await sleep(retryInterval(attempt));
      }
    },
  );

  // Ported from stream-video-js@87866c1d9 packages/client/src/Call.ts (doJoin)
  private doJoin = async (data?: JoinCallData): Promise<void> => {
    const task = this.performJoin(data);
    this.joinTasks.add(task);
    try {
      await task;
    } finally {
      this.joinTasks.delete(task);
    }
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/Call.ts (performJoin)
  private performJoin = async (data?: JoinCallData): Promise<void> => {
    const connectStartTime = Date.now();
    const callingState = this.callState.callingState;
    const joinLeaveGeneration = this.leaveGeneration;
    const supersededByLeave = () =>
      this.leaveGeneration !== joinLeaveGeneration;

    this.joinCallData = data;

    this.logger.debug('Starting join flow');
    this.callState.setCallingState(CallingState.JOINING);

    const performingMigration =
      this.reconnectStrategy === WebsocketReconnectStrategy.MIGRATE;
    const performingRejoin =
      this.reconnectStrategy === WebsocketReconnectStrategy.REJOIN;

    let statsOptions = this.lastStatsOptions;
    let credentials = this.credentials;
    if (
      !credentials ||
      !statsOptions ||
      performingRejoin ||
      performingMigration ||
      data?.migrating_from
    ) {
      try {
        const joinResponse = await this.doJoinRequest(data);
        if (!joinResponse || supersededByLeave()) {
          this.logger.debug(
            'Join superseded by leave; not creating SFU client',
          );
          return;
        }
        credentials = this.credentials = joinResponse.credentials;
        statsOptions = joinResponse.stats_options;
        this.lastStatsOptions = statsOptions;
      } catch (error) {
        if (supersededByLeave()) return;
        // prevent triggering reconnect flow if the state is OFFLINE
        const avoidRestoreState =
          this.callState.callingState === CallingState.OFFLINE;

        if (!avoidRestoreState) {
          // restore the previous call state if the join-flow fails
          this.callState.setCallingState(callingState);
        }
        throw error;
      }
    }

    const previousSfuClient = this.sfuClient;
    const previousSessionId = previousSfuClient?.sessionId;
    const isWsHealthy = !!previousSfuClient?.isHealthy;
    const sfuClient: StreamSfuClient =
      performingRejoin ||
      performingMigration ||
      !isWsHealthy ||
      !previousSfuClient
        ? new StreamSfuClient({
            tag: String(this.sfuClientTag++),
            cid: this.cid,
            dispatcher: this.dispatcher,
            credentials,
            userId: this.userId,
            apiKey: this.apiKey,
            enableTracing: statsOptions.enable_rtc_stats,
            joinResponseTimeout: this.internals.joinResponseTimeout,
            rpcRequestTimeout: this.internals.rpcRequestTimeout,
            // a new session_id is necessary for the REJOIN strategy
            sessionId: performingRejoin
              ? undefined
              : (previousSessionId ?? this.unifiedSessionId),
            onSignalClose: (reason) =>
              this.handleSfuSignalClose(sfuClient, reason),
          })
        : previousSfuClient;
    this.sfuClient = sfuClient;
    this.unifiedSessionId ??= sfuClient.sessionId;

    const clientDetails = await getClientDetails(this.platform);
    // no JoinRequest when reusing an existing healthy SFU client
    if (previousSfuClient !== sfuClient) {
      // throw-away SDPs the SFU uses to determine the client's capabilities
      if (supersededByLeave()) {
        this.logger.debug('Join superseded by leave; skipping codec detection');
        return;
      }
      const [subscriberSdp, publisherSdp] = await Promise.all([
        getGenericSdp(this.platform, 'recvonly', undefined, undefined),
        getGenericSdp(this.platform, 'sendonly', undefined, undefined),
      ]);
      if (supersededByLeave()) {
        this.logger.debug('Join superseded by leave; not joining SFU');
        return;
      }
      const isReconnecting =
        this.reconnectStrategy !== WebsocketReconnectStrategy.UNSPECIFIED;
      const reconnectDetails = isReconnecting
        ? this.getReconnectDetails(
            previousSfuClient?.edgeName,
            previousSessionId,
          )
        : undefined;
      // audio-only: no preferred (video) publish or subscribe options
      const preferredPublishOptions = !isReconnecting
        ? []
        : this.currentPublishOptions || [];

      const unifiedSessionId = this.unifiedSessionId;
      try {
        const { callState, fastReconnectDeadlineSeconds, publishOptions } =
          await sfuClient.join({
            unifiedSessionId,
            subscriberSdp,
            publisherSdp,
            clientDetails,
            // FAST is handled as REJOIN
            fastReconnect: false,
            ...(reconnectDetails && { reconnectDetails }),
            preferredPublishOptions,
            preferredSubscribeOptions: [],
            capabilities: [],
            source: ParticipantSource.WEBRTC_UNSPECIFIED,
          });
        if (supersededByLeave()) {
          this.logger.debug(
            'Join superseded by leave; not applying SFU response',
          );
          return;
        }

        this.currentPublishOptions = publishOptions;
        this.fastReconnectDeadlineSeconds = fastReconnectDeadlineSeconds;
        if (callState) {
          this.callState.updateFromSfuCallState(
            callState,
            sfuClient.sessionId,
            reconnectDetails,
          );
        }
      } catch (error) {
        if (supersededByLeave()) {
          this.logger.debug('Join superseded by leave; ignoring SFU failure');
          return;
        }
        this.logger.warn('Join SFU request failed', error);
        sfuClient.close(
          StreamSfuClient.JOIN_FAILED,
          'Join request failed, connection considered unhealthy',
        );
        // restore the previous call state if the join-flow fails
        this.callState.setCallingState(callingState);
        throw error;
      }
    }

    // a leave while this join was in flight: don't set JOINED or set up the peer connections
    if (supersededByLeave()) {
      this.logger.debug('Join superseded by leave; aborting join flow');
      return;
    }

    if (!performingMigration) {
      // in MIGRATION, `JOINED` is set in `this.reconnectMigrate()`
      this.callState.setCallingState(CallingState.JOINED);
      this.muteStateSync.flush().catch((err: unknown) => {
        this.logger.warn('Failed to send the kept mute state', err);
      });
    }
    this.hasJoinedOnce = true;

    const connectionConfig = toRtcConfiguration(credentials.ice_servers);
    await this.initPublisherAndSubscriber({
      sfuClient,
      connectionConfig,
      clientDetails,
      statsOptions,
      publishOptions: this.currentPublishOptions || [],
      closePreviousInstances: !performingMigration,
      unifiedSessionId: this.unifiedSessionId,
    });
    if (supersededByLeave()) {
      this.logger.debug('Join superseded by leave; not completing join flow');
      return;
    }

    // only track the connection time when this isn't a reconnection
    if (!performingRejoin && !performingMigration) {
      this.sfuStatsReporter?.sendConnectionTime(
        (Date.now() - connectStartTime) / 1000,
      );
    }

    if (performingRejoin && isWsHealthy) {
      const strategy = WebsocketReconnectStrategy[this.reconnectStrategy];
      await previousSfuClient?.leaveAndClose(
        `Closing previous WS after reconnect with strategy: ${strategy}`,
      );
    } else if (!isWsHealthy) {
      previousSfuClient?.close(
        StreamSfuClient.DISPOSE_OLD_SOCKET,
        'Closing unhealthy WS after reconnect',
      );
    }

    // reset the reconnect strategy to unspecified after a successful reconnection
    this.reconnectStrategy = WebsocketReconnectStrategy.UNSPECIFIED;
    this.reconnectReason = '';
    // a successful SFU join handshake resets the consecutive-negotiation counter
    this.consecutiveNegotiationFailures = 0;

    this.logger.info(`Joined call ${this.cid}`);
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/Call.ts (getReconnectDetails)
  private getReconnectDetails = (
    migratingFromSfuId: string | undefined,
    previousSessionId: string | undefined,
  ): ReconnectDetails => {
    const strategy = this.reconnectStrategy;
    const performingRejoin = strategy === WebsocketReconnectStrategy.REJOIN;
    const announcedTracks =
      this.publisher?.getAnnouncedTracksForReconnect() || [];
    return {
      strategy,
      announcedTracks,
      // audio-only: audio is never subscribed explicitly
      subscriptions: [],
      reconnectAttempt: this.reconnectAttempts,
      fromSfuId: migratingFromSfuId || '',
      previousSessionId: performingRejoin ? previousSessionId || '' : '',
      reason: this.reconnectReason,
    };
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/Call.ts (initPublisherAndSubscriber)
  private initPublisherAndSubscriber = async (opts: {
    sfuClient: StreamSfuClient;
    connectionConfig: RTCConfiguration;
    statsOptions: StatsOptions;
    clientDetails: Awaited<ReturnType<typeof getClientDetails>>;
    publishOptions: PublishOption[];
    closePreviousInstances: boolean;
    unifiedSessionId: string;
  }) => {
    const joinLeaveGeneration = this.leaveGeneration;
    const {
      sfuClient,
      connectionConfig,
      clientDetails,
      statsOptions,
      publishOptions,
      closePreviousInstances,
      unifiedSessionId,
    } = opts;
    const {
      enable_rtc_stats: enableTracing,
      reporting_interval_ms: reportingIntervalMs,
    } = statsOptions;
    const previousSubscriber = this.subscriber;
    const previousSfuStatsReporter = this.sfuStatsReporter;
    const basePeerConnectionOptions: BasePeerConnectionOpts = {
      platform: this.platform,
      sfuClient,
      dispatcher: this.dispatcher,
      state: this.callState,
      connectionConfig,
      tag: sfuClient.tag,
      enableTracing,
      statsTimestampDriftThresholdMs: reportingIntervalMs / 2,
      onReconnectionNeeded: (kind, reason, peerType) => {
        this.reconnect(kind, reason).catch((err: unknown) => {
          const message = `[Reconnect] Error reconnecting, after a ${PeerType[peerType]} error: ${reason}`;
          this.logger.warn(message, err);
        });
      },
      onIceConnected: () => {
        // WebRTC is actually working: clear the "ICE never connected" budget
        this.iceFailuresWithoutConnect = 0;
      },
      onNoLocalCandidates: () => {
        this.checkNoLocalCandidates();
      },
    };

    // the SFU sends the subscriber offer right after the join response: create the subscriber
    // (which registers the offer listener) before awaiting anything
    if (closePreviousInstances) {
      // keep the old peer alive for stats, but stop late tracks from replacing streams
      previousSubscriber?.detachEventHandlers();
      this.callState.removeAllOrphanedTracks();
    }
    let subscriber: Subscriber;
    try {
      subscriber = this.subscriber = new Subscriber(basePeerConnectionOptions);

      await previousSfuStatsReporter?.flush();
    } finally {
      previousSfuStatsReporter?.stop();
      if (this.sfuStatsReporter === previousSfuStatsReporter) {
        this.sfuStatsReporter = undefined;
      }
    }
    if (closePreviousInstances) await previousSubscriber?.dispose();
    if (this.leaveGeneration !== joinLeaveGeneration) return;

    if (closePreviousInstances && this.publisher) {
      await this.publisher.dispose();
      if (this.leaveGeneration !== joinLeaveGeneration) return;
    }
    this.publisher = new Publisher(basePeerConnectionOptions, publishOptions);

    // Ported from stream-video-js@beec92140 packages/client/src/Call.ts (the inbound audio stall
    // detector). Only where this client plays the audio itself, as in a browser: on React Native
    // WebRTC plays it, and the detector stays off (approved deviation).
    this.stopInboundAudioStallDetector?.();
    this.stopInboundAudioStallDetector = undefined;
    const playback = this.playback;
    if (playback) {
      const recoverStalledAudio = isAndroidChromium()
        ? playback.recoverStalled
        : undefined;
      this.stopInboundAudioStallDetector =
        enableTracing || recoverStalledAudio
          ? createInboundAudioStallDetector({
              remoteAudioSenders: () => countRemoteAudioSenders(this.callState),
              getStats: () => subscriber.getStats(),
              tracer: this.tracer,
              ...(recoverStalledAudio && {
                onPlayoutStalled: recoverStalledAudio,
                // the recovery detaches the audio elements for a while: judge a stall only on
                // the stats read once they play again
                canPlayOut: playback.hasPlaying,
              }),
              // without tracing, it only recovers playback, so poll less often and only while
              // there is audio to recover
              ...(!enableTracing && {
                pollingIntervalMs: 5000,
                shouldCheck: playback.hasPlaying,
              }),
            })
          : undefined;
    }

    this.tracer.setEnabled(enableTracing);
    if (statsOptions.reporting_interval_ms > 0) {
      this.sfuStatsReporter = new SfuStatsReporter(sfuClient, {
        clientDetails,
        options: statsOptions,
        subscriber,
        publisher: this.publisher,
        tracer: this.tracer,
        unifiedSessionId,
        platform: this.platform,
      });
      this.sfuStatsReporter.start();
    }
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/Call.ts (checkNoLocalCandidates)
  /**
   * Escalates to REJOIN with `ICE_NEVER_CONNECTED` when the peer connections never connected
   * and one of them gathered no local candidate. Postponed while a join or reconnect runs.
   */
  private checkNoLocalCandidates = () => {
    if (this.noLocalCandidatesCheckScheduled) return;
    if (this.joinTasks.size > 0 || hasPending(this.reconnectConcurrencyTag)) {
      this.noLocalCandidatesCheckScheduled = true;
      const leaveGeneration = this.leaveGeneration;
      this.waitForJoinsAndReconnects()
        .then(() => {
          this.noLocalCandidatesCheckScheduled = false;
          if (this.leaveGeneration !== leaveGeneration) return;
          this.checkNoLocalCandidates();
        })
        .catch((err: unknown) => {
          this.noLocalCandidatesCheckScheduled = false;
          this.logger.warn('[Reconnect] No-candidates check failed', err);
        });
      return;
    }

    if (this.callState.callingState !== CallingState.JOINED) return;
    // without network, gathering legitimately yields no candidates
    if (!this.offlineState.isOnline) return;
    const peerConnections = [this.publisher, this.subscriber];
    if (peerConnections.some((pc) => pc?.hasIceEverConnected())) return;
    if (!peerConnections.some((pc) => pc?.hasNoLocalCandidates())) return;

    this.reconnect(
      WebsocketReconnectStrategy.REJOIN,
      ReconnectReason.ICE_NEVER_CONNECTED,
    ).catch((err: unknown) => {
      this.logger.warn('[Reconnect] Error reconnecting', err);
    });
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/Call.ts (waitForJoinsAndReconnects)
  private waitForJoinsAndReconnects = async () => {
    while (
      this.joinTasks.size > 0 ||
      hasPending(this.reconnectConcurrencyTag)
    ) {
      await Promise.allSettled(this.joinTasks);
      await settled(this.reconnectConcurrencyTag);
    }
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/Call.ts (doJoinRequest)
  private doJoinRequest = async (
    data?: JoinCallData,
  ): Promise<JoinCallResponse | undefined> => {
    const joinLeaveGeneration = this.leaveGeneration;
    const location = await this.locationHint.get();
    if (this.leaveGeneration !== joinLeaveGeneration) {
      this.logger.debug(
        'Join superseded by leave; not sending coordinator request',
      );
      return;
    }
    const request: JoinCallRequest = {
      ...data,
      location,
      e2ee: false,
    };
    const joinResponse = await this.coordinator.joinCall(
      this.type,
      this.id,
      request,
    );

    if (this.leaveGeneration !== joinLeaveGeneration) {
      this.logger.debug(
        'Join superseded by leave; not applying coordinator response',
      );
      return joinResponse;
    }

    this.callState.setSettings(joinResponse.call.settings);
    this.callState.setOwnCapabilities(joinResponse.own_capabilities);

    return joinResponse;
  };

  // --- reconnects ---

  // Ported from stream-video-js@87866c1d9 packages/client/src/Call.ts (handleSfuSignalClose)
  private handleSfuSignalClose = (
    sfuClient: StreamSfuClient,
    reason: string,
  ) => {
    this.logger.debug('[Reconnect] SFU signal connection closed');
    // only the active client's death may drive a reconnection
    if (sfuClient !== this.sfuClient) return;
    const { callingState } = this.callState;
    if (
      // SFU WS closed before we finished current join
      callingState === CallingState.JOINING ||
      // already reconnecting
      callingState === CallingState.RECONNECTING ||
      // SFU WS closed as a result of an unsuccessful join
      callingState === CallingState.IDLE ||
      callingState === CallingState.LEFT
    )
      return;
    // normal close, no need to reconnect
    if (sfuClient.isLeaving || sfuClient.isClosingClean) return;
    // the network is down: wait for it rather than spending the reconnect budget
    if (
      (callingState === CallingState.JOINED ||
        callingState === CallingState.OFFLINE) &&
      !this.offlineState.isOnline
    ) {
      this.offlineState.goOffline();
      return;
    }

    const strategy =
      this.publisher?.isHealthy() && this.subscriber?.isHealthy()
        ? WebsocketReconnectStrategy.FAST
        : WebsocketReconnectStrategy.REJOIN;
    this.reconnect(strategy, reason).catch((err: unknown) => {
      this.logger.warn('[Reconnect] Error reconnecting', err);
    });
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/Call.ts (reconnect)
  /**
   * Handles the reconnection flow.
   *
   * Deviation (approved): FAST is handled as REJOIN, at entry and when the loop picks the next
   * strategy.
   */
  private reconnect = async (
    requestedStrategy: WebsocketReconnectStrategy,
    reason: ReconnectReason,
  ): Promise<void> => {
    const strategy = asSupportedStrategy(requestedStrategy);
    const { callingState } = this.callState;
    if (
      callingState === CallingState.JOINING ||
      callingState === CallingState.RECONNECTING ||
      callingState === CallingState.MIGRATING ||
      callingState === CallingState.LEFT ||
      callingState === CallingState.RECONNECTING_FAILED
    )
      return;

    // drop redundant reconnect calls: the pending one resolves whatever broke
    if (hasPending(this.reconnectConcurrencyTag)) return;

    // a leave in progress: a reconnect here would rejoin the call it tears down
    if (this.leavesInProgress > 0) {
      this.logger.debug('[Reconnect] Leave in progress; not reconnecting');
      return;
    }

    const reconnectLeaveGeneration = this.leaveGeneration;
    const supersededByLeave = () =>
      this.leaveGeneration !== reconnectLeaveGeneration;
    return withoutConcurrency(this.reconnectConcurrencyTag, async () => {
      if (supersededByLeave()) return;
      const reconnectStartTime = Date.now();
      this.reconnectStrategy = strategy;
      this.reconnectReason = reason;
      const sfuRejoinFailures = new Map<string, number>();

      // Deviation: stream-video-js refreshes the call with `call.get()` first, to update its
      // call state; this client keeps no coordinator call state to refresh.
      const markAsReconnectingFailed = () => {
        if (supersededByLeave()) return;
        this.callState.setCallingState(CallingState.RECONNECTING_FAILED);
      };

      const giveUpAndLeave = async (message: string) => {
        this.logger.warn(
          `[Reconnect] Giving up: ${message}. Leaving the call.`,
        );
        // `leave()` would wait for JOINED from JOINING, which no attempt will bring now
        if (this.callState.callingState === CallingState.JOINING) {
          this.callState.setCallingState(CallingState.RECONNECTING);
        }
        try {
          await this.leaveCall({ message });
        } catch (err) {
          this.logger.warn(`[Reconnect] leave() failed after ${message}`, err);
        }
      };

      // count this entry if a peer connection never reached `connected`/`completed`
      if (reason === ReconnectReason.ICE_NEVER_CONNECTED) {
        this.iceFailuresWithoutConnect++;
        if (
          this.iceFailuresWithoutConnect >= this.maxIceFailuresWithoutConnect
        ) {
          await giveUpAndLeave('webrtc_unsupported_network');
          return;
        }
      }

      let attempt = 0;
      do {
        const reconnectingTime = Date.now() - reconnectStartTime;
        const shouldGiveUpReconnecting =
          this.disconnectionTimeoutSeconds > 0 &&
          reconnectingTime / 1000 > this.disconnectionTimeoutSeconds;

        if (shouldGiveUpReconnecting) {
          this.logger.warn(
            '[Reconnect] Stopping reconnection attempts after reaching disconnection timeout',
          );
          markAsReconnectingFailed();
          return;
        }

        // bound the REJOIN (and MIGRATE) transitions inside a rolling window
        if (
          this.reconnectStrategy === WebsocketReconnectStrategy.REJOIN ||
          this.reconnectStrategy === WebsocketReconnectStrategy.MIGRATE
        ) {
          if (!this.rejoinRateLimiter.tryRegister()) {
            await giveUpAndLeave('rejoin_attempt_limit_exceeded');
            return;
          }
        }
        // MIGRATE is server-driven, so it doesn't count toward the long-window backstop
        if (
          this.reconnectStrategy === WebsocketReconnectStrategy.REJOIN &&
          !this.rejoinLongWindowRateLimiter.tryRegister()
        ) {
          await giveUpAndLeave('rejoin_attempt_limit_exceeded');
          return;
        }

        this.reconnectAttempts++;
        const attemptedStrategy = this.reconnectStrategy;
        const currentStrategy = WebsocketReconnectStrategy[attemptedStrategy];
        try {
          // wait until the network is available
          await this.offlineState.networkAvailable;
          if (supersededByLeave()) return;

          this.logger.info(
            `[Reconnect] Reconnecting with strategy ${
              WebsocketReconnectStrategy[this.reconnectStrategy]
            }`,
          );

          switch (this.reconnectStrategy) {
            case WebsocketReconnectStrategy.UNSPECIFIED:
            case WebsocketReconnectStrategy.DISCONNECT:
              this.logger.debug(
                `[Reconnect] No-op strategy ${currentStrategy}`,
              );
              break;
            // FAST never gets here: `asSupportedStrategy` and the retry make it REJOIN
            case WebsocketReconnectStrategy.REJOIN: {
              const confirmedBadSfus = Array.from(sfuRejoinFailures)
                .filter(([, failures]) => failures >= 2)
                .map(([sfu]) => sfu);

              if (this.joinCallData && confirmedBadSfus.length) {
                this.joinCallData.migrating_from =
                  confirmedBadSfus[confirmedBadSfus.length - 1]!;
                this.joinCallData.migrating_from_list = confirmedBadSfus;
              }

              try {
                await this.reconnectRejoin();
              } finally {
                delete this.joinCallData?.migrating_from;
                delete this.joinCallData?.migrating_from_list;
              }
              break;
            }
            case WebsocketReconnectStrategy.MIGRATE:
              await this.reconnectMigrate();
              break;
          }
          // reconnection worked: reset the negotiation-failure streak
          this.consecutiveNegotiationFailures = 0;
          break; // do-while loop, reconnection worked, exit the loop
        } catch (error) {
          if (supersededByLeave()) return;
          if (attemptedStrategy === WebsocketReconnectStrategy.REJOIN) {
            const failedSfu = this.credentials?.server.edge_name;
            if (failedSfu) {
              const switchSfu =
                error instanceof SfuJoinError &&
                SfuJoinError.isJoinErrorCode(error.errorEvent);
              const failures = (sfuRejoinFailures.get(failedSfu) ?? 0) + 1;
              sfuRejoinFailures.set(
                failedSfu,
                switchSfu ? Math.max(failures, 2) : failures,
              );
            }
          }

          if (!this.offlineState.isOnline) this.offlineState.goOffline();
          if (this.callState.callingState === CallingState.OFFLINE) {
            // the network change event triggers the reconnection
            this.logger.debug(
              `[Reconnect] Can't reconnect while offline, stopping reconnection attempts`,
            );
            break;
          }
          if (error instanceof ErrorFromResponse && error.unrecoverable) {
            this.logger.warn(
              `[Reconnect] Can't reconnect due to coordinator unrecoverable error`,
              error,
            );
            markAsReconnectingFailed();
            return;
          }
          if (error instanceof NegotiationError) {
            this.consecutiveNegotiationFailures++;
            if (
              this.consecutiveNegotiationFailures >=
              this.maxConsecutiveNegotiationFailures
            ) {
              await giveUpAndLeave('repeated_negotiation_failures');
              return;
            }
          }

          // exponential backoff with jitter, capped at 5 s
          await sleep(retryInterval(attempt));
          if (supersededByLeave()) return;

          // FAST is handled as REJOIN: every next attempt rejoins
          attempt++;
          const nextStrategy = WebsocketReconnectStrategy.REJOIN;
          this.reconnectStrategy = nextStrategy;

          this.logger.info(
            `[Reconnect] ${currentStrategy} (${this.reconnectAttempts}) failed. Attempting with ${WebsocketReconnectStrategy[nextStrategy]}`,
            error,
          );
        }
      } while (
        !supersededByLeave() &&
        this.callState.callingState !== CallingState.JOINED &&
        this.callState.callingState !== CallingState.RECONNECTING_FAILED &&
        this.callState.callingState !== CallingState.LEFT
      );
      this.logger.info('[Reconnect] Reconnection flow finished');
    });
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/Call.ts (reconnectRejoin)
  private reconnectRejoin = async () => {
    const reconnectLeaveGeneration = this.leaveGeneration;
    const reconnectStartTime = Date.now();
    this.reconnectStrategy = WebsocketReconnectStrategy.REJOIN;
    this.callState.setCallingState(CallingState.RECONNECTING);
    await this.doJoin(this.joinCallData);
    if (this.leaveGeneration !== reconnectLeaveGeneration) return;
    await this.restorePublishedTracks();
    if (this.leaveGeneration !== reconnectLeaveGeneration) return;
    this.restoreSubscribedTracks();
    // a microphone turned on while reconnecting, and never published before, isn't among the
    // restored tracks: publish it too
    this.syncPublishedTracks();
    this.sfuStatsReporter?.sendReconnectionTime(
      WebsocketReconnectStrategy.REJOIN,
      (Date.now() - reconnectStartTime) / 1000,
    );
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/Call.ts (reconnectMigrate)
  private reconnectMigrate = async () => {
    const reconnectLeaveGeneration = this.leaveGeneration;
    const reconnectStartTime = Date.now();
    const currentSfuClient = this.sfuClient;
    if (!currentSfuClient) {
      throw new Error('Cannot migrate without an active SFU client');
    }

    this.reconnectStrategy = WebsocketReconnectStrategy.MIGRATE;
    this.callState.setCallingState(CallingState.MIGRATING);
    const currentSubscriber = this.subscriber;
    const currentPublisher = this.publisher;

    currentSubscriber?.detachEventHandlers();
    currentPublisher?.detachEventHandlers();

    const migrationTask = makeSafePromise(currentSfuClient.enterMigration());

    try {
      try {
        const currentSfu = currentSfuClient.edgeName;
        await this.doJoin({
          ...this.joinCallData,
          migrating_from: currentSfu,
          migrating_from_list: [currentSfu],
        });
      } finally {
        // don't keep dirty data in the join call data
        delete this.joinCallData?.migrating_from;
        delete this.joinCallData?.migrating_from_list;
      }

      if (this.leaveGeneration !== reconnectLeaveGeneration) return;
      await this.restorePublishedTracks();
      if (this.leaveGeneration !== reconnectLeaveGeneration) return;
      this.restoreSubscribedTracks();

      // wait for the migration to complete; a failure throws, and REJOIN is attempted
      await migrationTask();
      if (this.leaveGeneration !== reconnectLeaveGeneration) return;

      // in MIGRATE, the call is joined only after `participantMigrationComplete`
      this.callState.setCallingState(CallingState.JOINED);
      this.syncPublishedTracks();
    } finally {
      await currentSubscriber?.dispose();
      await currentPublisher?.dispose();

      // and close the previous SFU client, without specifying close code
      currentSfuClient.close(StreamSfuClient.NORMAL_CLOSURE, 'Migrating away');
    }
    this.sfuStatsReporter?.sendReconnectionTime(
      WebsocketReconnectStrategy.MIGRATE,
      (Date.now() - reconnectStartTime) / 1000,
    );
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/Call.ts (registerReconnectHandlers)
  private registerReconnectHandlers = () => {
    // handles the legacy "goAway" event
    const unregisterGoAway = this.dispatcher.on('goAway', '*', () => {
      this.reconnect(
        WebsocketReconnectStrategy.MIGRATE,
        ReconnectReason.GO_AWAY,
      ).catch((err: unknown) =>
        this.logger.warn('[Reconnect] Error reconnecting', err),
      );
    });

    // handles the "error" event, through which the SFU can request a reconnect; only the
    // active SFU client may drive one
    const activeSfuTag = () => this.sfuClient?.tag ?? '*';
    const unregisterOnError = this.dispatcher.on('error', activeSfuTag, (e) => {
      if (!this.sfuClient) return;
      const { reconnectStrategy: strategy, error } = e;
      // join errors (e.g. SFU_FULL) are handled in `join()`
      if (SfuJoinError.isJoinErrorCode(e)) return;
      if (strategy === WebsocketReconnectStrategy.UNSPECIFIED) return;
      if (strategy === WebsocketReconnectStrategy.DISCONNECT) {
        this.leaveCall({ message: 'SFU instructed to disconnect' }).catch(
          (err: unknown) => {
            this.logger.warn(`Can't leave call after disconnect request`, err);
          },
        );
      } else {
        // a media transport failure on a session that never connected counts toward the
        // unsupported-network budget
        const neverConnected =
          error?.code === ErrorCode.PARTICIPANT_MEDIA_TRANSPORT_FAILURE &&
          !this.publisher?.hasIceEverConnected() &&
          !this.subscriber?.hasIceEverConnected();
        const reason = neverConnected
          ? ReconnectReason.ICE_NEVER_CONNECTED
          : error?.message || ReconnectReason.SFU_ERROR;
        this.reconnect(strategy, reason).catch((err: unknown) => {
          this.logger.warn('[Reconnect] Error reconnecting', err);
        });
      }
    });

    const unregisterNetworkChanged = this.platform.onNetworkChange((online) => {
      this.tracer.trace('network.changed', { online });
      if (!online) {
        this.logger.debug('[Reconnect] Going offline');
        if (!this.hasJoinedOnce) {
          this.offlineState.isOnline = false;
          return;
        }
      }
      this.offlineState.handleNetworkChanged(online);
    });

    this.leaveCallHooks
      .add(unregisterGoAway)
      .add(unregisterOnError)
      .add(unregisterNetworkChanged);
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/Call.ts (reconnectAfterOffline)
  /** Reconnects once the network is back. FAST is handled as REJOIN. */
  private reconnectAfterOffline = () => {
    this.reconnect(
      WebsocketReconnectStrategy.REJOIN,
      ReconnectReason.NETWORK_BACK_ONLINE,
    ).catch((err: unknown) => {
      this.logger.warn(
        '[Reconnect] Error reconnecting after going online',
        err,
      );
    });
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/Call.ts (restorePublishedTracks)
  private restorePublishedTracks = async () => {
    // the tracks are restored in their original order of publishing
    for (const trackType of this.trackPublishOrder) {
      if (trackType !== TrackType.AUDIO) continue;
      const mediaStream = this.microphone.mediaStream;
      if (mediaStream) await this.publish(mediaStream, trackType);
    }
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/Call.ts (restoreSubscribedTracks)
  /**
   * Pushes the subscriptions (none, audio-only) to the SFU, debounced as stream-video-js's
   * `TrackSubscriptionManager.apply()` (`DebounceType.SLOW`, 1200 ms).
   */
  private restoreSubscribedTracks = () => {
    const { remoteParticipants } = this.callState;
    if (remoteParticipants.length <= 0) return;
    clearTimeout(this.pendingSubscriptionUpdate);
    this.pendingSubscriptionUpdate = setTimeout(() => {
      this.pendingSubscriptionUpdate = undefined;
      this.sfuClient?.updateSubscriptions([]).catch((err: unknown) => {
        this.logger.debug(`Failed to update track subscriptions`, err);
      });
    }, 1200);
  };

  // --- publishing ---

  // Ported from stream-video-js@87866c1d9 packages/client/src/Call.ts (publish)
  private publish = async (mediaStream: MediaStream, trackType: TrackType) => {
    if (!this.sfuClient) throw new Error(`Call is not joined yet`);
    // joining is in progress, and we should wait until the client is ready
    await this.sfuClient.joinTask;

    if (!this.canPublish(trackType)) {
      throw new Error(`No permission to publish ${TrackType[trackType]}`);
    }

    if (!this.publisher) throw new Error('Publisher is not initialized');

    const [track] = isAudioTrackType(trackType)
      ? mediaStream.getAudioTracks()
      : mediaStream.getVideoTracks();

    if (!track) {
      throw new Error(
        `There is no ${TrackType[trackType]} track in the stream`,
      );
    }

    if (track.readyState === 'ended') {
      throw new Error(`Can't publish ended tracks.`);
    }

    const publisher = this.publisher;
    const trackTypes = [trackType];
    const previousTracks = publisher.getPublishedTracks();
    try {
      pushToIfMissing(this.trackPublishOrder, trackType);
      await publisher.publish(track, trackType);
    } catch (err) {
      await this.unpublishAfterFailure(publisher, previousTracks, trackTypes);
      throw err;
    }
    await this.updateLocalStreamState(mediaStream, ...trackTypes);
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/Call.ts (unpublishAfterFailure)
  private unpublishAfterFailure = async (
    publisher: Publisher,
    previousTracks: MediaStreamTrack[],
    trackTypes: TrackType[],
  ) => {
    // a disposed publisher has stopped all of its tracks
    if (publisher !== this.publisher) return;
    const kept = publisher
      .getPublishedTracks()
      .filter((track) => previousTracks.includes(track))
      .map((track) => publisher.getTrackType(track.id));
    const stale = trackTypes.filter((t) => !kept.includes(t));
    if (stale.length === 0) return;
    try {
      if (isReactNative()) await publisher.detachTracks(...stale);
      else await publisher.stopTracks(...stale);
      await this.updateLocalStreamState(undefined, ...stale);
    } catch (err) {
      this.logger.warn('Failed to unpublish after a failed publish', err);
    }
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/Call.ts (stopPublish)
  private stopPublish = async (...trackTypes: TrackType[]) => {
    if (!this.sfuClient || !this.publisher) return;
    await this.publisher.stopTracks(...trackTypes);
    await this.updateLocalStreamState(undefined, ...trackTypes);
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/Call.ts (syncPublishedTracks)
  /** Brings the published microphone in line after a MIGRATE, in the background. */
  private syncPublishedTracks = () => {
    this.microphone
      .syncPublishedStream()
      .catch((err: unknown) => {
        this.logger.warn('Failed to sync the published stream', err);
      })
      .then(() => this.muteStateSync.flush(TrackType.AUDIO))
      .catch((err: unknown) => {
        this.logger.warn('Failed to send the kept mute state', err);
      });
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/Call.ts (updateLocalStreamState)
  private updateLocalStreamState = async (
    mediaStream: MediaStream | undefined,
    ...trackTypes: TrackType[]
  ) => {
    const sessionId = this.sfuClient?.sessionId;
    if (!sessionId) return;

    try {
      await this.muteStateSync.notify(!mediaStream, ...trackTypes);
    } catch (err) {
      this.logger.warn('Failed to send the mute state', err);
    }
    if (this.sfuClient?.sessionId !== sessionId) return;

    for (const trackType of trackTypes) {
      if (trackType !== TrackType.AUDIO) continue;
      this.callState.updateParticipant(sessionId, (p) => ({
        publishedTracks: mediaStream
          ? pushToIfMissing([...p.publishedTracks], trackType)
          : p.publishedTracks.filter((t) => t !== trackType),
        audioStream: mediaStream,
      }));
    }
  };
}

// FAST is handled as REJOIN (approved deviation)
const asSupportedStrategy = (strategy: WebsocketReconnectStrategy) =>
  strategy === WebsocketReconnectStrategy.FAST
    ? WebsocketReconnectStrategy.REJOIN
    : strategy;

const toVoiceCallingState = (state: CallingState): VoiceCallingState =>
  state === CallingState.UNKNOWN ? 'idle' : state;

const toVoiceParticipant = (p: CallParticipant): VoiceParticipant => ({
  sessionId: p.sessionId,
  userId: p.userId,
  name: p.name,
  image: p.image,
  isLocal: !!p.isLocalParticipant,
  publishesAudio: p.publishedTracks.includes(TrackType.AUDIO),
  audioStream: p.audioStream,
  isSpeaking: p.isSpeaking,
  isDominantSpeaker: p.isDominantSpeaker,
  audioLevel: p.audioLevel,
  joinedAt: p.joinedAt ? Timestamp.toDate(p.joinedAt) : undefined,
});

const isShallowArrayEqual = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);
