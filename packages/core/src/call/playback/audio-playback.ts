// Ported from stream-video-js@beec92140 packages/client/src/helpers/DynascaleManager.ts: the
// audio half (bindAudioElement, keepAudioPlaybackUnlocked, onMicrophoneReleased,
// releaseAudioPlaybackUnlock, recoverStalledAudio, releaseAudioOutput, hasPlayingAudioElements,
// the interruption, visibility and gesture rearm, and the restart), with the speaker's output
// selection. What differs:
// - an element is bound per participant `sessionId` as the call client attaches its stream,
//   rather than by an app's `<audio>` and the participants' `audioStream`, and it is made here,
//   hidden, rather than rendered by a UI SDK;
// - volume, per-participant volume and screen-share audio are left out: an agent call has one
//   remote voice;
// - `callState.mediaInterrupted` is `state.isInterrupted`;
// - `remoteLevel` measures each participant's stream with Web Audio, as `./video`'s
//   `VoiceState` did with the participant's `audioStream`.
import { StateStore } from '@stream-io/state-store';

import { ConfigurationError } from '../../errors/index.js';
import { AudioLevel } from '../../voice/audio-level.js';
import type {
  AudioPlayback,
  AudioPlaybackContext,
  AudioPlaybackState,
} from '../media-platform.js';
import { isIOS, isWebKit, USER_GESTURE_EVENTS } from '../internal/browsers.js';
import { callLogger } from '../internal/logger.js';
import { BlockedAudioTracker } from './blocked-audio.js';
import { getAudioExtraOpts } from './extra-opts.js';
import {
  MediaPlaybackWatchdog,
  type MediaPlaybackWatchdogOptions,
} from './playback-watchdog.js';
import {
  type AudioContextLease,
  sharedAudioContext,
} from './shared-audio-context.js';
import { SilentAudioPlayer } from './silent-audio-player.js';
import type { PlaybackTracer } from './tracer.js';

/**
 * How long remote audio elements stay detached to release a dead audio output. Chrome closes an
 * idle audio output stream after 5 s and reuses it until then, so a shorter detach can get the
 * same dead output back.
 */
const AUDIO_OUTPUT_RELEASE_MS = 6000;

/**
 * The least time between two releases of the audio output. Releasing a dead output again costs
 * nothing, as it plays nothing; this only spaces the retries out.
 */
const AUDIO_OUTPUT_RELEASE_COOLDOWN_MS = 10000;

/** One remote participant's audio, played through an element of its own. */
type Binding = {
  readonly element: HTMLAudioElement;
  /** The stream the call client attached last, or undefined once it was detached. */
  source: MediaStream | undefined;
  /** What measures `source` for `remoteLevel`, made the first time it is read. */
  level:
    { readonly stream: MediaStream; readonly meter: AudioLevel } | undefined;
  /** The source change waiting to be applied, as stream-video-js applies it a tick later. */
  sourceChangeTimer: ReturnType<typeof setTimeout> | undefined;
  /** Plays `source` through the element, or unbinds it once there is none. */
  apply: () => void;
  /** Retries a paused element once the participant publishes audio again. */
  republished: () => void;
  unbind: () => void;
};

/**
 * Plays the remote audio of one call in the browser: stream-video-js's `DynascaleManager`
 * audio playback, with its blocked-audio tracker, playback watchdogs, the iOS silent element and
 * the Android Chromium output recovery.
 */
export class BrowserAudioPlayback implements AudioPlayback {
  private logger = callLogger('AudioPlayback');
  private readonly tracer: PlaybackTracer;
  private readonly callSettings: AudioPlaybackContext['callSettings'];
  private readonly watchCallSettings: AudioPlaybackContext['watchCallSettings'];
  private useWebAudio: boolean | undefined;
  private webAudioFromCallSettings: boolean | undefined;
  private audioContextLease: AudioContextLease | undefined;
  private playbackWatchdogs = new Set<MediaPlaybackWatchdog>();
  private outputReleaseTimer: ReturnType<typeof setTimeout> | undefined;
  private nextOutputReleaseAt = 0;
  private silentAudioPlayer: SilentAudioPlayer;
  private restartOnRearm = false;
  private restartTimer: ReturnType<typeof setTimeout> | undefined;
  private silentAudioResumeTimer: ReturnType<typeof setTimeout> | undefined;
  private stopWatchingGestures: (() => void) | undefined;
  private stopWatchingAudioInterruptions: (() => void) | undefined;
  private stopWatchingAudioContextClose: (() => void) | undefined;
  private stopWatchingSilenceSetting: (() => void) | undefined;
  private stopTracingAudioContext: (() => void) | undefined;
  private stopWatchingVisibility: (() => void) | undefined;
  private readonly blockedAudioTracker: BlockedAudioTracker;
  private readonly bindings = new Map<string, Binding>();

