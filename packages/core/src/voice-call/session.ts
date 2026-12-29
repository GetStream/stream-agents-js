import { StateStore } from '@stream-io/state-store';

import type { MediaPlatform } from '../call/media-platform.js';
import { BrowserAudioPlayback } from '../call/playback/audio-playback.js';
import type {
  VoiceCall,
  VoiceCallingState,
  VoiceCallState,
} from '../call/types.js';
import type { StreamAgents } from '../client/client.js';
import {
  callFailure,
  ConfigurationError,
  type StreamAgentsError,
} from '../errors/index.js';
import { publishChanged } from '../internal/state.js';
import type { AgentHandle } from '../resources/handle.js';
import type { CreateSessionOptions } from '../resources/sessions/types.js';
import { isLive } from '../session/fold/is-live.js';
import { Session } from '../session/session.js';
import type { SessionState } from '../session/state-types.js';
import { agentsLoggerSystem } from '../logger.js';
import { dial } from './calls.js';
import type { VoiceSessionState, VoiceStatus } from './types.js';

/**
 * How long an utterance the session says has started may go unheard on the call before the
 * agent is taken to be done thinking anyway. The call reports a speaker a few hundred
 * milliseconds after the audio starts, and not at all for audio too quiet to count.
 */
const VOICE_DETECTION_MS = 1_500;

const logger = agentsLoggerSystem.getLogger('agents:session');

/**
 * A spoken conversation: the agent on a call, and this device on the same call, over this
 * package's own audio-only call client rather than Stream Video.
 *
 * Two things happen, in this order:
 *
 * 1. The router starts a session with voice on, which puts the agent on the session's own
 *    call, `agent:<session id>`.
 * 2. This device joins that call as the user `setUser` named, with `join()`.
 *
 * The transcript comes over the session socket and into its Chat channel rather than out of
 * the call, so `session` is the same `Session` a text conversation uses: `session.chat()`
 * opens its transcript.
 *
 * Playing the agent needs nothing of the app: WebRTC plays every remote audio track by itself
 * on React Native, and in a browser the call plays it through `<audio>` elements of its own.
 * Where the browser's autoplay policy blocks it, `isAudioBlocked` says so and `resumeAudio()`
 * from a tap plays it. The camera is the session's own, `session.camera`, and stays on
 * this device when it is on: the agent asks for what it showed with `get_video_frames`, and
 * `session` answers from frames kept here, as on Android.
 *
 * `state` is the call as one value, to follow with `subscribeWithSelector`, or in React:
 *
 * ```ts
 * const shown = ({ call, isMuted, status }: VoiceSessionState) => ({ call, isMuted, status });
 * const { call, isMuted, status } = useStateStore(voice.state, shown);
 * ```
 */
export class VoiceSession {
  /** The conversation: the transcript, and what the agent is doing. */
  readonly session: Session;
  /**
   * The call as one value: the call, what the agent is doing, whether this device's microphone
   * and camera are on, and why something last failed.
   *
   * `status` is connecting until joined, and while joining again; speaking while somebody else
   * on the call is heard, which is the agent; listening while this device is heard or the agent
   * is transcribing; thinking while it answers, its skills work, or its reply waits for its
   * voice; idle otherwise, once a join has failed, and once this device has left. `failure` is
   * why joining, muting or turning the camera on last failed: each of those still rejects,
   * this is the same error kept for a screen to show, and the next of them that works clears
   * it. A camera that fails once on, as on Android, only goes off: `isCameraEnabled` says so.
   */
  readonly state = new StateStore<VoiceSessionState>(
    Object.freeze({
      call: undefined,
      status: 'connecting',
      isMuted: false,
      isCameraEnabled: false,
      isCameraStarting: false,
      isAudioBlocked: false,
      audioOutput: undefined,
      failure: undefined,
    }),
  );

