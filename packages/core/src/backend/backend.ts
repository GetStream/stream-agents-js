import { ConfigurationError } from '../errors/index.js';
import { trimEnd } from '../internal/trim.js';
import { MAX_TIMER_MS } from '../internal/time.js';
import { categoryClaims, checkedCategories } from './categories.js';
import { clientHeaders, clientName, runsOnNode } from './client-info.js';
import {
  API_KEY_ENV,
  API_KEY_PARAM,
  API_SECRET_ENV,
  APP_ENV,
  AUTHENTICATE_ENV,
  type BackendOptions,
  boolean,
  CUSTOMER_ENV,
  DEFAULT_URL,
  env,
  globalWebSocket,
  hasEnvironment,
  type NodeWebSocketConstructor,
  ORGANIZATION_ENV,
  type StreamCredentials,
  type StreamUser,
  type TokenSource,
  type WebSocketConstructor,
  type WebSocketLike,
  WS_AUTH_PROTOCOL_PREFIX,
  WS_PROTOCOL,
} from './options.js';
import { hosted, keptRegions, routerUrl } from './region.js';
import {
  expiresSoon,
  EXPIRY_MARGIN_MS,
  REDACTED,
  signToken,
  TOKEN_VALIDITY_SECONDS,
  unsignedToken,
  type UserTokenOptions,
  type VerifiedToken,
  verifyToken,
} from './tokens.js';

/** How many tokens of its own a backend keeps signed at once. */
const MINTED_LIMIT = 64;

/** How many times a request safe to send twice is retried when nothing says. */
const DEFAULT_MAX_RETRIES = 2;

/** How long a request waits for the router to start answering when nothing says. */
const DEFAULT_TIMEOUT_MS = 60_000;

/**
 * Where the router is and who is calling it.
 *
 * Three ways to say who that is, and which one a deployment takes is a property of the
 * deployment rather than a choice: a customer id for a router with nothing in front of it,
 * a key and secret for a process the customer runs, and a key and a token for a browser.
 */
export class Backend {
  readonly url: string;
  readonly appId: string;
  readonly organizationId: string;
  readonly customerId: string;
  readonly apiKey: string;
  /** Whether the credential is spelled for Stream's proxy rather than for the router. */
  readonly authenticate: boolean;
  /** The team the work is counted under, or undefined. */
  readonly team: string | undefined;
  /** The usage categories the work is counted against, sorted, each once. */
  readonly usageCategories: readonly string[];
  /** How many times a transient failure of a request safe to send twice is retried. */
  readonly maxRetries: number;
  /** How long a request waits for the router to start answering, or 0 for as long as it takes. */
  readonly timeoutMs: number;
  /** Whether the router is told the customer rather than shown a credential. */
  private readonly byCustomer: boolean;
  /**
   * Mutable, and `declaredSecret` is what says whether it may be dropped: a secret that was
   * passed is the caller's own claim to be the app's backend, and one that was only lying
   * about in the environment is not.
   */
  private apiSecret: string;
  private readonly declaredSecret: boolean;
  /**
   * Who this is acting for and what it holds for them, which `setUser` replaces.
   *
   * Mutable because a browser has no credential when the page loads: the client is built
   * against a URL and a key, and the token arrives once the app knows who is looking at it.
   */
  private userIdValue: string;
  private lifetime = new AbortController();
  private token: TokenSource | undefined;
  /**
   * Whether the token is a guest's that renews through their store, whose renewal goes with the
   * key alone: carrying the token it is renewing, it would wait on itself.
   */
  private renewsGuest = false;
  /**
   * What a token function last answered, kept until the router refuses it or it is about
   * to expire. Fetching one per request would put the app's own backend on the path of
   * every call this SDK makes.
   */
  private fetched: string | undefined;
  /** The fetch in flight, shared by every request that needs a token while it runs. */
  private fetching: Promise<string> | undefined;
  private user: StreamUser | undefined;
  /** Told when `setUser` or `clearUser` changes who this acts for: see `onUserChange`. */
  private userListeners = new Set<() => void>();
  /** The end user `actingFor` named, sent beside this backend's own credential. */
  private actingForValue = '';
  /**
   * The tokens this backend signed with its secret, by their claims, kept until a minute before
   * they expire: signing one is a key import and an HMAC, and every request carries one.
   */
  private minted = new Map<
    string,
    { token: Promise<string>; expiresAt: number }
  >();
  private readonly fetchImpl: typeof fetch;
  private readonly webSocketImpl: WebSocketConstructor | undefined;

