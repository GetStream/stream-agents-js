import { StateStore } from '@stream-io/state-store';
import type { Call, StreamVideoParticipant } from '@stream-io/video-client';

import { activeToolCalls } from '../chat/messages/active-calls.js';
import type { AgentSessionState } from '../agent-session/state.js';
import type { AIToolCall } from '../agent-session/types.js';
import { callFailure, type StreamAgentsError } from '../errors/index.js';
import { publishChanged, sameItems } from '../internal/state.js';
import type { ToolApprovalRequest } from '../session/types.js';
import { isLive } from '../session/fold/is-live.js';
import type {
  AgentFailure,
  SessionState,
  ToolCall,
} from '../session/state-types.js';
import { AudioLevel } from './audio-level.js';
import {
  type OnCallPhase,
  samePhase,
  type VoicePhase,
  VoicePresence,
} from './presence.js';
import { VoiceCaptionTracker } from './captions.js';
import { VoiceMeter } from './meter.js';
import { VoiceSession } from './session.js';
import type {
  VoiceStatePreviewOptions,
  VoiceStateValue,
  VoiceTrouble,
} from './state-types.js';

/** How often the levels are read and the phase and caption move on, in milliseconds. */
const TICK_MS = 33;

const IDLE: VoicePhase = Object.freeze({ kind: 'idle' });

const CONNECTING: VoicePhase = Object.freeze({ kind: 'connecting' });

const READY: VoicePhase = Object.freeze({ kind: 'ready' });

const LISTENING: VoicePhase = Object.freeze({ kind: 'listening' });

const FAILED: VoicePhase = Object.freeze({ kind: 'failed' });

const NO_CALLS: readonly AIToolCall[] = Object.freeze([]);

type Mode =
  | {
      readonly kind: 'live';
      readonly create: () => Promise<VoiceSession>;
      readonly onLeave: (() => Promise<void>) | undefined;
      /** Whether every call is on one session, which `end()` ends for good. */
      readonly oneSession: boolean;
    }
  | {
      readonly kind: 'preview';
      readonly level: number;
      readonly onStart: () => void;
      readonly onHangUp: () => void;
      readonly onDecideTool: (toolCallId: string, allowed: boolean) => void;
    };

const isActive = (phase: VoicePhase) =>
  phase.kind !== 'idle' && phase.kind !== 'failed';

/**
 * A call with an agent as a screen of your own shows it: where the call is, how loud whoever is
 * talking is, a caption of what is being said, and a tool's question waiting for the person. The
 * counterpart of the Swift and Kotlin SDKs' `VoiceState`.
 *
 * `VoiceState.forSession(state)` carries an `AgentSessionState`'s own conversation on over the
 * session's call: `start()` puts the agent on it and joins it, `hangUp()` takes the agent back to
 * writing, and closing the state leaves the call too. `VoiceState.create` makes one over a
 * `VoiceSession` of your own making. Start it from a click: a browser asks for the microphone and
 * plays the agent only after one.
 *
 * The phase follows the call's audio as well as the session: a reply is written before it is
 * spoken, so the agent is speaking while its voice is heard, not while its reply is written. A
 * phase settles a moment before it shows, so it does not flicker between words.
 *
 * ```ts
 * const voice = VoiceState.forSession(state);
 * talk.onclick = () => voice.start();
 * voice.state.subscribeWithSelector(({ phase }) => ({ phase }), ({ phase }) => render(phase));
 * ```
 */
export class VoiceState {
  /** The call as one value, to follow with `subscribeWithSelector`, or `useStateStore` in React. */
  readonly state = new StateStore<VoiceStateValue>(
    Object.freeze({
      phase: IDLE,
      isActive: false,
      canStart: true,
      isMuted: false,
      isCallJoined: false,
      isCameraEnabled: false,
      call: undefined,
      caption: undefined,
      pendingApproval: undefined,
      toolCalls: NO_CALLS,
      error: undefined,
    }),
  );

