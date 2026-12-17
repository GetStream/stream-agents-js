import { ConfigurationError } from '../errors/index.js';

/** How long a token minted here lasts. */
export const TOKEN_VALIDITY_SECONDS = 60 * 60;

/** The claims of a token `verifyUserToken` found this app signed, and still valid. */
export interface VerifiedToken {
  readonly user_id: string;
  /** When it stops working, in seconds since 1970. */
  readonly exp: number;
  readonly [claim: string]: unknown;
}

/** What a user token is minted with beside the user it names. */
export interface UserTokenOptions {
  /** The team the user's work is counted under, such as `finance`. */
  team?: string;
  /** The customer's own groupings the user's work is counted against. */
  usageCategories?: readonly string[];
  /** How long it lasts. Defaults to an hour. */
  validitySeconds?: number;
}

/** What a credential is shown as where it is held but must not be printed. */
export const REDACTED = '[redacted]';

/** How long before the expiry a token carries it is fetched again rather than sent. */
export const EXPIRY_MARGIN_MS = 60_000;

/**
 * Whether a token says it expires within the margin.
 *
 * Read rather than trusted: nothing is verified here, the point is only to not open a
 * socket with a token the router is about to refuse, since a browser cannot read the
 * status a refused socket was answered with and so cannot retry it the way a request is.
 * A token that is not a JWT, or carries no expiry, never expires as far as this is concerned.
 */
export function expiresSoon(token: string, now = Date.now()): boolean {
  const payload = token.split('.')[1];
  if (!payload) {
    return false;
  }
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(
      atob(base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=')),
    ) as {
      exp?: unknown;
    };
    return (
      typeof claims.exp === 'number' &&
      claims.exp * 1000 - now < EXPIRY_MARGIN_MS
    );
  } catch {
    return false;
  }
}

/**
 * Builds an unsigned noauth JWT with `alg` unset (`{"typ":"JWT"}`) and an empty signature.
 */
export function unsignedToken(claims: Record<string, unknown>): string {
  return `${base64url(JSON.stringify({ typ: 'JWT' }))}.${base64url(JSON.stringify(claims))}.`;
}

/**
 * Signs an HS256 JWT through Web Crypto.
 */
export async function signToken(
  claims: Record<string, unknown>,
  secret: string,
  validitySeconds = TOKEN_VALIDITY_SECONDS,
): Promise<string> {
  if (!secret) {
    throw new ConfigurationError('a token cannot be signed without a secret');
  }
  // Infinity would be written as `"exp": null`, a token that never expires.
  if (!(validitySeconds > 0) || !Number.isFinite(validitySeconds)) {
    throw new ConfigurationError(
      'a token has to be valid for some seconds, and not for ever',
    );
  }

  const issued = Math.floor(Date.now() / 1000);
  const payload = { iat: issued, exp: issued + validitySeconds, ...claims };

  const signing = `${base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${base64url(
    JSON.stringify(payload),
  )}`;

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(signing),
  );
  return `${signing}.${base64urlBytes(new Uint8Array(mac))}`;
}

/**
 * The claims of an HS256 token signed with `secret` whose `exp` has not passed, or undefined.
 * A token with no `exp` is refused: one that never expires is not one this package signs.
 */
export async function verifyToken(
  token: string,
  secret: string,
): Promise<VerifiedToken | undefined> {
  const [header, payload, mac, ...rest] = token.split('.');
  if (!header || !payload || !mac || rest.length > 0) {
    return undefined;
  }
  let claims: Record<string, unknown>;
  try {
    const algorithm = (JSON.parse(fromBase64url(header)) as { alg?: unknown })
      .alg;
    if (algorithm !== 'HS256') {
      return undefined;
    }
    const parsed: unknown = JSON.parse(fromBase64url(payload));
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return undefined;
    }
    claims = parsed as Record<string, unknown>;
  } catch {
    return undefined;
  }
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  let signature: Uint8Array<ArrayBuffer>;
  try {
    signature = Uint8Array.from(fromBase64url(mac), (char) =>
      char.charCodeAt(0),
    );
  } catch {
    return undefined;
  }
  const valid = await crypto.subtle.verify(
    'HMAC',
    key,
    signature,
    new TextEncoder().encode(`${header}.${payload}`),
  );
  const exp = claims['exp'];
  if (!valid || typeof exp !== 'number' || exp <= Date.now() / 1000) {
    return undefined;
  }
  if (typeof claims['user_id'] !== 'string' || !claims['user_id']) {
    return undefined;
  }
  return claims as unknown as VerifiedToken;
}

/** The text a base64url part holds, as `atob` gives it: one character per byte. */
function fromBase64url(part: string): string {
  const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
  return atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
}

function base64url(text: string): string {
  return base64urlBytes(new TextEncoder().encode(text));
}

function base64urlBytes(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}
