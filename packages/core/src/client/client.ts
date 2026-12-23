import { StateStore } from '@stream-io/state-store';

import { Backend } from '../backend/backend.js';
import type {
  BackendOptions,
  StreamUser,
  TokenSource,
} from '../backend/options.js';
import { speakingFor } from '../backend/backend.js';
import {
  type UserTokenOptions,
  type VerifiedToken,
} from '../backend/tokens.js';
import { Connections } from '../resources/connections.js';
import { Conversations } from '../resources/conversations.js';
import {
  claimGuestUser,
  forgetGuest,
  guestTokens,
  guestUser,
} from '../resources/guests/guests.js';
import { browserStore } from '../resources/guests/stores.js';
import {
  type Guest,
  type GuestStore,
  type GuestUserOptions,
} from '../resources/guests/types.js';
import { AgentHandle } from '../resources/handle.js';
import { Memories } from '../resources/memories.js';
import { Router, type RouterOptions } from '../resources/router.js';
import { ScheduledTasks } from '../resources/scheduled-tasks.js';
import { Simulations } from '../resources/simulations.js';
import { SpendLimits } from '../resources/spend-limits/spend-limits.js';
import type { ClientState } from '../session/state-types.js';
import { StreamPeers } from '../stream/peers.js';
import { type StreamClients } from '../stream/types.js';
import { Phone } from '../resources/phone.js';
import { Teams } from '../resources/teams.js';
import { Tools } from '../tools/tools.js';
import {
  agentsLoggerSystem,
  type AgentsLoggerScope,
  type ConfigureLoggersOptions,
} from '../logger.js';
import { isGuest, type UserFollower, userOf } from './user.js';
import { sendRequest } from './request.js';
import type { components, paths } from '../generated/api.js';

export interface StreamAgentsOptions extends BackendOptions {
  /**
   * Where the SDK's log lines go and from which level, by scope, with `default` for every scope
   * not named: handed to `agentsLoggerSystem.configureLoggers`. Without it the SDK logs at
   * `info` and above to the console. It configures the SDK, not this client alone: every
   * client logs the same way, and a client given none leaves the configuration as it is.
   *
   * ```ts
   * new StreamAgents({ logOptions: { default: { level: "warn" }, "agents:dispatch": { level: "info" } } });
   * ```
   */
  logOptions?: ConfigureLoggersOptions<AgentsLoggerScope>;
}

/** The schemas from the spec, so callers can name a request or a response they build. */
export type Schemas = components['schemas'];

/** The methods the router serves. */
export type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

type Operation<
  P extends keyof paths,
  M extends Method,
> = M extends keyof paths[P] ? NonNullable<paths[P][M]> : never;

/** The paths that answer to one method, which is what keeps `get` off a POST-only path. */
export type PathsWith<M extends Method> = {
  [P in keyof paths]: [Operation<P, M>] extends [never] ? never : P;
}[keyof paths];

type ParametersOf<Op> = Op extends { readonly parameters: infer P }
  ? P
  : unknown;

/**
 * The parameters an operation takes, with a query value allowed to be undefined.
 *
 * A caller passing one through from somewhere that may not have it should not have to
 * build the object conditionally: an undefined value is left off the query string rather
 * than sent as the word.
 */
type QueryOf<P> = {
  [K in keyof P]: K extends 'query'
    ? { [Q in keyof NonNullable<P[K]>]: NonNullable<P[K]>[Q] | undefined }
    : P[K];
};

/**
 * The JSON body an operation takes, required exactly when the spec requires it.
 *
 * Three cases rather than two, because an optional body and no body at all are different:
 * attaching a number takes one and does not need one, and a caller should be able to leave
 * it out without being able to invent one where the spec has none.
 */
type BodyOf<Op> = Op extends {
  readonly requestBody: {
    readonly content: { readonly 'application/json': infer B };
  };
}
  ? { readonly body: B }
  : Op extends {
        readonly requestBody?: {
          readonly content: { readonly 'application/json': infer B };
        };
      }
    ? { readonly body?: B }
    : { readonly body?: never };

