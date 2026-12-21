/** Stream's hosted router in the nearest healthy region, which is where a client goes when nothing says otherwise. */
export const DEFAULT_URL = 'https://accelerate.gcp.stream-io-api.com';

/** The environment the same variables are read from as in the Go and Python clients. */
export const URL_ENV = 'STREAM_ACCELERATION_URL';

/** Holds this SDK to the hosted router in one region, such as us-east4. */
export const REGION_ENV = 'STREAM_ACCELERATION_REGION';

/** Local noauth app identifier. */
export const APP_ENV = 'STREAM_ACCELERATION_APP_ID';

/** Local noauth organization identifier. */
export const ORGANIZATION_ENV = 'STREAM_ACCELERATION_ORGANIZATION_ID';

/** Alias for APP_ENV kept for local development scripts. */
export const CUSTOMER_ENV = 'STREAM_ACCELERATION_CUSTOMER_ID';

export const API_KEY_ENV = 'STREAM_API_KEY';

export const API_SECRET_ENV = 'STREAM_API_SECRET';

export const AUTHENTICATE_ENV = 'STREAM_ACCELERATION_AUTHENTICATE';

/** Query parameter carrying the public API key id on HTTP and WebSockets. */
export const API_KEY_PARAM = 'api_key';

/** WebSocket subprotocol negotiated with the router. */
export const WS_PROTOCOL = 'stream-agents.v1';

/** WebSocket subprotocol prefix carrying the JWT. */
export const WS_AUTH_PROTOCOL_PREFIX = 'stream-auth.';

/** A token the SDK was handed, or a function that fetches a fresh one. */
export type TokenSource = string | (() => string | Promise<string>);

/**
 * Somebody a client is acting for, as Stream knows them.
 *
 * Only the id is needed here, because it is the token that says who they are and the app's
 * own backend that minted it. The name and the rest are carried so chat and video have
 * something to show without a second lookup.
 */
export interface StreamUser {
  id: string;
  name?: string;
  image?: string;
  [custom: string]: unknown;
}

/** What Stream's own chat and video clients connect with. */
export interface StreamCredentials {
  apiKey: string;
  user: StreamUser;
  token: string;
}

/** The subset of the WebSocket constructor this SDK uses. */
export type WebSocketLike = Pick<
  WebSocket,
  'send' | 'close' | 'addEventListener' | 'removeEventListener' | 'readyState'
> & { binaryType: string };

/**
 * A WebSocket class, as a page passes one: called with the URL and optional subprotocols, so
 * the browser's own `WebSocket` is one.
 */
export type WebSocketConstructor = new (
  url: string,
  protocols?: string | string[],
) => WebSocketLike;

/**
 * Node's own WebSocket, which also takes headers beside the subprotocols as its second argument.
 */
export type NodeWebSocketConstructor = new (
  url: string,
  init: { headers: Record<string, string>; protocols?: string[] },
) => WebSocketLike;