  private readonly mode: Mode;
  /** The voice session of the call being joined or on, or of one that failed. */
  private voice: VoiceSession | undefined;
  /**
   * Making the voice session and joining its call. It hands over the voice session it made once
   * a hang-up overtook it, since the agent may be on the call by then.
   */
  private starting: Promise<VoiceSession | undefined> | undefined;
  /** Moved on by each start and each hang-up, so an earlier start lands nowhere. */
  private attempt = 0;
  /** The hang-up under way, which the next start waits for. */
  private leaving: Promise<void> | undefined;
  /** What stops following the voice session. */
  private following: (() => void)[] = [];
  /** What stops hearing the call. */
  private metering: (() => void) | undefined;
  private level: number | undefined;
  /** What failed of the call, and of the agent since the call was followed. */
  private callTrouble: StreamAgentsError | undefined;
  private agentTrouble: AgentFailure | undefined;

  private constructor(mode: Mode) {
    this.mode = mode;
  }

  /**
   * A voice state whose `start()` joins the call of the `VoiceSession` that `createVoiceSession`
   * makes, such as with `VoiceSession.start` or `VoiceSession.attach`.
   */
  static create(createVoiceSession: () => Promise<VoiceSession>): VoiceState {
    return new VoiceState({
      kind: 'live',
      create: createVoiceSession,
      onLeave: undefined,
      oneSession: false,
    });
  }

  /**
   * The voice of an `AgentSessionState`: the same conversation carried on over the session's
   * call, opening the session first when it is not yet. The same one each time for one state,
   * and closed with it. A preview's voice is a `VoiceState.preview()`.
   */
  static forSession(state: AgentSessionState): VoiceState {
    const kept = state.voiceSlot?.voice;
    if (kept instanceof VoiceState) {
      return kept;
    }
    const voice = state.isPreview
      ? VoiceState.preview()
      : new VoiceState({
          kind: 'live',
          create: async () => VoiceSession.of(await state.sessionOnCall()),
          onLeave: () => state.callLeft(),
          oneSession: true,
        });
    state.voiceSlot = {
      voice,
      hangUp: () => voice.leaveCall(),
      close: () => voice.close(),
    };
    return voice;
  }

  /**
   * A voice state with no call behind it, for a component's story, a test or a design review.
   * `start()` listens, and `hangUp()` and `end()` go back to idle.
   */
  static preview(options: VoiceStatePreviewOptions = {}): VoiceState {
    const voice = new VoiceState({
      kind: 'preview',
      level: options.audioLevel ?? 0.55,
      onStart: options.onStart ?? (() => undefined),
      onHangUp: options.onHangUp ?? (() => undefined),
      onDecideTool: options.onDecideTool ?? (() => undefined),
    });
    const phase = options.phase ?? Object.freeze({ kind: 'speaking' });
    voice.state.next(
      Object.freeze({
        phase,
        isActive: isActive(phase),
        canStart: options.canStart ?? true,
        isMuted: options.isMuted ?? false,
        isCallJoined: options.isCallJoined ?? isActive(phase),
        isCameraEnabled: false,
        call: undefined,
        caption: options.caption,
        pendingApproval: options.pendingApproval,
        toolCalls: options.toolCalls ?? NO_CALLS,
        error: options.error,
      }),
    );
    return voice;
  }

  /**
   * Makes the voice session and joins its call. Call it from a click, once the microphone may be
   * asked for. A call being joined or on is left as it is; one that failed is joined again.
   */
  start(): void {
    const { isActive: active, canStart } = this.state.getLatestValue();
    if (active || !canStart) {
      return;
    }
    const mode = this.mode;
    if (mode.kind === 'preview') {
      this.change({ phase: LISTENING, isCallJoined: true, error: undefined });
      mode.onStart();
      return;
    }
    // A call that failed is left before it is joined again, and a hang-up still under way is
    // waited for, so the agent is put on the call after it was taken off, not before.
    const failed = this.voice;
    this.voice = undefined;
    this.unfollow();
    const leaving = this.leaving;
    const attempt = ++this.attempt;
    this.callTrouble = undefined;
    this.agentTrouble = undefined;
    this.change({
      phase: CONNECTING,
      caption: undefined,
      pendingApproval: undefined,
      toolCalls: NO_CALLS,
    });
    this.starting = (async () => {
      await failed?.leave().catch(() => undefined);
      await leaving;
      if (attempt !== this.attempt) {
        return undefined;
      }
      let voice: VoiceSession;
      try {
        voice = await mode.create();
      } catch (cause) {
        if (attempt === this.attempt) {
          this.callTrouble = callFailure(cause);
          this.change({ phase: FAILED, isCallJoined: false });
        }
        return undefined;
      }
      if (attempt !== this.attempt) {
        // Hung up meanwhile: the hang-up leaves it.
        return voice;
      }
      this.voice = voice;
      this.follow(voice);
      // A failed join is in the voice session's state, which `follow` shows.
      await voice.join().catch(() => undefined);
      return undefined;
    })();
  }