  constructor(options: BackendOptions = {}) {
    this.team = options.team || undefined;
    this.usageCategories = checkedCategories(
      this.team,
      options.usageCategories ?? [],
    );
    if (options.token && this.carriesCategories) {
      throw new ConfigurationError(CATEGORIES_BESIDE_TOKEN);
    }
    this.url = trimEnd(routerUrl(options), '/');
    this.appId =
      options.appId ??
      options.customerId ??
      env(APP_ENV) ??
      env(CUSTOMER_ENV) ??
      '';
    this.organizationId = options.organizationId ?? env(ORGANIZATION_ENV) ?? '';
    this.customerId = this.appId;
    const explicitLocal = Boolean(options.appId || options.customerId);
    this.apiKey =
      options.apiKey ?? (explicitLocal ? '' : (env(API_KEY_ENV) ?? ''));
    this.apiSecret =
      options.apiSecret ?? (options.token ? '' : (env(API_SECRET_ENV) ?? ''));
    this.declaredSecret = Boolean(options.apiSecret);
    this.token = options.token;
    this.userIdValue = options.userId ?? '';
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    if (!Number.isInteger(this.maxRetries) || this.maxRetries < 0) {
      throw new ConfigurationError(
        `maxRetries is a count of retries, not ${String(options.maxRetries)}`,
      );
    }
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    if (
      !Number.isFinite(this.timeoutMs) ||
      this.timeoutMs < 0 ||
      this.timeoutMs > MAX_TIMER_MS
    ) {
      throw new ConfigurationError(
        `timeoutMs is a number of milliseconds up to ${MAX_TIMER_MS}, or 0 for no limit, not ${String(options.timeoutMs)}`,
      );
    }
    this.authenticate =
      options.authenticate ??
      (boolean(env(AUTHENTICATE_ENV)) || hosted(this.url));
    this.byCustomer =
      !this.authenticate &&
      Boolean(this.appId) &&
      (explicitLocal || !this.apiKey);
    this.webSocketImpl = options.webSocket ?? globalWebSocket();

    // Bound, because a browser only lets fetch be called on the window: kept as a field and
    // called as this object's method, it throws "Illegal invocation" on every request.
    const chosen = options.fetch ?? globalThis.fetch?.bind(globalThis);
    if (!chosen) {
      throw new ConfigurationError(
        'there is no fetch here; pass one as the fetch option or run on Node 22 or newer',
      );
    }
    this.fetchImpl = chosen;

    // Falling back to the unsigned token of a router in noauth mode would send a request the
    // router refuses, and report it as whatever the router says rather than as what it is. This one is checked
    // here rather than at first use because it is a contradiction in what was passed, not a
    // credential that has yet to arrive.
    if (this.authenticate && !this.apiKey) {
      throw new ConfigurationError(
        options.apiKey === undefined && explicitLocal && env(API_KEY_ENV)
          ? `${API_KEY_ENV} is not read when appId or customerId is passed: pass apiKey`
          : `${API_KEY_ENV} is not set: pass apiKey or set the ${API_KEY_ENV} environment variable`,
      );
    }
  }

  /** @internal Ends on sign-out or a change of identity, including a switch away and back. */
  get userSignal(): AbortSignal {
    return this.lifetime.signal;
  }

  /** Who this is acting for, which is empty until a token or a user id says. */
  get userId(): string {
    return this.userIdValue;
  }

  /** The end user `actingFor` named, beside this backend's own credential, or the empty string. */
  get actsFor(): string {
    return this.actingForValue;
  }

  /** The user `setUser` was given, for a caller that wants their name back. */
  get identity(): StreamUser | undefined {
    return this.user;
  }

