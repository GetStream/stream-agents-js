import type { SessionState } from '../state-types.js';

/**
 * Whether the conversation a session holds still goes on, as far as its state says: its socket
 * is there or coming back, or it was opened with `watch: false` and has not been closed.
 */
export function isLive({
  connection,
}: Pick<SessionState, 'connection'>): boolean {
  return (
    connection.kind !== 'disconnected' || connection.reason === 'unwatched'
  );
}