  readonly state = new StateStore<AudioPlaybackState>({
    isBlocked: false,
    isInterrupted: false,
    outputDeviceId: undefined,
  });
  private readonly createAudioElement: () => HTMLAudioElement;

  constructor(
    context: AudioPlaybackContext,
    internals: {
      /** @internal Makes the element a participant plays through: a test's, to watch it. */
      readonly createAudioElement?: () => HTMLAudioElement;
    } = {},
  ) {
    this.tracer = { trace: context.trace };
    this.callSettings = context.callSettings;
    this.watchCallSettings = context.watchCallSettings;
    this.createAudioElement =
      internals.createAudioElement ?? (() => document.createElement('audio'));
    this.blockedAudioTracker = new BlockedAudioTracker(this.tracer);
    this.silentAudioPlayer = new SilentAudioPlayer(this.tracer);
    this.blockedAudioTracker.blocked.subscribe(({ isBlocked }) => {
      if (this.state.getLatestValue().isBlocked !== isBlocked) {
        this.state.partialNext({ isBlocked });
      }
    });
  }

  /** Whether this browser can pick the output device remote audio plays on. */
  static isOutputSelectionSupported = (): boolean =>
    typeof HTMLMediaElement !== 'undefined' &&
    'setSinkId' in HTMLMediaElement.prototype;

  /**
   * Plays `stream` for the participant `sessionId`: through the element already bound to them,
   * whose source changes a tick later as stream-video-js's binding changes it, or through a new
   * one. The returned function unbinds the element at once, as an app's cleanup does, unless a
   * later `attach` replaced the stream.
   */
  attach = (stream: MediaStream, sessionId: string): (() => void) => {
    const binding =
      this.bindings.get(sessionId) ?? this.bindAudioElement(sessionId);
    binding.source = stream;
    this.changeSource(binding);
    // as an app's cleanup unbinds its element: at once
    return () => {
      if (this.bindings.get(sessionId) !== binding) return;
      if (binding.source !== stream) return;
      binding.unbind();
    };
  };

  republished = (sessionId: string) => {
    this.bindings.get(sessionId)?.republished();
  };

  remoteLevel = (sessionId: string): number | null => {
    const binding = this.bindings.get(sessionId);
    const stream = binding?.source;
    if (!binding || !stream) return null;
    if (binding.level?.stream !== stream) {
      binding.level?.meter.stop();
      binding.level = { stream, meter: new AudioLevel(stream) };
    }
    return binding.level.meter.read();
  };

  // Ported from stream-video-js@beec92140 packages/client/src/Call.ts (resumeAudio)
  resume = async () => {
    sharedAudioContext.resumeInterrupted();
    await this.blockedAudioTracker.resumeAudio();
  };

  setOutputDevice = async (deviceId: string | undefined) => {
    if (!BrowserAudioPlayback.isOutputSelectionSupported()) {
      throw new ConfigurationError(
        'this browser plays audio on the device it picks itself: it has no setSinkId, as iOS ' +
          'Safari has none',
      );
    }
    this.state.partialNext({ outputDeviceId: deviceId });
    const audioContext = this.getOrCreateAudioContext();
    for (const binding of this.bindings.values()) {
      this.updateSinkId(binding.element, deviceId ?? '', audioContext);
    }
  };

  /**
   * Releases the shared audio context used for Web Audio playback, and every element. The
   * playback stays usable: a call joined again plays through it.
   */
  dispose = async () => {
    for (const binding of [...this.bindings.values()]) binding.unbind();
    this.bindings.clear();
    this.webAudioFromCallSettings = undefined;
    clearTimeout(this.outputReleaseTimer);
    this.outputReleaseTimer = undefined;
    this.nextOutputReleaseAt = 0;
    this.releaseUnlock();
    this.audioContextLease?.release();
    this.audioContextLease = undefined;
    this.blockedAudioTracker.reset();
  };

