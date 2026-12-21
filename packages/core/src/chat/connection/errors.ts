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