  /**
   * How this device holds the session: `owned` when `start` created it, `handed` when it came
   * with `of`, `watching` when `attach` opened a watcher of its own. Leaving closes only an owned
   * session, and stops an attached watcher without ending the conversation.
   */
  private readonly holding: 'owned' | 'handed' | 'watching';
  /**
   * Where this device is with the call. Ready, before it has joined, shows as connecting, and
   * so does joining; a failed join, leaving and having left show as idle. A join or a leave
   * under way is `done`, which the next one waits on, so a leave never closes the session
   * under a join asked for after it. A join not dialling yet also keeps the leave it waits on,
   * `left`, which is all a leave asked for before it dials has to wait for.
   */
  private phase:
    | { readonly kind: 'ready' | 'joined' | 'failed' | 'left' }
    | {
        readonly kind: 'joining';
        readonly done: Promise<void>;
        readonly left?: Promise<void> | undefined;
      }
    | { readonly kind: 'leaving'; readonly done: Promise<void> } = {
    kind: 'ready',
  };
  /**
   * Moved on each time this device leaves a call, so what the microphone finishes doing for
   * that call after it was left lands nowhere: not in the snapshot, nor on a call joined since.
   */
  private generation = 0;
  /**
   * The join whose call is being dialled, if any. A leave does not wait on it, since dialling
   * can stall for as long as the network does: the leave moves `generation` on instead, and the
   * join hangs up whatever it lands on.
   */
  private dialling: Promise<void> | undefined;
  /** The platform the call this device is on runs on, for the microphone's level. */
  private platform: MediaPlatform | undefined;
  /**
   * Whether this voice session turned `session.camera` on, rather than finding it on: leaving
   * the call turns off only a camera it turned on, so one a text chat turned on stays on.
   */
  private cameraOwned = false;
  /** Set while this voice session waits for the camera it turns on. */
  private turningCameraOn = false;
  /** Whether the join under way turns the microphone on: not once the person has set it. */
  private isMicrophoneDue = false;
  private remoteSpeaking = false;
  private localSpeaking = false;
  /** Set while an utterance has started and the call has not heard it yet. */
  private starting: ReturnType<typeof setTimeout> | undefined;
  private readonly stops: (() => void)[] = [];
  /** Stops following `session.camera`, while this voice session follows it. */
  private followingCamera: (() => void) | undefined;

  private constructor(
    session: Session,
    holding: 'owned' | 'handed' | 'watching',
  ) {
    this.session = session;
    this.holding = holding;
    this.followCamera();
  }

  /**
   * Follows the session's camera, whoever turns it on: a text chat's, or this call's. From
   * here until this device leaves the call; joining again follows it again.
   */
  private followCamera(): void {
    this.followingCamera ??= this.session.camera.state.subscribeWithSelector(
      ({ isCameraEnabled, isCameraStarting }) => ({
        isCameraEnabled,
        isCameraStarting,
      }),
      ({ isCameraEnabled, isCameraStarting }) => {
        if (!isCameraEnabled && !this.turningCameraOn) {
          this.cameraOwned = false;
        }
        this.change({ isCameraEnabled, isCameraStarting });
      },
    );
  }

  /**
   * Starts an agent on a new session's own call, `agent:<session id>`, and prepares to join
   * it. It resolves once the agent is there.
   *
   * ```ts
   * const voice = await VoiceSession.start(api.agent("my-agent"));
   * await voice.join();
   * ```
   */
  static async start(
    agent: AgentHandle,
    options: CreateSessionOptions = {},
  ): Promise<VoiceSession> {
    const session = await agent.sessions.create({
      interim: true,
      ...options,
      start_voice: true,
    });
    return new VoiceSession(session, 'owned');
  }

  /**
   * Joins the call of a session that already has voice on, by its id alone: one opened on
   * another device, or switched to voice by the app's own chat. It watches the session with a
   * socket of its own that runs no tools, so the chat's watcher stays the one that runs them.
   * Leaving stops that watcher and leaves the session running; `end` closes it.
   */
  static async attach(
    client: StreamAgents,
    sessionId: string,
    options: { readonly interim?: boolean } = {},
  ): Promise<VoiceSession> {
    client = client.forSession();
    const created = await client.get('/v1/agents/sessions/{id}', {
      path: { id: sessionId },
    });
    const session = await Session.watching(client, created, {
      interim: options.interim ?? true,
    });
    if (!session.state.getLatestValue().isOnCall) {
      await session.detach();
      throw inWriting();
    }
    return new VoiceSession(session, 'watching');
  }