  /** Turns this device's microphone off or on. The agent stays on the call either way. */
  setMuted(muted: boolean): void {
    if (this.mode.kind === 'preview') {
      this.change({ isMuted: muted });
      return;
    }
    // A failure is in the voice session's state, which `follow` shows.
    this.voice?.setMuted(muted).catch(() => undefined);
  }

  toggleMute(): void {
    this.setMuted(!this.state.getLatestValue().isMuted);
  }

  /**
   * Turns this device's camera on or off, on the call. While it is on, the agent can look
   * through it: its vision skill asks what the camera showed, and the session answers.
   */
  setCameraEnabled(enabled: boolean): void {
    if (this.mode.kind === 'preview') {
      this.change({ isCameraEnabled: enabled });
      return;
    }
    // A failure is in the voice session's state, which `follow` shows.
    this.voice?.setCameraEnabled(enabled).catch(() => undefined);
  }

  /**
   * Leaves the call. The voice of an `AgentSessionState` takes the agent back to writing, and a
   * voice session made with `VoiceSession.start` is closed.
   */
  hangUp(): void {
    this.leave(false);
  }

  /** Leaves the call and ends the session, for everybody on it. */
  end(): void {
    this.leave(true);
  }

  /**
   * Allows or declines the tool call `toolCallId`, which waits for the person. `pendingApproval`
   * shows the answer on its way, and that it failed if it could not be sent.
   */
  decideTool(toolCallId: string, allowed: boolean): void {
    if (this.mode.kind === 'preview') {
      this.mode.onDecideTool(toolCallId, allowed);
      return;
    }
    const session = this.voice?.session;
    if (!session) {
      return;
    }
    // A call not waiting on this socket, as while one that came back catches up, would take
    // the answer without sending it: the person answers again once it waits.
    if (!session.asks(toolCallId)) {
      this.marked(toolCallId, { isSending: false, failed: true });
      return;
    }
    this.marked(toolCallId, { isSending: true, failed: false });
    try {
      session.decide(toolCallId, { allowed });
    } catch {
      this.marked(toolCallId, { isSending: false, failed: true });
    }
  }

  /**
   * How loud whoever is talking is, from 0 to 1, measured from the call's audio: the agent while
   * it speaks, the person while they do, and undefined otherwise or where the browser has no Web
   * Audio. Read it once a frame, for a visualization: it is not in `state`, so reading it often
   * redraws nothing.
   */
  audioLevel(): number | undefined {
    if (this.mode.kind === 'preview') {
      const { phase } = this.state.getLatestValue();
      return phase.kind === 'speaking' || phase.kind === 'listening'
        ? this.mode.level
        : undefined;
    }
    return this.level;
  }

  /**
   * @internal Leaves the call, as `hangUp()` does, and resolves once it is left: the state it is
   * the voice of moving to another conversation. It can start again, on that one.
   */
  async leaveCall(): Promise<void> {
    this.leave(false);
    await this.leaving;
  }

  /** Leaves the call, as `hangUp()` does, and resolves once it is left. */
  async close(): Promise<void> {
    if (this.mode.kind === 'preview') {
      return;
    }
    this.leave(false);
    this.change({ canStart: false });
    await this.leaving;
  }