  /**
   * Keeps a silent audio element playing on iOS, so remote audio can autoplay later without
   * another user gesture, and recovers remote audio after audio interruptions. On WebKit (iOS,
   * desktop Safari, WKWebView), the next gesture plays any paused remote audio. Call it from a
   * user gesture or while audio is playing. On every platform it traces the shared audio context.
   */
  keepUnlocked = () => {
    this.stopTracingAudioContext ??= sharedAudioContext.addTracer(this.tracer);
    this.getOrCreateAudioContext();
    if (this.isSilenceAllowed()) this.silentAudioPlayer.play();
    // the call settings may arrive after the join started
    this.stopWatchingSilenceSetting ??= this.watchCallSettings(() => {
      if (!this.isSilenceAllowed()) this.silentAudioPlayer.dispose();
    });
    if (isIOS()) {
      this.stopWatchingAudioInterruptions ??=
        sharedAudioContext.watchInterruptions(this.onAudioInterruptionChange);
      this.stopWatchingAudioContextClose ??= sharedAudioContext.watchState(
        this.onSharedAudioContextState,
      );
      this.watchPageVisibility();
    }
    if (isWebKit()) this.watchGestures();
  };

  /**
   * Replaces the silent element once the page stops capturing the mic. On iOS, an element that
   * kept playing through the capture holds the audio route in call mode, so a Bluetooth headset
   * stays in mono.
   */
  microphoneReleased = () => {
    if (isIOS() && this.isSilenceAllowed()) this.silentAudioPlayer.restart();
  };

  /**
   * Stops the silent audio element and the watchers started by {@link keepUnlocked}.
   */
  releaseUnlock = () => {
    this.stopWatchingSilenceSetting?.();
    this.stopWatchingSilenceSetting = undefined;
    this.stopWatchingVisibility?.();
    this.stopWatchingVisibility = undefined;
    this.stopTracingAudioContext?.();
    this.stopTracingAudioContext = undefined;
    this.stopWatchingAudioInterruptions?.();
    this.stopWatchingAudioInterruptions = undefined;
    this.stopWatchingAudioContextClose?.();
    this.stopWatchingAudioContextClose = undefined;
    this.setInterrupted(false);
    this.stopWatchingGestures?.();
    this.stopWatchingGestures = undefined;
    this.restartOnRearm = false;
    if (this.restartTimer) {
      this.playbackWatchdogs.forEach((watchdog) => {
        if (watchdog.kind === 'audio') watchdog.playNow();
      });
    }
    this.clearRestartTimer();
    clearTimeout(this.silentAudioResumeTimer);
    this.silentAudioResumeTimer = undefined;
    this.silentAudioPlayer.dispose();
  };

  /**
   * Reloads remote audio elements whose tracks arrive but are no longer played out. Skipped
   * while the page is hidden or an audio interruption is in progress: a reload then would stall
   * the same way, and the next stall report retries it. The call client only wires it up on
   * Android Chromium.
   *
   * When other tracks still play, the output works: only the elements of the stalled tracks are
   * reloaded, right away, each within its own retry budget. When no remote track is played out
   * at all, the shared audio output is dead and is released, see {@link releaseAudioOutput}.
   */
  recoverStalled = (trackIds: string[], allStalled: boolean) => {
    if (this.outputReleaseTimer) return;
    if (document.hidden || sharedAudioContext.isInterrupted()) return;
    const stalled = new Set(trackIds);
    const stalledWatchdogs = [...this.playbackWatchdogs].filter((watchdog) => {
      if (watchdog.kind !== 'audio') return false;
      const stream = watchdog.getSource();
      if (!stream || !('getAudioTracks' in stream)) return false;
      return stream.getAudioTracks().some((track) => stalled.has(track.id));
    });
    if (stalledWatchdogs.length === 0) return;
    if (allStalled) {
      this.releaseAudioOutput();
    } else {
      stalledWatchdogs.forEach((watchdog) => watchdog.reload());
    }
  };