  /** `attach`, under the name the Swift and Kotlin SDKs give it. */
  static resume(
    client: StreamAgents,
    sessionId: string,
    options: { readonly interim?: boolean } = {},
  ): Promise<VoiceSession> {
    return VoiceSession.attach(client, sessionId, options);
  }

  /**
   * Joins the call of a session that already has voice on: one switched over with
   * `session.voice.start()`, or carried on with `sessions.attach(id)`. Leaving it leaves the
   * session running; `end` closes it.
   */
  static of(session: Session): VoiceSession {
    if (!session.state.getLatestValue().isOnCall) {
      throw inWriting();
    }
    return new VoiceSession(session, 'handed');
  }

  /**
   * Joins the call from this device, with the microphone on unless `setMuted(true)` said
   * otherwise first, in which case it is never turned on. With `camera`, the camera is turned
   * on once the call is joined, as `setCameraEnabled(true)` does, and as on Android the join
   * does not wait for it, nor for the person to answer the camera permission: `isCameraEnabled`
   * says when it is on. A camera that can't be had leaves this device on the call, and says why
   * in `failure`. A join that fails opens no camera.
   *
   * Joining twice joins once: a second call while the first is under way waits for it. A failed
   * join rejects, and can be tried again. A join while leaving waits until the call is left, and
   * then joins only if leaving left the session running. A leave asked for before a join has
   * started dialling wins: that join resolves without dialling, as in the Swift and Kotlin SDKs,
   * so the state's `call` stays undefined and its `status` idle. So does a join a leave was
   * asked during, once it has hung up the call it landed on. Read those, not the promise, to
   * tell whether this device is on the call. A join while one is under way is that one.
   */
  join(options: { readonly camera?: boolean } = {}): Promise<void> {
    const phase = this.phase;
    if (
      phase.kind !== 'leaving' &&
      !isLive(this.session.state.getLatestValue())
    ) {
      const cause = ended(this.session.state.getLatestValue());
      if (phase.kind === 'ready') {
        // It never joined and now cannot, so it is not connecting any more.
        this.phase = { kind: 'failed' };
        this.failed(cause);
      }
      return Promise.reject(cause);
    }
    if (phase.kind === 'joining' || phase.kind === 'joined') {
      const joined = phase.kind === 'joining' ? phase.done : Promise.resolve();
      if (options.camera !== true) {
        return joined;
      }
      return joined.then(() => {
        void this.setCameraEnabled(true).catch(() => undefined);
      });
    }
    // A join left while it was dialling may still be landing, and it hangs up what it lands on.
    // Dialling again before it has would have two of this device on the same call at once.
    const stale = this.dialling?.catch(() => undefined);
    const left =
      phase.kind === 'leaving' ? phase.done.catch(() => undefined) : undefined;
    const after = Promise.all([left, stale]);
    const done: Promise<void> = after.then(async () => {
      if (!('done' in this.phase) || this.phase.done !== done) {
        // A leave was asked for after this join and before it dialled: leaving wins, and a call
        // dialled now would only be hung up again by it.
        return;
      }
      if (!isLive(this.session.state.getLatestValue())) {
        const cause = ended(this.session.state.getLatestValue());
        this.moved(done, { kind: 'left' });
        this.failed(cause);
        throw cause;
      }
      const generation = this.generation;
      this.dialling = done;
      try {
        await this.connect(generation);
      } catch (cause) {
        if (generation !== this.generation) {
          // Left while dialling: how a join nobody wants any more failed is not news.
          return;
        }
        this.moved(done, { kind: 'failed' });
        this.failed(cause);
        throw cause;
      } finally {
        if (this.dialling === done) {
          this.dialling = undefined;
        }
      }
      this.moved(done, { kind: 'joined' });
      // Only after joining: a join that fails opens no camera, nor one a leave overtook, which
      // left no call to look from. Not waited for: one that can't be had is in `failure`, and
      // this device stays on the call.
      if (options.camera === true) {
        void this.setCameraEnabled(true).catch(() => undefined);
      }
    });
    this.phase = { kind: 'joining', done, left };
    return done;
  }

