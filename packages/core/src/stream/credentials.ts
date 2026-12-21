import type { Backend } from '../backend/backend.js';
import type { StreamCredentials, StreamUser } from '../backend/options.js';
import { ConfigurationError } from '../errors/index.js';
import { agentsLoggerSystem, described } from '../logger.js';

const logger = agentsLoggerSystem.getLogger('agents:stream');

/** @internal Refreshes a connection's token only while its original user is still signed in. */
export function streamTokens(
  backend: Backend,
  credentials: StreamCredentials,
  what: string,
): () => Promise<string> {
  let unused: string | undefined = credentials.token;
  const provide = async () => {
    if (backend.userId !== credentials.user.id) {
      throw new ConfigurationError(
        `the ${what} connection belongs to ${credentials.user.id}; disconnect it after changing users`,
      );
    }
    const token = unused ?? (await backend.streamCredentials(true))?.token;
    if (!token) {
      throw new ConfigurationError(
        `there is no token for the ${what} connection`,
      );
    }
    unused = undefined;
    return token;
  };
  return async () => {
    try {
      return await provide();
    } catch (cause) {
      // Thrown to Stream's own client, which may log nothing of it: said here too.
      logger.warn(
        `a token for the Stream ${what} connection could not be had (${described(cause)})`,
      );
      throw cause;
    }
  };
}

/** What Stream Chat takes of a user top level when connecting; the rest goes under `custom`. */
const CONNECT_FIELDS = new Set([
  'id',
  'name',
  'image',
  'language',
  'invisible',
  'privacy_settings',
]);

/**
 * The user `setUser` named, as Stream Chat takes it when connecting.
 *
 * `StreamUser` keeps the app's own fields top level. Stream Chat takes them only under
 * `custom`. What the app already put under `custom` is kept there.
 */
export function chatUser(user: StreamUser): StreamUser {
  const top: StreamUser = { id: user.id };
  const custom: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(user)) {
    if (CONNECT_FIELDS.has(key)) {
      top[key] = value;
    } else if (key !== 'custom') {
      custom[key] = value;
    }
  }
  const given = user['custom'];
  if (typeof given === 'object' && given !== null && !Array.isArray(given)) {
    Object.assign(custom, given);
  } else if (given !== undefined) {
    custom['custom'] = given;
  }
  return Object.keys(custom).length > 0 ? { ...top, custom } : top;
}