  /**
   * Whether any remote audio plays through an audio element, the playback that
   * {@link recoverStalled} can recover.
   */
  hasPlaying = () => {
    for (const watchdog of this.playbackWatchdogs) {
      if (watchdog.kind === 'audio' && watchdog.isPlaying()) return true;
    }
    return false;
  };

  private updateSinkId = (
    audioElement: HTMLAudioElement,
    deviceId: string,
    audioContext: AudioContext | undefined,
  ) => {
    if (!BrowserAudioPlayback.isOutputSelectionSupported()) return;
    if ('setSinkId' in audioElement && audioElement.sinkId !== deviceId) {
      audioElement.setSinkId(deviceId).catch((e: unknown) => {
        this.logger.warn(`Can't to set AudioElement sinkId`, e);
      });
    }

    if (audioContext && 'setSinkId' in audioContext) {
      (audioContext as { setSinkId(id: string): Promise<void> })
        .setSinkId(deviceId)
        .catch((e: unknown) => {
          this.logger.warn(`Can't to set AudioContext sinkId`, e);
        });
    }
  };

  /** Applies the binding's source a tick later, as stream-video-js does on a source change. */
  private changeSource = (binding: Binding) => {
    clearTimeout(binding.sourceChangeTimer);
    binding.sourceChangeTimer = setTimeout(() => {
      binding.sourceChangeTimer = undefined;
      binding.apply();
    });
  };