  /**
   * Turns this device's microphone off or on. The agent stays on the call either way. Before
   * the call is joined it says how to join: muted, the microphone is never turned on. On the
   * call, `isMuted` is what the call says.
   */
  async setMuted(muted: boolean): Promise<void> {
    const call = this.state.getLatestValue().call;
    if (!call) {
      this.change({ isMuted: muted });
      return;
    }
    this.isMicrophoneDue = false;
    const generation = this.generation;
    try {
      await call.setMuted(muted);
    } catch (cause) {
      if (generation === this.generation) {
        this.failed(cause);
      }
      throw cause;
    }
    if (generation !== this.generation) {
      // Left meanwhile: not left listening on a call this device is no longer on.
      if (!muted) {
        await call.setMuted(true).catch(() => undefined);
      }
      return;
    }
    this.change({ failure: undefined });
  }

  /**
   * Turns this device's camera on or off, while the call is joined: before, and while leaving,
   * turning it on does nothing. It is the session's camera, `session.camera`: the back lens, or
   * the front one on a device with no back camera. Turning it on asks for the camera permission
   * first where it was not given yet, and rejects when it can't be had, keeping why in `failure`.
   *
   * While it is on, the agent can look through it: its vision skill asks for what the camera
   * showed when a question was put, and `session` answers with those frames, sampled twice a
   * second. They are kept on this device until asked for, and never sent on the call. Turned
   * off, what it showed is forgotten. It goes off by itself when the session ends, when the app
   * goes to the background or the page leaves, and when the camera fails or another app takes
   * it, which is logged; it stays off until turned on again. Leaving the call, or the call ending,
   * turns it off only if this voice session turned it on: one turned on before stays on.
   */
  async setCameraEnabled(enabled: boolean): Promise<void> {
    const camera = this.session.camera;
    if (!enabled) {
      this.cameraOwned = false;
      await camera.setCameraEnabled(false);
      return;
    }
    if (!this.state.getLatestValue().call || this.phase.kind === 'leaving') {
      return;
    }
    // One the text chat has on, or is turning on, stays the chat's.
    const { isCameraEnabled, isCameraStarting } = camera.state.getLatestValue();
    if (!isCameraEnabled && !isCameraStarting) {
      this.cameraOwned = true;
    }
    const generation = this.generation;
    this.turningCameraOn = true;
    try {
      await camera.setCameraEnabled(true);
    } catch (cause) {
      if (generation === this.generation) {
        this.failed(cause);
      }
      throw cause;
    } finally {
      this.turningCameraOn = false;
    }
    if (
      generation === this.generation &&
      camera.state.getLatestValue().isCameraEnabled
    ) {
      this.change({ failure: undefined });
    }
  }

  /**
   * Leaves the call. Closes the session too when `start` created it; a session handed over
   * with `of` is left running, for whoever else is on it.
   * With nobody else on it, the router ends the call and its session after the agent's
   * `max_idle_timeout_seconds` (60 by default), and there is then no call to join again.
   */
  leave(): Promise<void> {
    return this.hangUp(
      this.holding === 'owned'
        ? 'close'
        : this.holding === 'watching'
          ? 'stop-watching'
          : 'keep',
    );
  }

  /** Hangs up: leaves the call and ends the session, whoever started it. */
  end(): Promise<void> {
    return this.hangUp('close');
  }

  /**
   * Plays the agent where the browser's autoplay policy blocked it: `isAudioBlocked` says when.
   * Call it from a tap, such as a "Tap to hear the agent" button; any click, tap or key press on
   * the page does it too. Nothing to do off the call, or on React Native.
   */
  async resumeAudio(): Promise<void> {
    await this.state.getLatestValue().call?.resumeAudio();
  }

  /**
   * Plays the call on the output device `deviceId`, one of
   * `navigator.mediaDevices.enumerateDevices()`'s `audiooutput` devices, or the default one with
   * `undefined`. Picked before the call, it is used once the call is joined; it is kept from one
   * call to the next. Rejects with a `ConfigurationError` where the device can't be picked: on
   * React Native, which follows the audio route, and in a browser without `setSinkId`, such as
   * iOS Safari.
   */
  async setAudioOutput(deviceId: string | undefined): Promise<void> {
    const call = this.state.getLatestValue().call;
    if (!call) {
      if (!BrowserAudioPlayback.isOutputSelectionSupported()) {
        throw new ConfigurationError(
          'this device plays the call on the output it picks itself: React Native follows ' +
            'the audio route, and this browser has no setSinkId',
        );
      }
      this.change({ audioOutput: deviceId });
      return;
    }
    await call.setAudioOutput(deviceId);
    this.change({ audioOutput: deviceId });
  }

