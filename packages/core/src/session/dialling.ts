import type { StreamAgents } from '../client/client.js';
import {
  type ConnectionState,
  reconnectOptionsOf,
} from '../socket/reconnect.js';
import {
  type RouterConnection,
  type RouterDialling,
  RouterSocket,
} from '../socket/router-socket.js';
import type { SessionOptions } from './types.js';

/** A socket that will not come back by itself, and why. */
export type Disconnected = Extract<ConnectionState, { kind: 'closed' }>;

/**
 * Whether the frame at `cursor` is the one at `until`, or one after it. A cursor names a stream
 * and a place in it, `<stream>.<number>`; any other is only ever the one it equals.
 */
export function reached(cursor: string, until: string): boolean {
  if (cursor === until) {
    return true;
  }
  const [stream, place] = placeOf(cursor);
  const [untilStream, untilPlace] = placeOf(until);
  return stream !== '' && stream === untilStream && place >= untilPlace;
}

function placeOf(cursor: string): [stream: string, place: number] {
  const dot = cursor.lastIndexOf('.');
  const place = dot === -1 ? Number.NaN : Number(cursor.slice(dot + 1));
  return Number.isInteger(place) ? [cursor.slice(0, dot), place] : ['', 0];
}

/**
 * Where a call looked up after a drop ended up. One the router says has ended is over, not
 * lost: the drop that came before is no failure, and a device on its call leaves it. One it
 * refused keeps the drop, since the conversation may well go on for somebody allowed to watch.
 */
export function confirmedGone(
  gone: 'ended' | 'refused',
  cause: Error,
): Disconnected {
  return gone === 'ended'
    ? { kind: 'closed', reason: 'ended' }
    : { kind: 'closed', reason: gone, cause };
}

/** Where a session's socket is dialled, with what, and how it is dialled again once it drops. */
export type Dialling = RouterDialling;

/** How session `id`'s socket is dialled. Throws for reconnect options that make no sense. */
export function dialling(id: string, options: SessionOptions): Dialling {
  const redialing = reconnectOptionsOf(options.reconnect);
  // A frame on a schedule, so a socket whose network went away without a close is noticed:
  // a browser is never shown the WebSocket pings that would say so. A router older than
  // healthchecks ignores it.
  const query: Record<string, string> = { healthcheck: 'true' };
  if (redialing) {
    // So a socket that drops can be dialled again and be sent what it missed.
    query['resumable'] = 'true';
  }
  if (options.interim) {
    query['interim'] = 'true';
  }
  if (options.decisions === false) {
    query['decisions'] = 'false';
  }
  return {
    path: `/v1/agents/sessions/${encodeURIComponent(id)}/events`,
    query,
    redialing,
    tag: id,
  };
}

/** Opens the socket, giving up after the dial timeout, or when `stopping` aborts. */
export function dial(
  client: StreamAgents,
  how: Dialling,
  stopping?: AbortSignal,
): Promise<RouterConnection> {
  return RouterSocket.open(client.backend, how, stopping);
}
