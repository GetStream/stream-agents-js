import type { Backend } from '../backend/backend.js';
import { DEFAULT_URL } from '../backend/options.js';
import { regionNamedBy } from '../backend/region.js';
import {
  ConfigurationError,
  errorOf,
  retryAfterMs,
  RouterError,
} from '../errors/index.js';
import { ANONYMOUS_GUEST_REFUSED } from '../resources/guests/guests.js';
import { ON_ARRIVAL, ON_RETRY } from '../internal/request-hooks.js';
import {
  throwIfAborted,
  anySignal,
  pause,
  whileActive,
} from '../internal/abort.js';
import type { Method } from './client.js';

/**
 * The failure codes of a connection that never opened, as Node names them: nothing was sent.
 * A browser names none, so one there counts as never sent only when it said it was offline as
 * the request started.
 */
const NEVER_CONNECTED: ReadonlySet<string> = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  // A certificate that did not verify: the handshake ended before anything was sent over it.
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'CERT_REVOKED',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
]);

/** The prefixes of Node's codes for a TLS handshake that failed, before any request went over it. */
const HANDSHAKE_FAILED = ['ERR_SSL_', 'ERR_TLS_'];

/** Whether a response is the router's 403 `wrong_region`, read from a copy so the body stays. */
export async function wrongRegion(
  response: Response,
  operation: string,
): Promise<boolean> {
  return (
    response.status === 403 &&
    (await errorOf(response.clone(), operation)).code === 'wrong_region'
  );
}

/** Whether a failed fetch never opened its connection, so the router cannot have seen it. */
export function neverConnected(cause: unknown): boolean {
  for (
    let at: unknown = cause;
    at instanceof Object;
    at = (at as { cause?: unknown }).cause
  ) {
    const code = (at as { code?: unknown }).code;
    if (
      typeof code === 'string' &&
      (NEVER_CONNECTED.has(code) ||
        HANDSHAKE_FAILED.some((prefix) => code.startsWith(prefix)))
    ) {
      return true;
    }
    if (at === (at as { cause?: unknown }).cause) {
      break;
    }
  }
  return false;
}

/** The answers that say the router could not take the request just now, rather than that it was wrong. */
export const TRANSIENT = new Set([429, 502, 503, 504]);

/** The first wait before a retry; each one after doubles it, up to `MAX_BACKOFF_MS`. */
const BASE_BACKOFF_MS = 250;

const MAX_BACKOFF_MS = 4_000;

/** The longest `Retry-After` waited out; a router asking for longer is reported instead. */
export const MAX_RETRY_AFTER_MS = 30_000;

/**
 * How long to wait before retry `retries` (from 0): doubling, with half of it random so a
 * burst of clients refused together does not come back together.
 */
export function backoff(retries: number): number {
  const ceiling = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** retries);
  return ceiling / 2 + Math.random() * (ceiling / 2);
}

/** Puts the path parameters into the template, so `{id}` is never sent literally. */
export function fill(
  template: string,
  path: Record<string, string | number> | undefined,
): string {
  return template.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = path?.[name];
    if (value === undefined) {
      // Nothing was sent: this is a mistake in the call, which no retry would fix.
      throw new ConfigurationError(`${template} needs a ${name}`);
    }
    const segment = String(value);
    // Encoding leaves these alone, and the URL would then lose or climb a segment: a tool named
    // ".." taken off a session would delete the session itself.
    if (segment === '' || segment === '.' || segment === '..') {
      throw new ConfigurationError(
        `${template} cannot take ${JSON.stringify(segment)} as its ${name}`,
      );
    }
    return encodeURIComponent(segment);
  });
}

/**
 * @internal Sends one call to the router as `backend`, the way every `StreamAgents` request goes:
 * retried while it is safe to send twice, sent once to the region a refusal names, sent again
 * once with a fresh token after a 401, and read as JSON, text or an event stream.
 */