/**
 * Everything one call needs, taken from the operation.
 *
 * The generated `parameters` already says which of `path` and `query` an operation has and
 * which are required, so it is reused rather than restated: an endpoint that grows a
 * required parameter starts failing to compile here.
 */
export type RequestOptions<Op> = QueryOf<
  Omit<ParametersOf<Op>, 'header' | 'cookie'>
> &
  BodyOf<Op> & {
    readonly signal?: AbortSignal;
    /** Sent alongside the credentials, for a header a deployment of its own wants. */
    readonly headers?: Readonly<Record<string, string>>;
    /**
     * Whether sending the request twice does what sending it once does, so a failure in
     * between may be retried. GET, PUT and DELETE are; a POST or PATCH is only when it says
     * so, such as one carrying a request id the router answers once.
     */
    readonly idempotent?: boolean;
  };

type ResponsesOf<Op> = Op extends { readonly responses: infer R } ? R : never;

/**
 * What a call answers with.
 *
 * 204 has no body and becomes void, which is most of the ways a session is acted on.
 */
export type Result<Op> = {
  [
    S in Extract<keyof ResponsesOf<Op>, 200 | 201 | 202 | 204>
  ]: ResponsesOf<Op>[S] extends {
    content: { readonly 'application/json': infer B };
  }
    ? B
    : ResponsesOf<Op>[S] extends {
          content: { readonly 'text/event-stream': string };
        }
      ? ReadableStream<Uint8Array>
      : ResponsesOf<Op>[S] extends {
            content: { readonly 'text/plain': string };
          }
        ? string
        : void;
}[Extract<keyof ResponsesOf<Op>, 200 | 201 | 202 | 204>];

/** Whether the options can be left out entirely, which they can when nothing is required. */
type Arguments<Op> =
  Record<string, never> extends RequestOptions<Op>
    ? [options?: RequestOptions<Op>]
    : [options: RequestOptions<Op>];

/**
 * The router's API, as resources: `api.simulations`, `api.memories`, `api.agent(name)`.
 *
 * ```ts
 * const api = new StreamAgents();
 * const simulation = await api.simulations.create({ name, config_id, scenario, assertion });
 * const session = await api.agent("docs").sessions.create();
 * ```
 *
 * Underneath, `get`, `post`, `put`, `patch` and `delete` take any path in the spec, typed from
 * it. They are what the resources are built on, and the way to reach an endpoint no resource
 * covers yet; code a customer reads uses the resource.
 */
export class StreamAgents {
  readonly backend: Backend;
  /** What the app's agents remember about its users. */
  readonly memories: Memories;
  /** Conversations to test an agent with, and their runs. */
  readonly simulations: Simulations;
  /** The reminders and later work agents hold for the user `setUser` named. */
  readonly scheduledTasks: ScheduledTasks;
  /** The customer's spend limits. Server side only. */
  readonly spendLimits: SpendLimits;
  /** The organization's teams and their spend limits. Server side only. */
  readonly teams: Teams;
  /** Your phone numbers and the calls placed from them. Server side only. */
  readonly phone: Phone;
  /** The accounts the app and its users hold at connectors, such as a user's Linear. Server side only. */
  readonly connections: Connections;
  /** The conversations agents hold in chat channels, reached without a live session. */
  readonly conversations: Conversations;
  /**
   * The app's tools, registered once for every agent and run by `runDispatch`. An agent is
   * offered one only where a tool group of its agent.yaml names it.
   */
  readonly tools = new Tools();
  /** @internal The chat and video clients this client's sessions share. */
  readonly peers: StreamPeers;
  /**
   * Who this client acts for, as one value: `user` is the person `setUser` named, only an id
   * for a client given no more than that, or undefined while nobody is signed in. For a page's
   * header, or anything that must change when the person does:
   *
   * ```ts
   * api.state.subscribeWithSelector(({ user }) => ({ user }), ({ user }) => show(user));
   * ```
   */
  readonly state: StateStore<ClientState>;
  /**
   * What is told whose client this is now, each time that changes: the sessions opened on it.
   * Held weakly, so a session nobody else holds, such as one never watched or closed, is not
   * kept alive by the client it was opened on.
   */
  private readonly followers = new Set<{ deref(): UserFollower | undefined }>();
  /** The handle each name was given, so `agent(name)` is the same one every time. */
  private readonly agents = new Map<string, AgentHandle>();
  /** How many followers there may be before the ones gone are swept out. */
  private sweepAt = 64;