  /**
   * Says who this client is acting for, and hands over the token that proves it.
   *
   * A browser has no credential when the page loads: the app knows who is looking at it
   * only after its own backend has said so, which is also where the token comes from. So
   * the client is built against a URL and a key, and this arrives afterwards.
   *
   * It is async because it is what a caller awaits before making a request — nothing is
   * fetched here, but `await client.setUser(...)` is the line that reads as "from here on
   * this is Jim", and making it synchronous would invite requests that raced it.
   */
  async setUser(
    user: StreamUser | string,
    token: TokenSource,
    options: { renewsGuest?: boolean } = {},
  ): Promise<void> {
    const named = typeof user === 'string' ? { id: user } : user;
    if (!named.id) {
      throw new ConfigurationError('a user needs an id');
    }
    if (!token) {
      throw new ConfigurationError(`there is no token for ${named.id} to hold`);
    }
    if (this.carriesCategories) {
      throw new ConfigurationError(CATEGORIES_BESIDE_TOKEN);
    }
    const changed = this.userIdValue !== named.id;
    this.user = named;
    this.userIdValue = named.id;
    this.token = token;
    this.renewsGuest = options.renewsGuest === true;
    this.forgetToken();
    // The same reasoning as the constructor's, and it has to be here as well because this
    // is the shape a page is written in: the token arrives after the client was built, so
    // there was nothing to suppress an ambient secret at construction. Without this a
    // page-shaped client turns into a backend in any process that happens to hold the
    // secret — which is most of them, and every test — and `serverSide` says so, so the
    // one operation that must not be reachable from a page is attempted from one.
    if (!this.declaredSecret) {
      this.apiSecret = '';
    }
    this.userChanged(changed);
  }

  /**
   * Forgets the user `setUser` named and the token held for them, which is what signing out
   * is. Requests that need a user are refused until `setUser` names another.
   */
  clearUser(): void {
    const changed = Boolean(this.userIdValue || this.token);
    this.user = undefined;
    this.userIdValue = '';
    this.token = undefined;
    this.renewsGuest = false;
    this.forgetToken();
    this.userChanged(changed);
  }

  /**
   * @internal Calls `listener` after each `setUser` and `clearUser`, here or through a client,
   * until the returned function is called. How a `StreamAgents` hears of a user changed on its
   * backend rather than through it.
   */
  onUserChange(listener: () => void): () => void {
    this.userListeners.add(listener);
    return () => {
      this.userListeners.delete(listener);
    };
  }

  private userChanged(changed: boolean): void {
    if (changed) {
      const previous = this.lifetime;
      this.lifetime = new AbortController();
      previous.abort(
        new ConfigurationError(
          'the user changed during this operation or has signed out',
        ),
      );
    }
    for (const listener of [...this.userListeners]) {
      listener();
    }
  }

  /**
   * Drops the token a token function last answered, so the next request asks it again.
   *
   * `refused` is the token the router turned down, where the caller knows it. Only that one is
   * forgotten: when a newer token is already held or being fetched, because another request
   * that was refused got there first, it is kept, and the retry goes with it. Otherwise a burst
   * of requests refused together would each throw away the token the one before had fetched,
   * and a refusal arriving late would throw away a good one.
   *
   * Answers whether a request sent again would carry a different token, which is what a
   * retry after a 401 is for. It would not when the token was handed in as a string, which
   * is the only one there is, nor when requests carry no user token at all: a router
   * reached by customer id is never shown it, and a backend holding the secret mints its
   * own. The client calls this when the router answers 401, and retries once if it says so.
   *
   * `sentFor` is the id of the user the refused request was sent for, read before its token
   * was. A request is written for whoever sent it, so once another user is set, or none, its
   * 401 is final and nothing is dropped: sent again, it would go out as somebody else. The
   * same user set again with a new token is still them.
   *
   * @internal
   */
  expireToken(refused?: string, sentFor?: string): boolean {
    if (typeof this.token !== 'function' || !this.presentsUserToken) {
      return false;
    }
    if (sentFor !== undefined && sentFor !== this.userIdValue) {
      return false;
    }
    const newer =
      refused !== undefined &&
      (this.fetched !== undefined
        ? this.fetched !== refused
        : this.fetching !== undefined);
    if (!newer) {
      this.forgetToken();
    }
    return true;
  }

  private get carriesCategories(): boolean {
    return this.team !== undefined || this.usageCategories.length > 0;
  }