  /**
   * Makes an `<audio>` for the participant `sessionId` and binds it, as `bindAudioElement`
   * binds an app's. It is unbound once it has no source left.
   */
  private bindAudioElement = (sessionId: string): Binding => {
    const audioElement = this.createAudioElement();
    audioElement.hidden = true;
    audioElement.setAttribute('playsinline', '');
    audioElement.setAttribute('data-stream-agents-audio', sessionId);
    document.body.append(audioElement);

    let sourceNode: MediaStreamAudioSourceNode | undefined = undefined;
    let gainNode: GainNode | undefined = undefined;
    let audioWatchdog: MediaPlaybackWatchdog | undefined = undefined;
    let blockedByGiveUp = false;
    let playsThroughWebAudio = false;
    let stopWatchingAudioContext: (() => void) | undefined;

    const clearBlockedAudio = () => {
      blockedByGiveUp = false;
      if (!this.blockedAudioTracker.isBlocked(audioElement)) return;
      this.blockedAudioTracker.markBlocked(audioElement, false);
    };
    // Safari fires `playing` (followed by `pause`) even when play() is rejected by the autoplay
    // policy, so only trust it while not paused
    const onPlaying = () => {
      if (audioElement.paused) return;
      this.silentAudioPlayer.resume();
      // the muted element plays even while the audio context is blocked
      if (!playsThroughWebAudio) clearBlockedAudio();
    };

    /**
     * On the Web Audio path, the audio is blocked while the autoplay policy keeps the shared
     * audio context from starting.
     */
    const syncWebAudioBlocked = () => {
      const blocked =
        playsThroughWebAudio && sharedAudioContext.isAutoplayBlocked();
      if (blocked === this.blockedAudioTracker.isBlocked(audioElement)) return;
      this.blockedAudioTracker.markBlocked(
        audioElement,
        blocked,
        sessionId,
        sharedAudioContext.resumeFromGesture,
      );
    };
    audioElement.addEventListener('playing', onPlaying);

    const playAudioElement = () => {
      audioElement.play().catch((e: Error) => {
        this.tracer.trace('audioPlaybackError', e.message);
        if (e.name === 'NotAllowedError') {
          this.tracer.trace('audioPlaybackBlocked', null);
          blockedByGiveUp = false;
          this.blockedAudioTracker.markBlocked(audioElement, true, sessionId);
        }
        this.logger.warn(`Failed to play audio stream`, e);
      });
    };

    const binding: Binding = {
      element: audioElement,
      source: undefined,
      level: undefined,
      sourceChangeTimer: undefined,
      apply: () => undefined,
      // the element stays bound while the participant is muted, so retry a paused (e.g.,
      // autoplay-blocked) element once the track is published again
      republished: () => {
        if (binding.sourceChangeTimer || !audioElement.srcObject) return;
        if (sourceNode) return;
        if (audioElement.paused) playAudioElement();
      },
      unbind: () => {
        audioElement.removeEventListener('playing', onPlaying);
        stopWatchingAudioContext?.();
        clearBlockedAudio();
        clearTimeout(binding.sourceChangeTimer);
        audioElement.srcObject = null;
        sourceNode?.disconnect();
        gainNode?.disconnect();
        this.disposePlaybackWatchdog(audioWatchdog);
        audioWatchdog = undefined;
        binding.level?.meter.stop();
        binding.level = undefined;
        audioElement.remove();
        if (this.bindings.get(sessionId) === binding) {
          this.bindings.delete(sessionId);
        }
      },
    };

    binding.apply = () => {
      const source = binding.source;
      if (!source) {
        // Nothing attached any more: the participant's element goes too.
        playsThroughWebAudio = false;
        binding.unbind();
        return;
      }
      if (audioElement.srcObject === source) return;
      audioElement.srcObject = source;
      this.disposePlaybackWatchdog(audioWatchdog);
      audioWatchdog = undefined;

      // Safari has a special quirk that prevents playing audio until the user interacts with the
      // page or focuses on the tab where the call happens. This is a workaround for the issue
      // where:
      // - A and B are in a call
      // - A switches to another tab
      // - B mutes their microphone and unmutes it
      // - A does not hear B's unmuted audio until they focus the tab
      const audioContext = this.getOrCreateAudioContext();
      if (audioContext) {
        // we will play audio through the audio context in Safari
        audioElement.muted = true;
        sourceNode?.disconnect();
        sourceNode = audioContext.createMediaStreamSource(source);
        gainNode ??= audioContext.createGain();
        gainNode.gain.value = 1;
        sourceNode.connect(gainNode).connect(audioContext.destination);
        playsThroughWebAudio = true;
        stopWatchingAudioContext ??=
          sharedAudioContext.watchState(syncWebAudioBlocked);
        syncWebAudioBlocked();
      } else {
        // we will play audio directly through the audio element in other browsers
        audioElement.muted = false;
        playAudioElement();
        audioWatchdog = this.createPlaybackWatchdog({
          element: audioElement,
          kind: 'audio',
          tracer: this.tracer,
          sessionId,
          trackType: 'audioTrack',
          // only an autoplay-policy block needs a user gesture; a give-up block is for the UI
          // and must not stop a re-armed cycle
          isBlocked: () =>
            !blockedByGiveUp &&
            this.blockedAudioTracker.isBlocked(audioElement),
          onGiveUp: () => {
            blockedByGiveUp = true;
            this.blockedAudioTracker.markBlocked(audioElement, true, sessionId);
          },
          onPlayBlocked: () => {
            blockedByGiveUp = false;
            this.blockedAudioTracker.markBlocked(audioElement, true, sessionId);
          },
        });
      }

      const { outputDeviceId } = this.state.getLatestValue();
      if (outputDeviceId) {
        this.updateSinkId(audioElement, outputDeviceId, audioContext);
      }
    };

    audioElement.autoplay = true;
    this.bindings.set(sessionId, binding);
    return binding;
  };

  /**
   * Creates a playback watchdog that is re-armed whenever a media interruption (backgrounding,
   * phone call, Siri) ends.
   */
  private createPlaybackWatchdog = (opts: MediaPlaybackWatchdogOptions) => {
    const watchdog = new MediaPlaybackWatchdog({
      ...opts,
      isInterrupted: this.isPlaybackInterrupted,
      retryOnPause: !isIOS(),
      rearmDelay: isIOS() ? 1000 : 0,
    });
    this.playbackWatchdogs.add(watchdog);
    this.watchPageVisibility();
    return watchdog;
  };