  private leave(endingSession: boolean): void {
    const mode = this.mode;
    if (mode.kind === 'preview') {
      this.change({ phase: IDLE, isCallJoined: false, caption: undefined });
      mode.onHangUp();
      return;
    }
    const starting = this.starting;
    this.starting = undefined;
    this.attempt++;
    this.unfollow();
    const joined = this.voice;
    this.voice = undefined;
    this.callTrouble = undefined;
    this.agentTrouble = undefined;
    this.change({
      phase: IDLE,
      ...(endingSession && mode.oneSession ? { canStart: false } : {}),
      isMuted: false,
      isCallJoined: false,
      isCameraEnabled: false,
      call: undefined,
      caption: undefined,
      pendingApproval: undefined,
      toolCalls: NO_CALLS,
    });
    if (!joined && !starting) {
      return;
    }
    const before = this.leaving;
    this.leaving = (async () => {
      await before;
      // A call still being joined is left once its voice session is made. One never made can
      // still have put the agent on the call.
      const voice = joined ?? (await starting);
      if (endingSession) {
        await voice?.end().catch(() => undefined);
        return;
      }
      await voice?.leave().catch(() => undefined);
      await mode.onLeave?.().catch(() => undefined);
    })();
  }

  /**
   * Shows the voice session: the call, the microphone, what failed, what the agent asks and the
   * tools it calls. The calls of what was said before the call, in writing, are not shown.
   */
  private follow(voice: VoiceSession): void {
    const since = Date.now();
    const before = new Set(
      voice.session.state.getLatestValue().turns.map((turn) => turn.id),
    );
    const startedAt = new Map<string, number>();
    const made = new Map<
      string,
      { readonly from: ToolCall; readonly call: AIToolCall }
    >();
    let wasJoined = false;
    const call = voice.state.subscribeWithSelector(
      ({ call: activeCall, isMuted, isCameraEnabled, failure }) => ({
        call: activeCall,
        isMuted,
        isCameraEnabled,
        failure,
      }),
      ({ call: activeCall, isMuted, isCameraEnabled, failure }) => {
        this.callTrouble = failure;
        if (activeCall !== this.state.getLatestValue().call) {
          this.metering?.();
          this.metering = activeCall
            ? this.meter(activeCall, voice)
            : undefined;
        }
        if (activeCall) {
          wasJoined = true;
          // Joined: ready until the call's audio says otherwise.
          const phase = this.state.getLatestValue().phase;
          this.change({
            call: activeCall,
            isCallJoined: true,
            isMuted,
            isCameraEnabled,
            phase:
              phase.kind === 'connecting' || !isActive(phase) ? READY : phase,
          });
        } else if (failure) {
          // The join failed, or the session under the call went and took the call with it.
          this.change({
            call: undefined,
            isCallJoined: false,
            isMuted,
            isCameraEnabled,
            phase: FAILED,
            caption: undefined,
          });
        } else if (wasJoined) {
          // Left by itself, with nothing wrong: the call is over.
          this.later(voice, () => this.hangUp());
        } else {
          this.change({ isMuted });
        }
      },
    );
    let wasOnCall = voice.session.state.getLatestValue().isOnCall;
    const session = voice.session.state.subscribeWithSelector(
      sessionShown,
      ({ approvals, failure, isOnCall, connection }) => {
        this.asked(approvals[0]);
        this.agentTrouble =
          failure && failure.at >= since ? failure : undefined;
        this.change({});
        // A session that stopped being live under the call is the voice session's to show, as
        // the failure it leaves with: hanging up here would clear it.
        if (wasOnCall && !isOnCall && isLive({ connection })) {
          // Voice was stopped, here or on another device: the conversation goes on in writing.
          this.later(voice, () => this.hangUp());
        }
        wasOnCall = isOnCall;
      },
    );
    const calls = voice.session.state.subscribeWithSelector(
      callsShown,
      ({ turns, toolCalls, activity }) => {
        const onCall = turns.filter((turn) => !before.has(turn.id));
        const shown = activeToolCalls(
          { turns: onCall, toolCalls, activity },
          startedAt,
          made,
          Date.now(),
        );
        const current = this.state.getLatestValue().toolCalls;
        this.change({
          toolCalls: sameItems(shown, current) ? current : Object.freeze(shown),
        });
      },
    );
    this.following.push(call, session, calls);
  }

