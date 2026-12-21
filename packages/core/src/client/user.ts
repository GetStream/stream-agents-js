import type { Backend } from '../backend/backend.js';
import type { StreamUser } from '../backend/options.js';
import type { Guest } from '../resources/guests/types.js';
import type { ClientState } from '../session/state-types.js';

/** @internal What a client tells whose client it is now: `followUser` with their id, or the empty string. */
export interface UserFollower {
  followUser(userId: string): void;
}

/**
 * Who `backend` acts for: the person `setUser` named, only an id when that is all it was given,
 * or undefined for nobody. `before` itself when it still says the same.
 */
export function userOf(
  backend: Backend,
  before: ClientState['user'],
): ClientState['user'] {
  const named = backend.identity;
  if (named) {
    return named;
  }
  if (!backend.userId) {
    return undefined;
  }
  return before?.id === backend.userId
    ? before
    : Object.freeze({ id: backend.userId });
}

/** Whether `setUser` was handed a guest, which carries the token it was minted with. */
export function isGuest(user: StreamUser | string | Guest): user is Guest {
  return typeof user === 'object' && typeof user['token'] === 'string';
}
