/**
 * The secrets of each credential, kept off the object itself, so printing, logging or
 * serializing one never shows them.
 */
const secrets = new WeakMap<object, Readonly<Record<string, string>>>();

/** What printing a credential shows in place of its secret. */
const HIDDEN = '[hidden]';

/** Node's hook for what `console.log` and `util.inspect` show of an object. */
const inspect = Symbol.for('nodejs.util.inspect.custom');

/**
 * A client id and secret that the router trades for a token at once and on every refresh,
 * for a connection whose auth scheme is `oauth2_client_credentials`: an app's own account at
 * the provider, with no person's consent.
 */
export class ClientCredentials {
  /** The auth scheme these credentials are for. */
  readonly scheme = 'oauth2_client_credentials';
  /** The client the provider issued to the app. Not a secret. */
  readonly clientId: string;

  constructor(clientId: string, clientSecret: string) {
    this.clientId = clientId;
    secrets.set(this, { client_id: clientId, client_secret: clientSecret });
  }

  toJSON(): Record<string, string> {
    return { scheme: this.scheme, clientId: this.clientId };
  }

  toString(): string {
    return `ClientCredentials(clientId=${this.clientId}, clientSecret=${HIDDEN})`;
  }

  [inspect](): string {
    return this.toString();
  }
}

/** A token sent as `Authorization: Bearer`, for a connection whose auth scheme is `bearer`. */
export class BearerToken {
  /** The auth scheme this token is for. */
  readonly scheme = 'bearer';

  constructor(token: string) {
    secrets.set(this, { token });
  }

  toJSON(): Record<string, string> {
    return { scheme: this.scheme };
  }

  toString(): string {
    return `BearerToken(${HIDDEN})`;
  }

  [inspect](): string {
    return this.toString();
  }
}

/** A key sent in a header the provider names, for a connection whose auth scheme is `api_key`. */
export class ApiKeyCredentials {
  /** The auth scheme this key is for. */
  readonly scheme = 'api_key';
  /** The header the key goes in, such as `X-API-Key`. Not a secret. */
  readonly header: string;

  constructor(apiKey: string, header: string) {
    this.header = header;
    secrets.set(this, { api_key: apiKey, header });
  }

  toJSON(): Record<string, string> {
    return { scheme: this.scheme, header: this.header };
  }

  toString(): string {
    return `ApiKeyCredentials(header=${this.header}, apiKey=${HIDDEN})`;
  }

  [inspect](): string {
    return this.toString();
  }
}

/**
 * What `connections.setCredentials` stores for a connection, one type per auth scheme. `null`
 * is the `none` scheme, a connection that signs in with nothing.
 */
export type ConnectionCredentialValues =
  ClientCredentials | BearerToken | ApiKeyCredentials | null;

/** @internal The values the router is sent for `credentials`: none for the `none` scheme. */
export function credentialValues(
  credentials: ConnectionCredentialValues,
): Readonly<Record<string, string>> | undefined {
  return credentials === null ? undefined : secrets.get(credentials);
}