  constructor(options: Backend | StreamAgentsOptions = {}) {
    if (options instanceof Backend) {
      this.backend = options;
    } else {
      const { logOptions, ...backend } = options;
      this.backend = new Backend(backend);
      if (logOptions) {
        agentsLoggerSystem.configureLoggers(logOptions);
      }
    }
    this.memories = new Memories(this);
    this.simulations = new Simulations(this);
    this.scheduledTasks = new ScheduledTasks(this);
    this.spendLimits = new SpendLimits(this);
    this.teams = new Teams(this, this.spendLimits);
    this.phone = new Phone(this);
    this.connections = new Connections(this);
    this.conversations = new Conversations(this);
    this.peers = new StreamPeers(this.backend);
    this.state = new StateStore<ClientState>(
      Object.freeze({ user: userOf(this.backend, undefined) }),
    );
    // Also a user changed on the backend itself, rather than through this client.
    this.backend.onUserChange(() => this.userChanged());
  }

  /**
   * Says who this client is acting for, and hands over the token that proves it.
   *
   * ```ts
   * const api = new StreamAgents({ url: accelerate, apiKey });
   * await api.setUser({ id: "jlahey", name: "Jim Lahey" }, userToken);
   * ```
   *
   * From here on the conversations this client opens belong to that user, and the ones it
   * lists are that user's own. A browser gets the token from the app's own backend, which is
   * the thing that authenticated them; nothing here mints it, because minting it needs the
   * secret and a secret in a page is a secret published.
   *
   * Another user than the one set disconnects the Stream clients `session.chat()` and
   * `session.video()` built for the last one, which would go on receiving what was theirs; the
   * next ones open once they are. The sessions this client opened as the last one let go of
   * their conversations, as `detach` does, and say so: their `connection` is `closed`
   * with `signed_out`. The same user with a new token keeps both.
   */
  setUser(user: StreamUser | string, token: TokenSource): Promise<void>;
  /**
   * Acts as a guest from `guestUser`, with the token it was minted with. One from a store is
   * renewed through it once the router refuses that token or it is about to expire.
   */
  setUser(guest: Guest): Promise<void>;
  async setUser(
    user: StreamUser | string | Guest,
    token?: TokenSource,
  ): Promise<void> {
    if (isGuest(user)) {
      const renewing =
        token === undefined ? guestTokens(this, user) : undefined;
      // Only who they are goes on, never the token they carry, which would otherwise be sent to
      // Stream Chat and Video as a field of the user.
      await this.backend.setUser(
        { id: user.id, ...(user.name ? { name: user.name } : {}) },
        token ?? renewing ?? user.token,
        { renewsGuest: renewing !== undefined },
      );
    } else {
      await this.backend.setUser(user, token as TokenSource);
    }
  }

  /**
   * The token a backend hands to one user's device, naming the user's team and usage
   * categories, fixed when it is signed so the device cannot move its work to another team.
   * Server side only: it is signed with the secret.
   *
   * ```ts
   * const token = await api.createUserToken("user-42", { team: "finance" });
   * ```
   */
  createUserToken(
    userId: string,
    options: UserTokenOptions = {},
  ): Promise<string> {
    return this.backend.createUserToken(userId, options);
  }

  /**
   * The claims of a token this app signed, or undefined when it is not one, as
   * `Backend.verifyUserToken`. Server side only. Read it before acting on a token a page sent,
   * such as claiming the guest it names:
   *
   * ```ts
   * const guest = await api.verifyUserToken(guestToken);
   * if (guest) await api.claimGuestUser(guest.user_id, account.id);
   * ```
   */
  verifyUserToken(token: string): Promise<VerifiedToken | undefined> {
    return this.backend.verifyUserToken(token);
  }