  /**
   * A token for one end user's device to hold, naming their team and usage categories.
   *
   * The claims are fixed when it is signed, so a device holding it cannot move its own work
   * to another team or category: a team has no members list anywhere, the token is the
   * membership. Server side only, because it is signed with the secret.
   */
  async createUserToken(
    userId: string,
    options: UserTokenOptions = {},
  ): Promise<string> {
    if (!this.apiSecret) {
      throw new ConfigurationError(
        "a user token is signed with the app's secret, which only a backend holds",
      );
    }
    if (!userId) {
      throw new ConfigurationError("a user token needs the user's id");
    }
    const validity = options.validitySeconds ?? TOKEN_VALIDITY_SECONDS;
    if (!(validity > 0) || !Number.isFinite(validity)) {
      throw new ConfigurationError(
        'a user token has to be valid for some seconds, and not for ever',
      );
    }
    const team = options.team || undefined;
    const categories = checkedCategories(team, options.usageCategories ?? []);
    return signToken(
      {
        kind: 'authenticated',
        user_id: userId,
        ...categoryClaims(team, categories),
      },
      this.apiSecret,
      validity,
    );
  }

  /**
   * The claims of a token this app signed, such as a guest's from `guestUser` or one from
   * `createUserToken`, or undefined when it is not one: signed with another secret, expired,
   * or not a token at all. Server side only, because it is checked with the secret.
   *
   * What a backend reads before it acts on a token a page sent it, such as claiming the guest
   * it names for the account that just signed in: a guest id on its own is no proof.
   */
  async verifyUserToken(token: string): Promise<VerifiedToken | undefined> {
    if (!this.apiSecret) {
      throw new ConfigurationError(
        "a user token is checked with the app's secret, which only a backend holds",
      );
    }
    return verifyToken(token, this.apiSecret);
  }

  /** Whether requests and sockets carry the end user's token, rather than none or a minted one. */
  private get presentsUserToken(): boolean {
    return !this.byCustomer && (this.authenticate || !this.apiSecret);
  }

  /**
   * This backend's own credential, speaking for one of its end users.
   *
   * Unlike `userId` it never mints a token for that user, so the request is still the
   * server's: what it writes is answered by the model rather than handed back to a dispatch
   * worker, and no daily limit is counted. The user goes in the `user_id` claim of the token
   * this backend signs.
   *
   * @deprecated Name the user on the call instead, with its optional `userId`, such as
   * `api.connections.create("linear", { userId })`. A dispatch worker's `answer`
   * already speaks for whoever wrote the message.
   */
  actingFor(userId: string): Backend {
    return speakingFor(this, userId);
  }

  /**
   * Refuses a request there is no way to authenticate.
   *
   * Checked here rather than in the constructor because the requested shape supplies the
   * credential afterwards: `new StreamAgents({ url, apiKey })` is a client waiting for a
   * `setUser`, and throwing on that line would make the shape impossible to write.
   */
  private assertCredentialed(): void {
    if (!this.apiKey && !this.customerId) {
      throw new ConfigurationError(
        `who is calling is not set; pass customerId or ${CUSTOMER_ENV} for a router that ` +
          `trusts one, or apiKey with either apiSecret or token`,
      );
    }
    if (!this.byCustomer && !this.apiSecret && !this.token) {
      // A page has no environment, and a secret there is a secret published (see apiSecret).
      throw new ConfigurationError(
        hasEnvironment()
          ? `${API_SECRET_ENV} is not set: pass apiSecret or set the ${API_SECRET_ENV} environment ` +
              'variable, or pass a token minted with apiKey, or call setUser'
          : 'there is no token for apiKey: call setUser, or pass a token minted with apiKey',
      );
    }
  }

  /**
   * Whether this backend speaks for a process the customer runs rather than for a device.
   *
   * Only a server-side caller reaches the operations the spec does not mark client
   * accessible, which is everything about how an agent is configured. It is worth asking
   * before a call rather than reading a 403 afterwards.
   */
  get serverSide(): boolean {
    // A router reached by customer id is never shown the secret, so there it is what the
    // requests say that counts: a page names its user and is that user.
    return this.byCustomer ? !this.isPage : Boolean(this.apiSecret);
  }

  /**
   * Whether this is a page reaching a router by customer id: `setUser` named its user and
   * handed over their token. Such a router takes a caller that says nothing for the app's
   * backend, which reaches every user's sessions, so a page is
   * read as the end user it is. The token itself is for Stream's clients; this router is not
   * shown it.
   */
  private get isPage(): boolean {
    return this.byCustomer && Boolean(this.token);
  }

