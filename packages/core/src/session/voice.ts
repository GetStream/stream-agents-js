import type { StreamAgents } from '../client/client.js';
import type { Schemas } from '../client/client.js';

/**
 * The agent talking on a session's call, `agent:<session id>`.
 *
 * Typed and spoken turns are one conversation, with one history and one channel, whether
 * voice is on or not.
 */
export class Voice {
  private readonly client: StreamAgents;
  private readonly sessionId: string;
  private readonly describing: () => (session: Schemas['Session']) => void;
  private readonly settled: (on: boolean) => Promise<void>;
  private readonly onCall: () => boolean;
  private putOn: boolean;
  /**
   * `start()` was asked and its own `joined` with `on_call` has not been read yet: a `joined`
   * saying the agent left, read meanwhile, was sent before the router put it on, and is no news.
   */
  private joining = false;

  /**
   * `describing`, asked as each change goes, takes the session as the router answered it, and
   * `settled` waits for the state to say what the answer did.
   */
  constructor(
    client: StreamAgents,
    sessionId: string,
    describing: () => (session: Schemas['Session']) => void,
    settled: (on: boolean) => Promise<void> = async () => undefined,
    openedOnCall = false,
    onCall: () => boolean = () => false,
  ) {
    this.putOn = openedOnCall;
    this.onCall = onCall;
    this.client = client;
    this.sessionId = sessionId;
    this.describing = describing;
    this.settled = settled;
  }

  /**
   * @internal Whether the agent is on the call by this client's doing: the session was on it
   * when this client opened it, or `start()` put it there, and `stop()` has not taken it off
   * since. Unlike the state's `isOnCall`, a call another device started after that does not
   * count.
   */
  get startedHere(): boolean {
    return this.putOn;
  }

  /**
   * @internal A `joined` said whether the agent is on the call. Taken off it, here or elsewhere,
   * this client no longer put it there: a call started again is the starter's to end.
   */
  heard(onCall: boolean): void {
    if (onCall) {
      this.joining = false;
    } else if (!this.joining) {
      this.putOn = false;
    }
  }

  /**
   * Has the agent join the call and carry the conversation on there. Already on does nothing.
   * The state's `isOnCall` says it is there once this resolves.
   */
  async start(): Promise<Schemas['Session']> {
    const answered = this.describing();
    // Already on, the router sends no `joined` for this.
    this.joining = !this.onCall();
    let started: Schemas['Session'];
    try {
      started = await this.client.post('/v1/agents/sessions/{id}/voice', {
        path: { id: this.sessionId },
      });
    } catch (cause) {
      this.joining = false;
      throw cause;
    }
    answered(started);
    this.putOn = true;
    await this.settled(Boolean(started.call_id));
    return started;
  }

  /** Takes the agent off the call and carries the conversation on in writing. Already off does nothing. */
  async stop(): Promise<Schemas['Session']> {
    const answered = this.describing();
    const stopped = await this.client.delete('/v1/agents/sessions/{id}/voice', {
      path: { id: this.sessionId },
    });
    answered(stopped);
    this.putOn = false;
    this.joining = false;
    await this.settled(Boolean(stopped.call_id));
    return stopped;
  }
}