  /**
   * Forgets the user, which is what signing out is, and disconnects the Stream clients
   * `session.chat()` and `session.video()` built for them, so the device stops receiving their
   * messages and calls. It returns at once and the disconnect runs in the background; a client
   * opened next waits for it, up to `timeoutMs`, and `disconnect` does too. The sessions this
   * client opened as them let go of their conversations, which go on for the person's other
   * devices: each one's `connection` is `closed` with `signed_out`, and it is carried on
   * with `sessions.attach(id)` by whoever may. The clients the app gave with `use` stay
   * connected.
   */
  clearUser(): void {
    this.backend.clearUser();
  }

  /**
   * @internal Tells `follower` the id of whoever is signed in, the empty string for nobody, each
   * time `setUser` or `clearUser` is called, until the returned function is called or nothing
   * else holds `follower`.
   */
  onUser(follower: UserFollower): () => void {
    if (this.followers.size >= this.sweepAt) {
      for (const each of this.followers) {
        if (!each.deref()) {
          this.followers.delete(each);
        }
      }
      this.sweepAt = Math.max(64, this.followers.size * 2);
    }
    // Hermes, React Native's engine, has no WeakRef: there a follower is held until it lets go,
    // which a session does when it ends.
    const held =
      typeof WeakRef === 'function'
        ? new WeakRef(follower)
        : { deref: () => follower };
    this.followers.add(held);
    return () => {
      this.followers.delete(held);
    };
  }

  /** Whose client this is changed, or their token did: the state, the Stream clients and the sessions follow. */
  private userChanged(): void {
    const { user: before } = this.state.getLatestValue();
    const user = userOf(this.backend, before);
    if (user !== before) {
      this.state.next(Object.freeze({ user }));
    }
    this.peers.followUser();
    for (const held of [...this.followers]) {
      const follower = held.deref();
      if (follower) {
        follower.followUser(this.backend.userId);
      } else {
        this.followers.delete(held);
      }
    }
  }

  /**
   * Hands over the app's own `StreamChat` (stream-chat 9 or 10) and `StreamVideoClient`, so every
   * session opens on them rather than on second ones: an app that shows Stream Chat itself
   * keeps one socket. Connecting them, as the user `setUser` named, stays the app's job, and
   * `disconnect` leaves them alone. Without a chat client handed over, sessions read Stream
   * Chat through this package's own.
   *
   * ```ts
   * api.use({ chat: streamChat, video: videoClient });
   * ```
   */
  use(clients: StreamClients): void {
    this.peers.use(clients);
  }

  /**
   * Disconnects the Stream chat and video clients `session.chat()` and `session.video()`
   * built, once any a sign-out let go of are. Closing a session leaves them connected, since
   * other sessions share them.
   */
  disconnect(): Promise<void> {
    return this.peers.disconnect();
  }

  /**
   * Search, the one routed modality a device may reach, under a stored router config and with
   * cost labels when given. No request is made until a call.
   *
   * ```ts
   * const answer = await api.router({ config: "healthcare" }).search("what changed in the pricing page");
   * ```
   */
  router(options: RouterOptions = {}): Router {
    return new Router(this, options);
  }

  /**
   * An agent, by the name it is configured under.
   *
   * ```ts
   * const agent = api.agent("docs");
   * ```
   *
   * No request is made: this is the name in a wrapper, and a name that matches nothing is
   * refused when a session is opened rather than here. Which means addressing an agent costs
   * nothing, and is the same line whether the config was written this morning or last year.
   *
   * The same name gives the same handle for as long as the client lives, so a handle can stand
   * for its agent where identity counts, such as a React effect's dependencies.
   */
  agent(name: string): AgentHandle {
    let handle = this.agents.get(name);
    if (!handle) {
      handle = new AgentHandle(this, name);
      this.agents.set(name, handle);
    }
    return handle;
  }

  /**
   * Runs the app's tools for every session they are offered to, whoever opened it, until
   * `signal` aborts. A tool's own `timeoutMs` is how long the router waits for one of its
   * calls; without one it waits 30 seconds. A worker that also answers calls or messages
   * hosts the tools with `dispatch.host(client)` instead.
   *
   * It logs the tools it runs as it starts, a tool that throws, and every minute that saw
   * calls, how many it has handled, how long they took and how many failed, under the
   * `agents:dispatch` scope of `agentsLoggerSystem`.
   *
   * ```ts
   * const client = new StreamAgents();
   * client.tools.register({ name: "weather_lookup", description: "Look up the weather", run });
   * await client.runDispatch();
   * ```
   */
  async runDispatch(signal?: AbortSignal): Promise<void> {
    // Loaded when run: the worker's code stays out of a page or an app, and `Dispatch`, which
    // makes clients of its own, is not imported back by the client it makes.
    const { Dispatch } = await import('../agent/dispatch/dispatch.js');
    return new Dispatch({ client: this }).host(this).run(signal);
  }