  /**
   * @internal How loud this device's microphone is now, from 0 to 1, where the platform the
   * call runs on can tell; null otherwise, and off the call.
   */
  microphoneLevel(): number | null {
    return this.platform?.localLevel?.() ?? null;
  }

  /**
   * Dials the call. A leave asked for meanwhile moves `generation` on from `generation` without
   * waiting for this; what this then lands on is hung up here rather than published.
   */
  private async connect(generation: number): Promise<void> {
    const stale = () => generation !== this.generation;
    this.followCamera();
    // Joining again after leaving, or after a join failed, is connecting again.
    this.change({});
    // One call is one join: after a failed join or a leave, the next one is a fresh instance.
    const { call, platform } = await dial(this.session);
    if (stale()) {
      await call.leave().catch(() => undefined);
      return;
    }
    try {
      // Created rather than only joined: which of this device and the agent arrives first is
      // a race, and the agent's own join creates it the same way. Joined muted: the microphone
      // is turned on below, once on the call, so one that can't be had doesn't fail the join.
      await call.join({ create: true, muted: true });
    } catch (cause) {
      // Not left holding the microphone for a call this device never got on.
      await call.leave().catch(() => undefined);
      throw cause;
    }
    if (stale()) {
      // Left while this dialled: hung up rather than shown as joined on a call that whoever
      // left it is no longer on.
      await call.leave().catch(() => undefined);
      return;
    }

    // Muted before joining, or while dialling, stays muted. Read now rather than as dialling
    // began: unmuted while the call was made is unmuted too.
    this.isMicrophoneDue = !this.state.getLatestValue().isMuted;
    this.platform = platform;
    this.change({ call, isMuted: true, failure: undefined });
    // From here the microphone is as the call says it is.
    this.follow(call);
    // The output picked before the call, or on the call before this one.
    const { audioOutput } = this.state.getLatestValue();
    if (audioOutput !== undefined) {
      await call.setAudioOutput(audioOutput).catch((cause: unknown) => {
        logger.warn('Failed to play the call on the output picked', cause);
      });
    }
    // The session may have ended while this dialled, before anything here was following it.
    this.sessionChanged();
    if (
      this.isMicrophoneDue &&
      !stale() &&
      this.phase.kind === 'joining' &&
      this.state.getLatestValue().call === call
    ) {
      // A microphone that can't be had, such as one the person refused, leaves this device on
      // the call, hearing the agent: setMuted keeps why in `failure`, as stream-video-js goes
      // on without it.
      await this.setMuted(false).catch(() => undefined);
    }
  }

  /** Turns off the camera this voice session turned on, as it leaves the call (D7). */
  private stopLooking(): void {
    if (!this.cameraOwned) {
      return;
    }
    this.cameraOwned = false;
    void this.session.camera.setCameraEnabled(false);
  }

  /** Keeps what went wrong for the snapshot, as one of this package's errors whatever was thrown. */
  private failed(cause: unknown): void {
    this.change({ failure: callFailure(cause) });
  }