  private unfollow(): void {
    for (const stop of this.following.splice(0)) {
      stop();
    }
    this.metering?.();
    this.metering = undefined;
  }

  /** Runs `then` once the update under way is over, if `voice` is still the one followed. */
  private later(voice: VoiceSession, then: () => void): void {
    queueMicrotask(() => {
      if (this.voice === voice) {
        then();
      }
    });
  }

  /**
   * Hears the call's audio, and every `TICK_MS` works out the phase, the level and the caption
   * from it and from the conversation. What was said before the call, in writing, is neither
   * captioned nor waited on. The agent leaving the call by itself hangs up: nothing on the
   * session's socket says the call lost it.
   */
  private meter(call: Call, voice: VoiceSession): () => void {
    const agentMeter = new VoiceMeter(0.04);
    const personMeter = new VoiceMeter(0.02);
    const presence = new VoicePresence(performance.now());
    const captions = new VoiceCaptionTracker();
    const before = new Set(
      voice.session.state.getLatestValue().turns.map((turn) => turn.id),
    );
    let agentStream: MediaStream | undefined;
    let agentLevel = new AudioLevel(undefined);
    let personStream: MediaStream | undefined;
    let personLevel = new AudioLevel(undefined);
    let agentSpeaking = false;
    let personSpeaking = false;
    let agentCallLevel = 0;
    let personCallLevel = 0;
    let agentSeen = false;
    let agentHere = false;

    const remote = call.state.remoteParticipants$.subscribe(
      (participants: StreamVideoParticipant[]) => {
        // The agent is the participant the session names as `user_id`, who the router joins the
        // call as: on a call somebody else is on too, their voice is not the agent's.
        const agent = voice.session.state.getLatestValue().session.user_id;
        const theAgent = agent
          ? participants.find((each) => each.userId === agent)
          : participants.find((each) => each.audioStream);
        // The agent's track can change when the call resubscribes, so the level follows whichever
        // one is current.
        const stream = theAgent?.audioStream;
        if (stream !== agentStream) {
          agentLevel.stop();
          agentStream = stream;
          agentLevel = new AudioLevel(stream);
        }
        agentSpeaking = theAgent?.isSpeaking === true;
        agentCallLevel = theAgent?.audioLevel ?? 0;
        // Only the agent having been on the call and no longer being on it says it left.
        agentHere = agent ? theAgent !== undefined : false;
        if (agentHere) {
          agentSeen = true;
        } else if (agentSeen && joinedNow(call)) {
          // Only on a call that is up: one reconnecting or migrating empties its participants
          // until it is back, and the agent with them.
          this.later(voice, () => {
            if (!agentHere && joinedNow(call)) {
              this.hangUp();
            }
          });
        }
      },
    );
    const local = call.state.localParticipant$.subscribe((participant) => {
      personSpeaking = participant?.isSpeaking === true;
      personCallLevel = participant?.audioLevel ?? 0;
    });
    const microphone = call.microphone.state.mediaStream$?.subscribe(
      (stream) => {
        const next = stream ?? undefined;
        if (next !== personStream) {
          personLevel.stop();
          personStream = next;
          personLevel = new AudioLevel(next);
        }
      },
    );

    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const agentRaw = agentLevel.read();
      const personRaw = personLevel.read();
      // Without Web Audio, as on React Native, the call's own word on who speaks, and how loudly,
      // is all there is.
      const agent =
        agentRaw === null
          ? agentSpeaking
            ? agentCallLevel
            : undefined
          : agentMeter.read(agentRaw, now);
      const person =
        personRaw === null
          ? personSpeaking
            ? personCallLevel
            : undefined
          : personMeter.read(personRaw, now);
      const agentAudible =
        agentRaw === null ? agentSpeaking : agent !== undefined;
      const { activity, turns } = voice.session.state.getLatestValue();
      const latest = turns[turns.length - 1];
      const turn = latest && !before.has(latest.id) ? latest : undefined;
      const phase: OnCallPhase = presence.step({
        now,
        agentAudible,
        personSpeaking,
        state: activity.kind,
        skills: activity.skills,
        turn,
      });
      const caption = captions.update({
        turn,
        agentIsAudible: agentAudible,
        agentIsAnswering:
          activity.kind === 'responding' || activity.kind === 'working',
        now,
        elapsed: now - last,
      });
      last = now;
      this.level =
        phase.kind === 'speaking'
          ? agent
          : phase.kind === 'listening'
            ? person
            : undefined;
      const shown = this.state.getLatestValue();
      if (shown.phase.kind === 'failed') {
        return;
      }
      this.change({
        phase: samePhase(phase, shown.phase) ? shown.phase : phase,
        caption,
      });
    }, TICK_MS);

    return () => {
      clearInterval(timer);
      remote.unsubscribe();
      local.unsubscribe();
      microphone?.unsubscribe();
      agentLevel.stop();
      personLevel.stop();
      this.level = undefined;
    };
  }

  /** Shows `request`, keeping how its answer is getting on when it is the one shown already. */
  private asked(request: ToolApprovalRequest | undefined): void {
    const shown = this.state.getLatestValue().pendingApproval;
    if (!request) {
      this.change({ pendingApproval: undefined });
      return;
    }
    if (shown?.request === request) {
      return;
    }
    const same = shown?.request.id === request.id ? shown : undefined;
    this.change({
      pendingApproval: Object.freeze({
        request,
        isSending: same?.isSending ?? false,
        failed: same?.failed ?? false,
      }),
    });
  }

  private marked(
    toolCallId: string,
    how: { isSending: boolean; failed: boolean },
  ): void {
    const shown = this.state.getLatestValue().pendingApproval;
    if (shown?.request.id === toolCallId) {
      this.change({ pendingApproval: Object.freeze({ ...shown, ...how }) });
    }
  }

  /**
   * Applies `patch`, works `isActive` out again, and `error` too unless this is a preview, and
   * publishes if anything moved.
   */
  private change(patch: Partial<Omit<VoiceStateValue, 'isActive'>>): void {
    const merged = { ...this.state.getLatestValue(), ...patch };
    const error: VoiceTrouble | undefined =
      this.mode.kind === 'preview'
        ? merged.error
        : this.callTrouble
          ? sameTrouble(merged.error, 'call', this.callTrouble)
          : this.agentTrouble
            ? sameTrouble(merged.error, 'agent', this.agentTrouble)
            : undefined;
    publishChanged(this.state, {
      ...merged,
      isActive: isActive(merged.phase),
      error,
    });
  }
}