export interface BackendOptions {
  /**
   * The router's base URL. Falls back to `region`, then `STREAM_ACCELERATION_URL`, then
   * `STREAM_ACCELERATION_REGION`, then Stream's hosted router, so only a self-hosted or
   * local router needs it.
   */
  url?: string;
  /**
   * Holds this SDK to the hosted router in one region, such as `us-east4`. It cannot be
   * passed together with `url`.
   */
  region?: string;
  /**
   * App identifier placed in unsigned noauth JWTs for a local router (`ROUTER_AUTH_MODE=noauth`).
   * Falls back to `customerId`, `STREAM_ACCELERATION_APP_ID`, then `STREAM_ACCELERATION_CUSTOMER_ID`.
   */
  appId?: string;
  /**
   * Organization identifier placed in unsigned noauth JWTs. Falls back to
   * `STREAM_ACCELERATION_ORGANIZATION_ID`.
   */
  organizationId?: string;
  /**
   * Alias for `appId` in noauth mode. Falls back to `STREAM_ACCELERATION_CUSTOMER_ID`.
   */
  customerId?: string;
  /**
   * The public half of a Stream credential. Falls back to `STREAM_API_KEY`.
   *
   * Beside `customerId` it is Stream's alone: the router is still reached by customer id,
   * and the key is what chat and video connect with once `setUser` names somebody.
   */
  apiKey?: string;
  /**
   * The secret belonging to that key, which mints a server-side token.
   *
   * Server side only. A secret in a browser is a secret published, and every caller
   * holding one can rewrite every agent in the app, so `token` is what a browser passes.
   * Falls back to `STREAM_API_SECRET`.
   */
  apiSecret?: string;
  /**
   * A token an app's own backend minted for this end user to hold.
   *
   * This is the browser's credential. What it names is what the router lets the caller
   * reach: the conversations that user owns, and nothing an agent is configured with.
   */
  token?: TokenSource;
  /**
   * The end user this SDK is acting for.
   *
   * With `apiSecret` it is sent as a header, which is how a backend says which of its
   * users it is acting for; the sessions it opens then belong to that user, so the user's
   * own device can reach them afterwards. With `token` it is already in the token and
   * this is ignored. With `customerId` it is sent as `user_id` in the query, which a router
   * with nothing in front of it reads the same way: the app's backend acting for that user.
   * A page names its user with `setUser` instead, and is then that user.
   */
  userId?: string;
  /**
   * Whether the router is reached with the app's key and a signed token, as the hosted
   * router and a self-hosted one in `api_key` mode are, rather than by customer id.
   *
   * Off, a router reached by customer id is told the app in an unsigned token. On, every
   * request carries `?api_key=` and a token signed with the secret, or the user's own token.
   *
   * On for the hosted router, which is always behind the proxy. Anywhere else it is opt-in
   * rather than inferred from holding a credential, because a Stream key and secret are in
   * the environment for plenty of reasons that have nothing to do with this router.
   * Falls back to `STREAM_ACCELERATION_AUTHENTICATE`.
   */
  authenticate?: boolean;
  /**
   * The customer's team the work is counted under, such as `finance`: its spend and its spend
   * limits. 1 to 59 characters of A-Z, a-z, 0-9, _ . and -.
   *
   * Signed into every token minted here. A token handed in carries whatever it was signed with, so
   * neither this nor `usageCategories` can be passed beside one: mint it with
   * `createUserToken` instead.
   */
  team?: string;
  /**
   * The customer's own groupings the work is counted against, such as `project:onboarding`:
   * at most 10 together with the team, each 1 to 64 characters of A-Z, a-z, 0-9, _ . : and -,
   * and none starting `team:`. Kept sorted, each once. Carried the way `team` is.
   */
  usageCategories?: readonly string[];
  /**
   * How many times a request that is safe to send twice is sent again after the router could
   * not be reached or answered 429, 502, 503 or 504, waiting longer before each. Defaults to 2;
   * 0 reports the first failure.
   */
  maxRetries?: number;
  /**
   * How long a request waits for the router to start answering, in milliseconds, before it is
   * given up as one that never arrived: a connection that went quiet without closing, as one
   * does across a network change, would otherwise leave the call pending for good. Once the
   * answer has begun it is not timed, so an event stream or a long download runs on. Defaults to
   * 60 seconds; 0 waits as long as it takes.
   */
  timeoutMs?: number;
  /** Used for every request. Defaults to the global fetch. */
  fetch?: typeof fetch;
  /**
   * Used for every socket to the router. Defaults to the global WebSocket. It is called the way a
   * browser's is, with the URL and the subprotocols that carry the credential. The socket to
   * Stream Chat is not opened with it: that one always uses the global WebSocket.
   */
  webSocket?: WebSocketConstructor;
}

/** Whether this runs where there are environment variables to read, which a page does not. */
export function hasEnvironment(): boolean {
  return Boolean((globalThis as { process?: { env?: unknown } }).process?.env);
}

/**
 * Reads an environment variable where there is an environment to read.
 *
 * A browser has none, and reaching for `process` there would throw rather than fall back,
 * so the read goes through the global object.
 */
export function env(name: string): string | undefined {
  const values = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process?.env;
  const value = values?.[name];
  return value ? value : undefined;
}

export function globalWebSocket(): WebSocketConstructor | undefined {
  return (globalThis as { WebSocket?: WebSocketConstructor }).WebSocket;
}

/** Reads a variable written as a flag, the way the Go client reads the same one. */
export function boolean(value: string | undefined): boolean {
  return value === '1' || value?.toLowerCase() === 'true';
}