  /** Follows who is speaking on the call and what the conversation is doing, for `status`. */
  private follow(call: VoiceCall): void {
    const speakers = call.state.subscribeWithSelector(
      heard,
      ({ participants, localParticipant, isMuted }) => {
        this.remoteSpeaking = participants.some(
          (each) => !each.isLocal && each.isSpeaking,
        );
        if (this.remoteSpeaking) {
          this.heardOnCall();
        }
        this.localSpeaking = localParticipant?.isSpeaking === true;
        // The call's own word on this device's microphone, whoever turned it on or off.
        this.change({ isMuted });
      },
    );
    const playing = call.state.subscribeWithSelector(
      ({ isAudioBlocked }) => ({ isAudioBlocked }),
      ({ isAudioBlocked }) => this.change({ isAudioBlocked }),
    );
    const calling = call.state.subscribeWithSelector(
      ({ callingState }) => ({ callingState }),
      ({ callingState }) => this.callingChanged(call, callingState),
    );
    let utterance = this.session.state.getLatestValue().speech?.synthesisId;
    const session = this.session.state.subscribeWithSelector(
      followed,
      ({ speech }, before) => {
        if (before === undefined) {
          // Where the session is as the call is joined, which `status` reads for itself.
          return;
        }
        const started = speech?.synthesisId;
        if (started !== undefined && started !== utterance) {
          utterance = started;
          this.voiceStarting();
        }
        this.sessionChanged();
        this.change({});
      },
    );
    this.stops.push(speakers, playing, calling, session, () =>
      this.heardOnCall(),
    );
  }

  /**
   * The call moved on by itself: the SFU ended it or told it to go, or it gave up reconnecting.
   * Either way it is hung up here too, the session kept, and why shown as `failure`: a join
   * after it dials again. A call that could not reconnect still holds the microphone and the
   * audio session, so it is left: stream-video-js leaves that to the app.
   */
  private callingChanged(
    call: VoiceCall,
    callingState: VoiceCallingState,
  ): void {
    if (
      this.state.getLatestValue().call !== call ||
      this.phase.kind === 'leaving'
    ) {
      return;
    }
    if (callingState === 'left') {
      void this.hangUp(
        'keep',
        callFailure(new Error('the call ended without this device leaving it')),
      ).catch(() => undefined);
    } else if (callingState === 'reconnecting-failed') {
      void this.hangUp(
        'keep',
        callFailure(new Error('the call could not reconnect')),
      ).catch(() => undefined);
    }
  }

  /**
   * An utterance has started, by the session's word, and the call has not heard it yet: the
   * call says who is speaking a moment after the audio starts. Still thinking until it does,
   * or until `VOICE_DETECTION_MS` says it is not going to.
   */
  private voiceStarting(): void {
    if (this.remoteSpeaking) {
      return;
    }
    clearTimeout(this.starting);
    this.starting = setTimeout(() => {
      this.starting = undefined;
      this.change({});
    }, VOICE_DETECTION_MS);
  }

  /**
   * The session stopped being live under the call, which `status` alone would show as idle.
   * Ended normally, the conversation is over and so is the call: it is left. A socket that
   * dropped is not proof of that, since the router may still hold the call with the agent on
   * it, so the call is kept and only the failure is shown.
   */
  private sessionChanged(): void {
    const session = this.session.state.getLatestValue();
    const { connection } = session;
    // One never watched has no socket to lose, and goes on until it is closed.
    if (
      connection.kind !== 'closed' ||
      isLive(session) ||
      !this.state.getLatestValue().call ||
      this.phase.kind === 'leaving'
    ) {
      return;
    }
    // An app that let go of the session ended only its own socket: the router keeps the call
    // going while voice is on, so this device stays on it.
    if (connection.reason === 'detached') {
      return;
    }
    if (connection.cause) {
      this.change({ failure: callFailure(connection.cause) });
      return;
    }
    void this.hangUp('keep', ended(session)).catch(() => undefined);
  }

  /** The agent is heard on the call, or this device left it: nothing is starting any more. */
  private heardOnCall(): void {
    clearTimeout(this.starting);
    this.starting = undefined;
  }

  /**
   * Leaves once the leave under way is over, and is what a join asked for meanwhile waits on.
   * A join already dialling is not waited on: it may never answer, and it hangs up whatever it
   * lands on by itself. Nor is one not dialling yet, which leaving cancels: only the leave it
   * was waiting on is, since the stale dial it may also wait on may never answer either.
   * `failure` is why, when nobody asked.
   */
  private hangUp(
    then: 'close' | 'stop-watching' | 'keep',
    failure?: StreamAgentsError,
  ): Promise<void> {
    const phase = this.phase;
    const before =
      phase.kind === 'leaving'
        ? phase.done
        : phase.kind === 'joining' && phase.done !== this.dialling
          ? phase.left
          : undefined;
    const done: Promise<void> = this.leaveCall(before, then, failure).finally(
      () => this.moved(done, { kind: 'left' }),
    );
    this.phase = { kind: 'leaving', done };
    return done;
  }