  /**
   * Detaches every remote audio element in one pass, whatever their own reload history, so
   * Chromium closes its dead shared audio output, and reattaches them after
   * {@link AUDIO_OUTPUT_RELEASE_MS} on a new output. An element that gets a new source or is
   * unbound meanwhile keeps that; one that attaches during the release may pick up the dead
   * output again, and the next stall report releases it once more, after
   * {@link AUDIO_OUTPUT_RELEASE_COOLDOWN_MS}.
   */
  private releaseAudioOutput = () => {
    const now = Date.now();
    if (now < this.nextOutputReleaseAt) return;
    this.nextOutputReleaseAt = now + AUDIO_OUTPUT_RELEASE_COOLDOWN_MS;

    const detached = [...this.playbackWatchdogs].filter(
      (watchdog) => watchdog.kind === 'audio' && watchdog.detach(),
    );
    this.tracer.trace('mediaPlayback.releaseOutput', {
      elements: detached.length,
    });
    this.outputReleaseTimer = setTimeout(() => {
      this.outputReleaseTimer = undefined;
      detached.forEach((watchdog) => watchdog.reattach());
    }, AUDIO_OUTPUT_RELEASE_MS);
  };

  private disposePlaybackWatchdog = (watchdog?: MediaPlaybackWatchdog) => {
    if (!watchdog) return;
    watchdog.dispose();
    this.playbackWatchdogs.delete(watchdog);
  };

  /**
   * On iOS, a `play()` during an interruption (a phone call, an alarm, another app holding the
   * audio session, a hidden page) either takes the session from that app or leaves the element
   * silent, so recovery waits.
   */
  private isPlaybackInterrupted = () =>
    isIOS() && (sharedAudioContext.isInterrupted() || document.hidden);

  /**
   * After a phone call or an alarm, WebKit may resume a remote element whose audio output failed
   * to start, so the next rearm restarts every element. An interruption that ends while the page
   * stays visible produces no visibility change, so its end re-arms playback itself.
   */
  private onAudioInterruptionChange = (
    interrupted: boolean,
    state: AudioContextState,
  ) => {
    this.tracer.trace('audioContext.interruption', { interrupted, state });
    this.setInterrupted(interrupted);
    if (interrupted) {
      this.restartOnRearm = true;
      return;
    }
    if (!document.hidden) this.rearmPlayback();
  };

  /**
   * A context closed by its last user can't report the end of its interruption, so closing
   * ends it.
   */
  private onSharedAudioContextState = (state: AudioContextState) => {
    if (state === 'closed') this.setInterrupted(false);
  };

  private setInterrupted = (isInterrupted: boolean) => {
    if (this.state.getLatestValue().isInterrupted === isInterrupted) return;
    this.state.partialNext({ isInterrupted });
  };

  /** Returning to the page ends the interruptions a hidden page causes. */
  private watchPageVisibility = () => {
    if (this.stopWatchingVisibility) return;
    const controller = new AbortController();
    document.addEventListener('visibilitychange', this.onPageVisibilityChange, {
      signal: controller.signal,
    });
    this.stopWatchingVisibility = () => controller.abort();
  };

  private onPageVisibilityChange = () => {
    if (!document.hidden) return this.rearmPlayback();
    if (isIOS()) this.silentAudioPlayer.pause();
  };

  /**
   * Media rejected outside a user gesture starts on the next one: the silent element and any
   * paused or autoplay-blocked remote audio. A tap on the visible page means the user is back,
   * so it also lifts an interruption WebKit never ended. A pending restart waits for the shared
   * context to run again. Skipped while a restart is in progress, which plays the elements
   * itself.
   */
  private watchGestures = () => {
    if (this.stopWatchingGestures) return;
    const onGesture = () => {
      if (document.hidden || this.restartTimer) return;
      sharedAudioContext.clearInterruption();
      this.silentAudioPlayer.resume();
      this.playbackWatchdogs.forEach((watchdog) => watchdog.playOnGesture());
    };
    const controller = new AbortController();
    const options = { capture: true, passive: true, signal: controller.signal };
    USER_GESTURE_EVENTS.forEach((type) =>
      document.addEventListener(type, onGesture, options),
    );
    this.stopWatchingGestures = () => controller.abort();
  };

  private rearmPlayback = () => {
    const restart = this.restartOnRearm && sharedAudioContext.isRunning();
    sharedAudioContext.clearInterruption();
    this.tracer.trace('mediaPlayback.rearm', {
      count: this.playbackWatchdogs.size,
      restart,
    });
    if (restart) {
      this.clearRestartTimer();
      clearTimeout(this.silentAudioResumeTimer);
      this.silentAudioResumeTimer = undefined;
      this.restartTimer = setTimeout(this.restartAudioPlayback, 1000);
    } else if (isIOS()) {
      clearTimeout(this.silentAudioResumeTimer);
      this.silentAudioResumeTimer = setTimeout(() => {
        this.silentAudioResumeTimer = undefined;
        if (!this.isPlaybackInterrupted()) this.silentAudioPlayer.resume();
      }, 1000);
    }
    this.playbackWatchdogs.forEach((watchdog) => {
      if (restart && watchdog.kind === 'audio') return watchdog.cancel();
      watchdog.rearm();
    });
  };