export async function sendRequest<T>(
  backend: Backend,
  method: Method,
  template: string,
  options: unknown,
  owner: AbortSignal,
): Promise<T> {
  const caller = (options as { signal?: AbortSignal } | undefined)?.signal;
  return whileActive(
    owner,
    (signal) => send<T>(backend, method, template, options, signal),
    caller,
  );
}

async function send<T>(
  backend: Backend,
  method: Method,
  template: string,
  options: unknown,
  signal: AbortSignal,
): Promise<T> {
  const {
    path,
    query,
    body,
    signal: caller,
    headers,
    idempotent,
    [ON_RETRY]: resending,
    [ON_ARRIVAL]: arrived,
  } = (options ?? {}) as {
    path?: Record<string, string | number>;
    query?: Record<string, unknown>;
    body?: unknown;
    signal?: AbortSignal;
    headers?: Record<string, string>;
    idempotent?: boolean;
    [ON_RETRY]?: () => void;
    [ON_ARRIVAL]?: () => void;
  };

  const operation = `${method.toUpperCase()} ${template}`;
  const anonymously =
    operation === 'POST /v1/agents/guests' && backend.anonymous;
  const retryable =
    idempotent ?? (method === 'get' || method === 'put' || method === 'delete');
  const url = new URL(backend.routerUrl + fill(template, path));
  for (const [name, value] of Object.entries({
    ...backend.query(),
    ...query,
  })) {
    if (value === undefined || value === null) {
      continue;
    }
    for (const one of Array.isArray(value) ? value : [value]) {
      url.searchParams.append(name, String(one));
    }
  }

  const sentFor = backend.userId;
  let sent: string | undefined;
  const attempt = async (): Promise<Response> => {
    throwIfAborted(signal);
    const credentials = await backend.headers(anonymously);
    throwIfAborted(signal);
    sent = credentials['Authorization']?.replace(/^Bearer /, '');
    const request: RequestInit = {
      method: method.toUpperCase(),
      headers: { ...credentials, ...headers },
    };
    if (body !== undefined) {
      request.headers = {
        ...request.headers,
        'Content-Type': 'application/json',
      };
      request.body = JSON.stringify(body);
    }
    // Timed only until the answer begins: the timer is cleared once fetch resolves, so the
    // body that follows, an event stream above all, is read for as long as it takes.
    const { timeoutMs } = backend;
    const late = timeoutMs > 0 ? new AbortController() : undefined;
    const timer = late ? setTimeout(() => late.abort(), timeoutMs) : undefined;
    request.signal = late ? anySignal([signal, late.signal]) : signal;
    // Read before the request goes: a network that drops while it is on its way may have
    // carried it, and saying offline by the time it fails proves nothing.
    const offline =
      (globalThis as { navigator?: { onLine?: boolean } }).navigator?.onLine ===
      false;
    try {
      throwIfAborted(signal);
      const response = await backend.request(url.toString(), request);
      // A refusal is the router not acting on it, whatever it was refused for.
      if (response.status < 400 || response.status >= 500) {
        arrived?.();
      }
      return response;
    } catch (cause) {
      if (!offline && !neverConnected(cause)) {
        arrived?.();
      }
      // The caller's own abort is theirs to see as it is: reported as a router that could
      // not be reached, a caller retrying those would send again what it just cancelled.
      if (signal?.aborted) {
        throw signal.reason ?? cause;
      }
      // A request that never arrived is reported as such rather than as a status, because
      // a caller retrying on a network failure and one retrying on a 500 are different. One
      // the router did not start answering in time is the same: it may never have arrived.
      const why = late?.signal.aborted
        ? `the router did not start answering within ${timeoutMs} ms`
        : `could not reach the router: ${String(cause)}`;
      throw new RouterError(0, operation, why, {
        cause,
        idempotent: retryable,
      });
    } finally {
      clearTimeout(timer);
    }
  };

  let retries = 0;
  let refreshed = false;
  let movedTo: string | undefined;
  while (true) {
    let response: Response;
    try {
      response = await attempt();
    } catch (cause) {
      if (
        !(cause instanceof RouterError) ||
        !retryable ||
        retries >= backend.maxRetries
      ) {
        throw cause;
      }
      await pause(backoff(retries), signal);
      retries += 1;
      resending?.();
      continue;
    }

    // An app kept in one geography whose request came in through another is refused before the
    // router does anything, naming the app's region: the request is sent there once, and the
    // region kept for every later request and socket once it takes one. Only from the nearest
    // region, and only to a region's URL, since the request carries the app's token.
    const refused = await wrongRegion(response, operation);
    throwIfAborted(signal);
    if (movedTo !== undefined) {
      if (!refused) {
        backend.keepRegion(movedTo);
      }
    } else if (
      refused &&
      backend.url === DEFAULT_URL &&
      url.origin === DEFAULT_URL
    ) {
      movedTo = regionNamedBy(response);
      if (movedTo !== undefined) {
        url.host = new URL(movedTo).host;
        await response.body?.cancel();
        continue;
      }
    }

    // A 401 is the token having expired more often than anything else, so a token function
    // is asked for a fresh one and the request sent once more. Once: a second refusal is the
    // token being wrong rather than old, and asking again would only ask the app's backend
    // the same question in a loop.
    if (
      response.status === 401 &&
      !refreshed &&
      !anonymously &&
      backend.expireToken(sent, sentFor)
    ) {
      refreshed = true;
      await response.body?.cancel();
      continue;
    }

    // A router that is busy or being replaced says so with these, and answers the same
    // request a moment later. Only one that is safe to send twice is, and only a few times:
    // past that the failure is the caller's to see rather than this client's to hide.
    if (
      retryable &&
      TRANSIENT.has(response.status) &&
      retries < backend.maxRetries
    ) {
      const after = retryAfterMs(response);
      if (after === undefined || after <= MAX_RETRY_AFTER_MS) {
        await response.body?.cancel();
        await pause(after ?? backoff(retries), signal);
        retries += 1;
        resending?.();
        continue;
      }
    }

    if (anonymously && response.status === 401) {
      throw new ConfigurationError(ANONYMOUS_GUEST_REFUSED);
    }
    if (!response.ok) {
      throw await errorOf(response, operation, 'the router', retryable);
    }
    const mediaType = response.headers
      .get('Content-Type')
      ?.split(';')[0]
      ?.trim()
      .toLowerCase();
    if (
      response.status === 204 ||
      (response.headers.get('Content-Length') === '0' &&
        mediaType !== 'text/plain' &&
        mediaType !== 'text/event-stream')
    ) {
      return undefined as T;
    }
    if (mediaType === 'text/event-stream') {
      if (!response.body) {
        throw new RouterError(
          response.status,
          operation,
          'the router returned no event stream',
        );
      }
      // The request scope ends at headers for a stream. Keep cancellation attached
      // to the body until it closes, including when the consumer cancels its reader.
      return (
        caller
          ? response.body.pipeThrough(new TransformStream(), { signal: caller })
          : response.body
      ) as T;
    }
    let content: string;
    try {
      content = await response.text();
    } catch (cause) {
      if (signal?.aborted) {
        throw signal.reason ?? cause;
      }
      if (retryable && retries < backend.maxRetries) {
        await pause(backoff(retries), signal);
        retries += 1;
        resending?.();
        continue;
      }
      throw new RouterError(
        0,
        operation,
        "the connection ended before the router's response was read",
        {
          cause,
          idempotent: retryable,
          requestId: response.headers.get('X-Request-Id') || undefined,
        },
      );
    }
    if (mediaType === 'text/plain') {
      return content as T;
    }
    try {
      return JSON.parse(content) as T;
    } catch (cause) {
      throw new RouterError(
        response.status,
        operation,
        'the router returned invalid JSON',
        {
          cause,
          requestId: response.headers.get('X-Request-Id') || undefined,
        },
      );
    }
  }
}
