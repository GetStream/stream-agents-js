import type { Error as SfuErrorEvent } from '../generated/sfu/video/sfu/event/events.js';
import {
  ErrorCode,
  type Error as SfuError,
  WebsocketReconnectStrategy,
} from '../generated/sfu/video/sfu/models/models.js';

// Ported from stream-video-js@87866c1d9 packages/client/src/errors/SfuJoinError.ts (SfuJoinError)
/** The SFU refused the join: full, shutting down, or at its participant limit. */
export class SfuJoinError extends Error {
  readonly errorEvent: SfuErrorEvent;
  readonly unrecoverable: boolean;

  constructor(event: SfuErrorEvent) {
    super(event.error?.message || 'Join Error');
    this.errorEvent = event;
    this.unrecoverable =
      event.reconnectStrategy === WebsocketReconnectStrategy.DISCONNECT;
  }

  static isJoinErrorCode(event: SfuErrorEvent): boolean {
    const code = event.error?.code;
    return (
      code === ErrorCode.SFU_FULL ||
      code === ErrorCode.SFU_SHUTTING_DOWN ||
      code === ErrorCode.CALL_PARTICIPANT_LIMIT_REACHED
    );
  }
}

// Ported from stream-video-js@87866c1d9 packages/client/src/errors/SfuTimeoutError.ts (SfuTimeoutError)
/** A client-side SFU deadline (the socket opening, the join response) passed. */
export class SfuTimeoutError extends Error {}

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/NegotiationError.ts (NegotiationError)
/** The SFU answered a negotiation with an error. */
export class NegotiationError extends Error {
  readonly error: SfuError;

  constructor(error: SfuError) {
    super(error.message);
    this.name = 'NegotiationError';
    this.error = error;
  }
}

// Ported from stream-video-js@87866c1d9 packages/client/src/coordinator/connection/types.ts (ErrorFromResponse)
/** The coordinator refused a request. */
export class ErrorFromResponse extends Error {
  override name = 'ErrorFromResponse';
  readonly code: number | null;
  readonly status: number;
  readonly unrecoverable: boolean | null;
  /** `x-client-request-id`, for Stream support. */
  readonly clientRequestId: string;

  constructor(options: {
    message: string;
    code: number | null;
    status: number;
    unrecoverable: boolean | null;
    clientRequestId: string;
  }) {
    super(options.message);
    this.code = options.code;
    this.status = options.status;
    this.unrecoverable = options.unrecoverable;
    this.clientRequestId = options.clientRequestId;
  }
}