  /**
   * Whether this holds the app's key and nothing to prove who is calling yet, which is how a
   * guest is asked for before there is one: the key alone, with no token. Also
   * while acting for a guest from a store, whose renewal the refresh secret proves.
   */
  get anonymous(): boolean {
    return (
      Boolean(this.apiKey) &&
      !this.byCustomer &&
      !this.apiSecret &&
      (!this.token || this.renewsGuest)
    );
  }

  /**
   * What every request to the router carries.
   *
   * A token minted here is kept until a minute before it expires and then minted again, so a
   * client left idle longer than a token lasts does not wake up holding an expired one. A token function's answer is kept instead, and
   * asked for again after a 401 (see `userToken`). `anonymously` sends the key alone, for a
   * guest asked for by nobody yet.
   *
   * @internal
   */
  async headers(anonymously = false): Promise<Record<string, string>> {
    return { ...clientHeaders(), ...(await this.credentials(anonymously)) };
  }

  /** Who is calling, as `headers` sends it. */
  private async credentials(
    anonymously: boolean,
  ): Promise<Record<string, string>> {
    if (anonymously) {
      return {};
    }
    this.assertCredentialed();
    return { Authorization: `Bearer ${await this.requestToken()}` };
  }

  /**
   * The kind a token this backend signs has: a server naming the user it acts for, the user a
   * backend was built for, or the app itself. The router hands an end user's message to the
   * app's dispatch worker and answers a server's with the model.
   */
  private get userKind(): 'server' | 'authenticated' {
    return !this.actingForValue && this.userId ? 'authenticated' : 'server';
  }

  /**
   * The JWT carried in Authorization: Bearer <jwt> (HTTP) and Sec-WebSocket-Protocol:
   * stream-agents.v1, stream-auth.<jwt> (WS).
   */
  private async requestToken(): Promise<string> {
    if (this.byCustomer) {
      const userId = this.actingForValue || this.userId;
      const kind = this.userKind;
      return unsignedToken({
        kind,
        app_id: this.appId,
        ...(this.organizationId
          ? { organization_id: this.organizationId }
          : {}),
        ...(userId ? { user_id: userId } : {}),
        ...this.categoryClaims(),
      });
    }
    if (this.token) {
      return this.userToken();
    }
    if (this.apiSecret) {
      const userId = this.actingForValue || this.userId;
      return this.mint({
        kind: this.userKind,
        ...(userId ? { user_id: userId } : {}),
        ...this.categoryClaims(),
      });
    }
    throw new ConfigurationError('there is no token to authenticate with');
  }

  /**
   * Where requests and sockets go: the region a 403 `wrong_region` sent this app to, or `url`.
   *
   * @internal
   */
  get routerUrl(): string {
    return (
      (this.url === DEFAULT_URL && keptRegions.get(this.apiKey)) || this.url
    );
  }

  /**
   * Sends every later request and socket of this app to `region`.
   *
   * @internal
   */
  keepRegion(region: string): void {
    keptRegions.set(this.apiKey, region);
  }

  /**
   * The WebSocket URL for a path on the router, including `?api_key=` when authenticated.
   */
  async socketURL(
    path: string,
    query: Record<string, string> = {},
  ): Promise<string> {
    this.assertCredentialed();
    const url = new URL(this.routerUrl.replace(/^http/, 'ws') + path);
    for (const [name, value] of Object.entries(query)) {
      url.searchParams.set(name, value);
    }
    if (!this.byCustomer && this.apiKey) {
      url.searchParams.set(API_KEY_PARAM, this.apiKey);
    }
    return url.toString();
  }

  /**
   * The WebSocket subprotocols carrying the router protocol and caller JWT:
   * `["stream-agents.v1", "stream-auth.<jwt>"]`.
   *
   * @internal
   */
  async socketProtocols(): Promise<string[]> {
    this.assertCredentialed();
    return [
      WS_PROTOCOL,
      `${WS_AUTH_PROTOCOL_PREFIX}${await this.requestToken()}`,
    ];
  }

  /**
   * Optional HTTP headers sent on Node WebSocket upgrades (such as proxy mode's
   * Authorization header). Browsers rely on `socketProtocols()` instead.
   *
   * @internal
   */
  async socketHeaders(): Promise<Record<string, string> | undefined> {
    if (!this.socketCarriesHeaders) {
      return undefined;
    }
    this.assertCredentialed();
    return {
      Authorization: `Bearer ${await this.requestToken()}`,
    };
  }