  /**
   * @internal A client on this one's credential that speaks for `userId`, or for nobody when it
   * is empty: what a server holding the API secret calls the router with on a user's behalf.
   */
  speakingFor(userId: string): StreamAgents {
    return new StreamAgents(speakingFor(this.backend, userId));
  }

  /**
   * Gets or creates a guest, so somebody can talk to an agent before they sign up.
   *
   * Remembered in a cookie or in localStorage where there is one, so reloading the page is
   * the same guest with the same history rather than a stranger. Nothing is remembered on a
   * server, where there is no "this person" to remember.
   *
   * Called from a page, it asks anonymously, which Stream's hosted router refuses with a
   * `ConfigurationError`: there the app's backend calls it with its secret and hands the page
   * the guest for `setUser`.
   */
  guestUser(
    options: GuestUserOptions = {},
    store?: GuestStore,
  ): Promise<Guest> {
    return store === undefined
      ? guestUser(this, options)
      : guestUser(this, options, store);
  }

  /** Forgets the remembered guest of this client's app, which is what signing in has to do. */
  forgetGuest(store?: GuestStore): void {
    return forgetGuest(store ?? browserStore(this));
  }

  /**
   * Moves a guest's conversations onto the account they turned out to be.
   *
   * Server side only: only the backend that just authenticated the account knows which guest
   * it was, and a page able to ask could claim anybody's conversations by guessing an id.
   */
  claimGuestUser(
    guest: Guest | string,
    real: StreamUser | string,
  ): Promise<Schemas['ClaimGuestResult']> {
    return claimGuestUser(this, guest, real);
  }

  get<P extends PathsWith<'get'>>(
    path: P,
    ...options: Arguments<Operation<P, 'get'>>
  ): Promise<Result<Operation<P, 'get'>>> {
    return this.send('get', path, options[0]);
  }

  post<P extends PathsWith<'post'>>(
    path: P,
    ...options: Arguments<Operation<P, 'post'>>
  ): Promise<Result<Operation<P, 'post'>>> {
    return this.send('post', path, options[0]);
  }

  put<P extends PathsWith<'put'>>(
    path: P,
    ...options: Arguments<Operation<P, 'put'>>
  ): Promise<Result<Operation<P, 'put'>>> {
    return this.send('put', path, options[0]);
  }

  patch<P extends PathsWith<'patch'>>(
    path: P,
    ...options: Arguments<Operation<P, 'patch'>>
  ): Promise<Result<Operation<P, 'patch'>>> {
    return this.send('patch', path, options[0]);
  }

  delete<P extends PathsWith<'delete'>>(
    path: P,
    ...options: Arguments<Operation<P, 'delete'>>
  ): Promise<Result<Operation<P, 'delete'>>> {
    return this.send('delete', path, options[0]);
  }

  private owner?: AbortSignal;

  /** @internal A session keeps the identity in effect before its first request, even after detach. */
  forSession(): StreamAgents {
    if (this.owner) return this;
    // Share the backend, application peers and user followers. Only the HTTP and socket
    // lifetime differs. Reusing this view for forks prevents rebinding a stale handle.
    const scoped = Object.create(this) as StreamAgents;
    scoped.owner = this.backend.userSignal;
    scoped.onUser = this.onUser.bind(this);
    return scoped;
  }

  /** @internal */
  get userSignal(): AbortSignal {
    return this.owner ?? this.backend.userSignal;
  }

  private send<T>(
    method: Method,
    template: string,
    options: unknown,
  ): Promise<T> {
    return sendRequest<T>(
      this.backend,
      method,
      template,
      options,
      this.userSignal,
    );
  }
}