  private async leaveCall(
    before: Promise<void> | undefined,
    then: 'close' | 'stop-watching' | 'keep',
    failure: StreamAgentsError | undefined,
  ): Promise<void> {
    await before?.catch(() => undefined);
    const call = this.state.getLatestValue().call;
    this.generation++;
    this.stopLooking();
    for (const stop of this.stops.splice(0)) {
      stop();
    }
    // A voice session left behind, as a chat's voice leaves one per call, follows nothing.
    this.followingCamera?.();
    this.followingCamera = undefined;
    this.remoteSpeaking = false;
    this.localSpeaking = false;
    this.platform = undefined;
    const camera = this.session.camera.state.getLatestValue();
    this.state.next(
      Object.freeze({
        call: undefined,
        status: 'idle',
        isMuted: false,
        isCameraEnabled: camera.isCameraEnabled,
        isCameraStarting: camera.isCameraStarting,
        isAudioBlocked: false,
        audioOutput: this.state.getLatestValue().audioOutput,
        failure,
      }),
    );
    try {
      // A call that left by itself has nothing to leave, and would reject.
      if (call && call.state.getLatestValue().callingState !== 'left') {
        await call.leave();
      }
    } finally {
      if (then === 'close') {
        await this.session.close();
      } else if (then === 'stop-watching') {
        await this.session.detach();
      }
    }
  }

  /** Moves on from the join or the leave that `from` is, unless another has been asked for since. */
  private moved(
    from: Promise<void>,
    to: { readonly kind: 'joined' | 'failed' | 'left' },
  ): void {
    if ('done' in this.phase && this.phase.done === from) {
      this.phase = to;
    }
  }

  private status(joined: boolean): VoiceStatus {
    if (!joined) {
      return this.phase.kind === 'ready' || this.phase.kind === 'joining'
        ? 'connecting'
        : 'idle';
    }
    // Speaking comes from the call: a reply is written before it is spoken, and is done
    // before the agent stops talking. Until it is heard, the agent is still thinking.
    if (this.remoteSpeaking) {
      return 'speaking';
    }
    if (this.localSpeaking) {
      return 'listening';
    }
    const { activity, isAwaitingSpeech } = this.session.state.getLatestValue();
    switch (activity.kind) {
      case 'listening':
        return 'listening';
      case 'responding':
      case 'working':
        return 'thinking';
      default:
        return isAwaitingSpeech || this.starting !== undefined
          ? 'thinking'
          : 'idle';
    }
  }

  /** Applies `patch` and works `status` out again, publishing only if anything moved. */
  private change(patch: Partial<Omit<VoiceSessionState, 'status'>>): void {
    const merged = { ...this.state.getLatestValue(), ...patch };
    publishChanged(this.state, {
      ...merged,
      status: this.status(merged.call !== undefined),
    });
  }
}

/** What a voice session reads of its call: who speaks, and whether this device is muted. */
const heard = ({
  participants,
  localParticipant,
  isMuted,
}: VoiceCallState) => ({ participants, localParticipant, isMuted });

/** What a call reads of its session's state. */
const followed = ({
  activity,
  speech,
  isAwaitingSpeech,
  connection,
}: SessionState) => ({
  activity,
  speech,
  isAwaitingSpeech,
  connection,
});

function inWriting(): ConfigurationError {
  return new ConfigurationError(
    'this conversation is held in writing, so there is no call to join: start voice with ' +
      'session.voice.start() first',
  );
}

/**
 * Why a call cannot go on: its session ended, or was let go of when the person it was opened as
 * signed out, which leaves the conversation going for their other devices.
 */
function ended({
  connection,
}: Pick<SessionState, 'connection'>): ConfigurationError {
  if (connection.kind === 'closed' && connection.reason === 'signed_out') {
    return new ConfigurationError(
      'the person this session was opened as signed out, so this device left its call, which ' +
        'goes on for their other devices: carry the conversation on with sessions.attach(id) ' +
        'as whoever is signed in now',
    );
  }
  return new ConfigurationError(
    'this session has ended; start or attach a voice session again',
  );
}