  /** Whether sockets carry the credential as headers in addition to subprotocols. */
  private get socketCarriesHeaders(): boolean {
    return !this.byCustomer && Boolean(this.apiSecret);
  }

  /**
   * What this backend shows when it is logged or serialised: where it goes and who it is acting
   * for, never the secret, a token handed in or one minted from the secret. Those are held in
   * fields TypeScript calls private, which `JSON.stringify` and Node's `console.log` print all the
   * same, and a logged client is the commonest way a credential ends up in a log. A browser's
   * devtools show fields whatever this says, but a page holds no secret.
   */
  toJSON(): Record<string, unknown> {
    return {
      url: this.url,
      ...(this.customerId ? { customerId: this.customerId } : {}),
      ...(this.apiKey ? { apiKey: this.apiKey } : {}),
      authenticate: this.authenticate,
      serverSide: this.serverSide,
      ...(this.userId ? { userId: this.userId } : {}),
      ...(this.actsFor ? { actsFor: this.actsFor } : {}),
      ...(this.team ? { team: this.team } : {}),
      ...(this.usageCategories.length > 0
        ? { usageCategories: [...this.usageCategories] }
        : {}),
      ...(this.apiSecret ? { apiSecret: REDACTED } : {}),
      ...(this.token ? { token: REDACTED } : {}),
    };
  }

  /** What Node's `console.log` and `util.inspect` show: the same as `toJSON`. */
  [Symbol.for('nodejs.util.inspect.custom')](): Record<string, unknown> {
    return this.toJSON();
  }

  /**
   * Opens a socket with the runtime's WebSocket, or the one that was passed in. Only Node's own
   * WebSocket is sent `headers`; every other one carries the credential in `protocols` alone.
   *
   * @internal
   */
  openSocket(
    url: string,
    headers?: Record<string, string>,
    protocols?: string[],
  ): WebSocketLike {
    if (!this.webSocketImpl) {
      throw new ConfigurationError(
        'there is no WebSocket here; pass one as the webSocket option or run on Node 22 or newer',
      );
    }
    const isGlobal = this.webSocketImpl === globalWebSocket();
    if (isGlobal && runsOnNode()) {
      return new (this.webSocketImpl as unknown as NodeWebSocketConstructor)(
        url,
        {
          headers: { ...clientHeaders(), ...headers },
          ...(protocols ? { protocols } : {}),
        },
      );
    }
    if (isGlobal) {
      const named = new URL(url);
      named.searchParams.set('X-Stream-Client', clientName());
      return protocols
        ? new (this.webSocketImpl as WebSocketConstructor)(
            named.toString(),
            protocols,
          )
        : new (this.webSocketImpl as WebSocketConstructor)(named.toString());
    }
    return protocols
      ? new (this.webSocketImpl as WebSocketConstructor)(url, protocols)
      : new (this.webSocketImpl as WebSocketConstructor)(url);
  }

  /**
   * What a request carries in its query rather than its headers: `?api_key=` when authenticated.
   *
   * @internal
   */
  query(): Record<string, string> {
    if (!this.byCustomer && this.apiKey) {
      return { [API_KEY_PARAM]: this.apiKey };
    }
    return {};
  }

  /** Sends one request. Exposed so the client and the sockets share one fetch. *
   * @internal
   */
  request(url: string, init: RequestInit): Promise<Response> {
    return this.fetchImpl(url, init);
  }

  /**
   * What Stream's own chat and video clients need to connect, or undefined.
   *
   * Undefined without a Stream key: a customer id is this router's own way of trusting a
   * caller and means nothing to Stream, so one reached that way needs `apiKey` and `setUser`
   * as well before chat or video can connect. A server-side backend gets a token minted for the user it is acting for rather than its
   * own server token, because a chat client connects as somebody.
   */
  async streamCredentials(
    refresh = false,
  ): Promise<StreamCredentials | undefined> {
    if (!this.apiKey) {
      return undefined;
    }
    const user =
      this.user ?? (this.userIdValue ? { id: this.userIdValue } : undefined);
    if (!user) {
      return undefined;
    }
    if (this.token) {
      // Stream's clients ask again only when the token they hold has expired, so the one
      // kept here is no answer to them: `refresh` asks the token function for a new one. A
      // fetch already under way is that new one, so it is waited for rather than started over.
      if (refresh && !this.fetching) {
        this.forgetToken();
      }
      return { apiKey: this.apiKey, user, token: await this.userToken() };
    }
    if (!this.apiSecret) {
      return undefined;
    }
    return {
      apiKey: this.apiKey,
      user,
      token: await signToken(
        { user_id: user.id, ...this.categoryClaims() },
        this.apiSecret,
      ),
    };
  }

