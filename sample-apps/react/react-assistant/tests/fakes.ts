// What the screen and its view are tested against: a router and Stream Chat that do what a test
// says, recording what they were asked.
import { StateStore } from '@stream-io/state-store';
import type {
  Schemas,
  Session,
  SessionState,
  Tools,
} from '@stream-io/stream-agents';

import type {
  MediaPlatform,
  VoiceCall,
  VoiceCallState,
  VoiceParticipant,
} from '@stream-io/stream-agents/voice';

// The core's own seam for what a voice call dials, as its tests plug fakes into it: these tests
// run against the core's source (vitest.config.ts), where it is.
import { plugVoiceCalls } from '../../../../packages/core/src/voice-call/calls';
import type { ChatScreenDeps } from '../src/chatScreen';

export type Message = {
  id: string;
  text: string;
  custom: Record<string, unknown>;
  user?: { id: string };
};

/** A stream-chat 10 channel: its messages are its paginator's. */
export class FakeChannel {
  readonly messagePaginator = {
    pageSize: 0,
    state: new StateStore<{
      items: Message[] | undefined;
      hasMoreTail: boolean;
    }>({ items: undefined, hasMoreTail: false }),
    get hasMoreTail() {
      return this.state.getLatestValue().hasMoreTail;
    },
    toTail: async () => undefined,
  };

  constructor(private readonly latest: Message[] = []) {}

  on() {
    return { unsubscribe: () => undefined };
  }
  activate() {
    return () => undefined;
  }
  async watch() {
    this.messagePaginator.state.next({
      items: [...this.latest],
      hasMoreTail: false,
    });
    return this;
  }
  async reload() {
    return this;
  }
}

/** A session on the router, recording what it was asked and how it was let go. */
export class FakeSession {
  closed = 0;
  detached = 0;
  deleted = 0;
  voiceStarted = false;
  /** How many times voice was asked to stop. */
  voiceStops = 0;
  /** Who the page opened it as. */
  readonly openedAs = 'juno-owner';
  readonly asked: { text: string; options: Record<string, unknown> }[] = [];
  /** What a session publishes, here as it is when nothing has happened yet. */
  readonly state: StateStore<SessionState>;
  readonly responses = {
    create: async (text: string, options: Record<string, unknown> = {}) => {
      this.asked.push({ text, options });
      return {};
    },
  };
  readonly voice = {
    // As the session's own does: the router's answer says the agent is on the call, or not.
    start: async () => {
      this.voiceStarted = true;
      this.state.partialNext({ isOnCall: true });
    },
    stop: async () => {
      this.voiceStops += 1;
      this.voiceStarted = false;
      this.state.partialNext({ isOnCall: false });
    },
  };
  /** The tools given to the session since it opened, by name, as the router holds them. */
  readonly added = new Map<string, Tools>();
  /** Why the router refuses the next tools given, once. */
  refuseNext: string | undefined;

  /**
   * @param conversationId The channel the conversation is kept in, which an incognito session has none of.
   * @param starting What the socket of a session handed back unstarted waits for to open, as
   *   `attach` with `start: false` hands it back; undefined for one created with its socket open.
   */
  constructor(
    readonly id: string,
    private readonly channel: FakeChannel,
    readonly conversationId: string,
    private readonly starting: Promise<void> | undefined,
  ) {
    this.state = new StateStore<SessionState>({
      // `user_id` is who the agent joins the call as: the router's own name for it, by default.
      session: {
        id,
        agent_id: 'juno',
        user_id: 'vision-agent',
        call_id: '',
      } as Schemas['Session'],
      connection: starting
        ? { kind: 'closed', reason: 'unwatched' }
        : { kind: 'connected' },
      turns: [],
      toolCalls: new Map(),
      approvals: [],
      activity: { kind: 'idle', skills: [] },
      failure: undefined,
      isOnCall: false,
      speech: undefined,
      isAwaitingSpeech: false,
    } as unknown as SessionState);
  }

  /** Opens the socket of a session handed back unstarted. */
  async start() {
    await this.starting;
    this.state.partialNext({
      connection: { kind: 'connected' },
    } as Partial<SessionState>);
  }

  async addTools(tools: Tools) {
    const refused = this.refuseNext;
    this.refuseNext = undefined;
    if (refused) throw new Error(refused);
    const names = tools.declared().map(({ name }) => name);
    if (names.some((name) => this.added.has(name)))
      throw new Error('409: the session has a tool by that name');
    for (const name of names) this.added.set(name, tools);
  }
  async removeTool(name: string) {
    if (!this.added.delete(name)) throw new Error(`404: no tool named ${name}`);
  }

  async chat() {
    return { client: {}, channel: this.channel };
  }
  /** This device's camera, which the fakes never turn on. */
  readonly camera = {
    state: new StateStore({ isCameraEnabled: false, failure: undefined }),
    setCameraEnabled: async () => undefined,
  };
  on() {
    return () => undefined;
  }
  interrupt() {}
  /** What the person answered the tools that asked. */
  readonly decided: { id: string; allowed: boolean }[] = [];
  decide(id: string, { allowed }: { allowed: boolean }) {
    this.decided.push({ id, allowed });
    this.state.partialNext({
      approvals: this.state
        .getLatestValue()
        .approvals.filter((asked) => asked.id !== id),
    });
  }
  asks(id: string) {
    return this.state.getLatestValue().approvals.some((one) => one.id === id);
  }
  asksInTurn(id: string) {
    return this.asks(id);
  }
  /** The agent asks before it runs the call `id`. */
  ask(id: string) {
    this.state.partialNext({
      approvals: [{ id, name: 'refund', arguments: {} }],
    } as unknown as Partial<SessionState>);
  }
  prunes() {
    return () => undefined;
  }
  declineLogin() {}
  async close() {
    this.closed += 1;
  }
  async detach() {
    this.detached += 1;
  }
  async delete() {
    this.deleted += 1;
  }
}