  /**
   * After a phone call or an alarm, WebKit may resume remote audio whose output failed to
   * start, and only rebuilds that output once every MediaStream audio element of the page has
   * stopped: they all share one output unit. So the silent element and every remote audio
   * element pause together, then play again. A hidden page or a new interruption keeps the
   * restart pending for the next rearm.
   */
  private restartAudioPlayback = () => {
    this.restartTimer = undefined;
    if (this.isPlaybackInterrupted()) return;
    this.restartOnRearm = false;
    const watchdogs = [...this.playbackWatchdogs].filter(
      (watchdog) => watchdog.kind === 'audio',
    );

    this.tracer.trace('mediaPlayback.restart', { count: watchdogs.length });
    this.silentAudioPlayer.hold();
    watchdogs.forEach((watchdog) => watchdog.pauseForRestart());
    this.restartTimer = setTimeout(() => {
      watchdogs.forEach((watchdog) => watchdog.playNow());
      this.restartTimer = setTimeout(() => {
        this.restartTimer = undefined;
        this.silentAudioPlayer.release();
        if (!this.isPlaybackInterrupted()) this.silentAudioPlayer.resume();
      }, 500);
    }, 100);
  };

  private clearRestartTimer = () => {
    if (!this.restartTimer) return;
    clearTimeout(this.restartTimer);
    this.restartTimer = undefined;
    this.silentAudioPlayer.release();
  };

  /**
   * Sets whether to use WebAudio API for audio playback. Disabled by default. Takes precedence
   * over `extra_opts.audio.use_web_audio` from the call settings. Must be set before joining the
   * call.
   *
   * @internal
   */
  setUseWebAudio = (useWebAudio: boolean) => {
    this.tracer.trace('setUseWebAudio', useWebAudio);
    this.useWebAudio = useWebAudio;
  };

  /**
   * Web Audio playback is off by default. The call settings (`extra_opts.audio.use_web_audio`)
   * can turn it on for WebKit only, and {@link setUseWebAudio} overrides both. The call settings
   * value is latched once known, so a mid-call change can't mix the two routings.
   */
  private shouldUseWebAudio = (): boolean => {
    if (typeof this.useWebAudio === 'boolean') return this.useWebAudio;
    if (typeof this.webAudioFromCallSettings === 'boolean') {
      return this.webAudioFromCallSettings;
    }
    const settings = this.callSettings();
    const useWebAudio =
      isWebKit() && getAudioExtraOpts(settings).use_web_audio === true;
    if (settings) this.webAudioFromCallSettings = useWebAudio;
    return useWebAudio;
  };

  /**
   * The silent audio element is on by default (iOS only, see SilentAudioPlayer). The call
   * settings can only turn it off, with `extra_opts.audio.play_silence: false`.
   */
  private isSilenceAllowed = (): boolean =>
    getAudioExtraOpts(this.callSettings()).play_silence !== false;

  /**
   * Web Audio playback runs on the page-wide shared context. It resumes a suspended context (a
   * device change, a context created outside a gesture) on its own or on the next user gesture,
   * reports interruptions, and restarts a context whose clock froze.
   */
  private getOrCreateAudioContext = (): AudioContext | undefined => {
    if (!this.shouldUseWebAudio()) return;
    if (this.audioContextLease) return this.audioContextLease.context;
    this.audioContextLease = sharedAudioContext.acquire();
    const context = this.audioContextLease?.context;
    if (!context) return;
    this.tracer.trace('audioContext.acquire', context.state);

    const audioSession = (navigator as { audioSession?: { type: string } })
      .audioSession;
    if (audioSession) {
      // https://github.com/w3c/audio-session/blob/main/explainer.md
      audioSession.type = 'play-and-record';
    }
    return context;
  };
}