  /**
   * A token signed with this backend's secret, the same one for the same claims until it is
   * within a minute of expiring.
   */
  private mint(claims: Record<string, unknown>): Promise<string> {
    const key = JSON.stringify(claims);
    const now = Date.now();
    const held = this.minted.get(key);
    if (held && held.expiresAt - now > EXPIRY_MARGIN_MS) {
      return held.token;
    }
    const token = signToken(claims, this.apiSecret);
    // Bounded, though in practice it holds one or two: the claims are the server's own and the
    // user this backend was built for.
    if (this.minted.size >= MINTED_LIMIT) {
      this.minted.clear();
    }
    this.minted.set(key, {
      token,
      expiresAt: now + TOKEN_VALIDITY_SECONDS * 1000,
    });
    token.catch(() => {
      if (this.minted.get(key)?.token === token) {
        this.minted.delete(key);
      }
    });
    return token;
  }

  /**
   * The end user's token: the one handed in, or what the token function answered.
   *
   * A function is asked once and its answer kept, until the router refuses it (the client
   * calls `expireToken` on a 401), it is within a minute of the expiry it carries, or
   * `setUser` or `clearUser` changes whose it is. Requests that need one while it is being
   * fetched wait for the same fetch rather than starting their own.
   */
  private async userToken(): Promise<string> {
    const source = this.token;
    if (typeof source === 'string') {
      return source;
    }
    if (!source) {
      throw new ConfigurationError('there is no token to authenticate with');
    }
    if (this.fetched !== undefined && !expiresSoon(this.fetched)) {
      return this.fetched;
    }
    if (!this.fetching) {
      const fetching = (async () => source())();
      this.fetching = fetching;
      // Kept only if nothing replaced the user or expired the token while it was fetched:
      // otherwise it is somebody else's, or the one that was just refused.
      fetching.then(
        (token) => {
          if (this.fetching === fetching) {
            this.fetched = token;
            this.fetching = undefined;
          }
        },
        () => {
          if (this.fetching === fetching) {
            this.fetching = undefined;
          }
        },
      );
    }
    return this.fetching;
  }

  private categoryClaims(): Record<string, unknown> {
    return categoryClaims(this.team, this.usageCategories);
  }

  private forgetToken(): void {
    this.fetched = undefined;
    this.fetching = undefined;
  }
}

const CATEGORIES_BESIDE_TOKEN =
  'a token handed in carries the team and usage categories it was signed with; ' +
  'mint it with createUserToken(userId, { team, usageCategories })';

const TOKEN_BESIDE_ACTING_FOR =
  'a token handed in is sent as it is, so it cannot act for another user; ' +
  'mint the token for that user with createUserToken, or hold the secret and leave the token off';

/**
 * A copy of `backend` that sends `userId` beside its own credential, for the calls that take
 * the user as a parameter: what `actingFor` does. A function of its own rather than a method
 * so that it stays out of `Backend`'s published type: the package exports no path to this
 * module, and the private fields are reached by name for the same reason.
 */
export function speakingFor(backend: Backend, userId: string): Backend {
  if (userId && backend['token'] && !backend['byCustomer']) {
    throw new ConfigurationError(TOKEN_BESIDE_ACTING_FOR);
  }
  const acting = Object.assign(
    Object.create(Backend.prototype) as Backend,
    backend,
  );
  acting['userIdValue'] = '';
  acting['user'] = undefined;
  // Nobody following the original is told of this one, which names no user of its own.
  acting['userListeners'] = new Set();
  acting['lifetime'] = new AbortController();
  // A cache of its own: a fetch the original started settles into the original's fields,
  // so a copied one would be held here forever.
  acting['fetched'] = undefined;
  acting['fetching'] = undefined;
  acting['actingForValue'] = userId;
  return acting;
}