/** The agent on the call, as the session's `user_id` names it. */
export const AGENT_ON_CALL = { userId: 'vision-agent' };
/** Somebody else on the call. */
export const GUEST = { userId: 'guest' };

/** Somebody on the call, as the call's state lists them. */
function onCall(userId: string, isLocal = false): VoiceParticipant {
  return Object.freeze({
    sessionId: `${userId}-session`,
    userId,
    name: userId,
    image: '',
    isLocal,
    publishesAudio: true,
    audioStream: undefined,
    isSpeaking: false,
    isDominantSpeaker: false,
    audioLevel: 0,
    joinedAt: undefined,
  });
}

const NOBODY: VoiceCallState = Object.freeze({
  callingState: 'idle',
  participants: Object.freeze([]),
  localParticipant: undefined,
  isMuted: true,
  isAudioBlocked: false,
  audioOutput: undefined,
});

/**
 * The call voice mode joins, whose other participants are the agent and whoever else came
 * (`others`). Every join dials this same call; joining and leaving it are counted.
 */
class FakeVoiceCall implements VoiceCall {
  readonly type = 'agent';
  readonly id = 'call';
  readonly cid = 'agent:call';
  joins = 0;
  leaves = 0;
  /** What a join waits for before it is on the call, when a test holds it. */
  held: Promise<void> | undefined;
  readonly state = new StateStore<VoiceCallState>(NOBODY);
  private remote: VoiceParticipant[] = [];

  /** Who else is on the call: `users`, beside this device once it has joined. */
  others(users: { userId: string }[]): void {
    this.remote = users.map(({ userId }) => onCall(userId));
    const { localParticipant } = this.state.getLatestValue();
    this.state.partialNext({
      participants: Object.freeze(
        localParticipant ? [localParticipant, ...this.remote] : this.remote,
      ),
    });
  }

  /** Starts the next test with nobody on the call, never joined. */
  reset(): void {
    this.joins = 0;
    this.leaves = 0;
    this.held = undefined;
    this.remote = [];
    this.state.next(NOBODY);
  }

  async join(): Promise<void> {
    this.state.partialNext({ callingState: 'joining' });
    await this.held;
    this.joins += 1;
    const me = onCall('me', true);
    this.state.partialNext({
      callingState: 'joined',
      localParticipant: me,
      participants: Object.freeze([me, ...this.remote]),
    });
  }

  async setMuted(muted: boolean): Promise<void> {
    this.state.partialNext({ isMuted: muted });
  }

  async leave(): Promise<void> {
    this.leaves += 1;
    this.state.partialNext({
      callingState: 'left',
      localParticipant: undefined,
      participants: Object.freeze([]),
    });
  }

  async resumeAudio(): Promise<void> {}
  async setAudioOutput(): Promise<void> {}
  remoteAudioLevel(): number | null {
    return null;
  }
  keepAudioUnlocked(): void {}
}

export const voiceCall = new FakeVoiceCall();

/** The page this call runs on, which none of the fakes reach. */
const nowhere = {
  createPeerConnection: () => {
    throw new Error('the fake call makes no peer connection');
  },
  getMicrophone: () => Promise.reject(new Error('no microphone here')),
  onNetworkChange: () => () => undefined,
  clientDetails: () => Promise.resolve({}),
} as unknown as MediaPlatform;

// Voice mode dials `voiceCall`, as `session` (the router's fake) says who joins it.
plugVoiceCalls({
  factory: () => voiceCall,
  platform: nowhere,
  credentials: async () => ({
    apiKey: 'key',
    userId: 'juno-owner',
    token: async () => 'token',
  }),
});

/**
 * A router whose sessions open when the test says (`open()`): a new one is created then, and a
 * listed one, handed back at once, opens its socket then. Each is kept in `channel`, or in none
 * for an incognito chat.
 */
export function router(
  channel = new FakeChannel(),
  { incognito = false } = {},
) {
  const sessions: FakeSession[] = [];
  const asked: (string | undefined)[] = [];
  let release: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => (release = resolve));
  const deps: ChatScreenDeps = {
    open: async (sessionId) => {
      asked.push(sessionId);
      // Creating a session takes the router a while; reading one it has does not.
      if (sessionId === undefined) await opened;
      const id = sessionId ?? `new-${sessions.length + 1}`;
      const session = new FakeSession(
        id,
        channel,
        incognito ? '' : `agent:${id}`,
        sessionId === undefined ? undefined : opened,
      );
      sessions.push(session);
      return session as unknown as Session;
    },
    signIn: async () => true,
    incognito,
  };
  return { deps, sessions, asked, open: () => release() };
}

export const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Waits until `condition` holds, failing the test after a second. */
export async function until(condition: () => boolean): Promise<void> {
  const deadline = Date.now() + 1000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('timed out waiting');
    await settle();
  }
}

/** A listed conversation's channel: a question and its reply. */
export const EARLIER: Message[] = [
  { id: 'q1', text: 'Plan a weekend in Lisbon', custom: {} },
  { id: 'r1', text: 'Here is a plan', custom: { ai_generated: true } },
];
