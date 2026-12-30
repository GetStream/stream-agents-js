import { RouterError } from '../errors/index.js';
import type { Frame } from '../socket/socket.js';
import { flag, nested, text } from '../socket/fields.js';
import type { SessionEvent } from './types.js';

/**
 * Whether a change of the session's tools failed with the router refusing it, which changed
 * nothing. Only a 4xx says so: a 5xx can come from a gateway in front of a router that made the
 * change, and an answer that was lost or could not be read says nothing.
 */
export function refusal(cause: unknown): boolean {
  return (
    cause instanceof RouterError && cause.status >= 400 && cause.status < 500
  );
}

/** A tool call's arguments, which arrive as a JSON object encoded as a string. Garbled ones are none. */
export function argumentsOf(frame: Frame): Frame {
  const given = frame['arguments'];
  if (typeof given === 'object' && given !== null && !Array.isArray(given)) {
    return given as Frame;
  }
  try {
    const parsed: unknown = JSON.parse(
      typeof given === 'string' ? given : '{}',
    );
    return typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed)
      ? (parsed as Frame)
      : {};
  } catch {
    return {};
  }
}

/** Fills in the fields the frames that carry them have in common. */
export function eventOf(frame: Frame): SessionEvent {
  const who = nested(frame, 'participant');
  const incompleteReason = text(frame, 'incomplete_reason');
  return {
    kind: frame.type ?? '',
    text: text(frame, 'text'),
    interrupted: flag(frame, 'interrupted'),
    pendingWork: flag(frame, 'pending_work'),
    error: text(frame, 'error'),
    frame,
    ...(incompleteReason ? { incompleteReason } : {}),
    ...(who
      ? {
          participant: {
            id: text(who, 'id'),
            userId: text(who, 'user_id'),
            name: text(who, 'name'),
          },
        }
      : {}),
  };
}
