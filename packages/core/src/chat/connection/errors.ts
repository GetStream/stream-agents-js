/** Stream Chat's error code for an expired token. */
export const TOKEN_EXPIRED = 40;

/** A request Stream Chat refused. */
export class ChatRequestError extends Error {
  readonly status: number;
  readonly code: number | undefined;

  constructor(status: number, code: number | undefined, message: string) {
    super(message);
    this.name = 'ChatRequestError';
    this.status = status;
    this.code = code;
  }
}

/**
 * Whether Stream Chat refused a socket in a way dialling again can't change: a client error
 * other than an expired token, which a new one fixes, or too many requests, which waiting does.
 */
export function refusedForGood(cause: unknown): cause is ChatRequestError {
  return (
    cause instanceof ChatRequestError &&
    cause.code !== TOKEN_EXPIRED &&
    cause.status >= 400 &&
    cause.status < 500 &&
    cause.status !== 429
  );
}