/** What the voice state reads of its session's state. */
const sessionShown = ({
  approvals,
  failure,
  isOnCall,
  connection,
}: SessionState) => ({
  approvals,
  failure,
  isOnCall,
  connection,
});

/** What the voice state reads of its session's state for the tool calls it shows. */
const callsShown = ({ turns, toolCalls, activity }: SessionState) => ({
  turns,
  toolCalls,
  activity,
});

/** `shown` when it already says `failure`, so an unchanged trouble is the same object. */
function sameTrouble(
  shown: VoiceTrouble | undefined,
  kind: 'call',
  failure: StreamAgentsError,
): VoiceTrouble;

function sameTrouble(
  shown: VoiceTrouble | undefined,
  kind: 'agent',
  failure: AgentFailure,
): VoiceTrouble;

function sameTrouble(
  shown: VoiceTrouble | undefined,
  kind: VoiceTrouble['kind'],
  failure: StreamAgentsError | AgentFailure,
): VoiceTrouble {
  if (shown?.kind === kind && shown.failure === failure) {
    return shown;
  }
  return Object.freeze({ kind, failure }) as VoiceTrouble;
}

/**
 * Whether `call` is up, rather than joining, reconnecting or migrating. A call without a calling
 * state to read is taken as up.
 */
const joinedNow = (call: Call): boolean => {
  const callingState: unknown = call.state.callingState;
  return callingState === undefined || callingState === 'joined';
};
