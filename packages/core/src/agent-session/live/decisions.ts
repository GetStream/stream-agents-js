import type { ThinkingStatus } from '../types.js';

/** How an answer to a tool call is going: on its way, or failed so the person can answer again. */
export interface Decision {
  readonly isSending: boolean;
  readonly failed: boolean;
}

export const SENDING: Decision = Object.freeze({
  isSending: true,
  failed: false,
});

export const DECISION_FAILED: Decision = Object.freeze({
  isSending: false,
  failed: true,
});

/** What a failure shows as, for a person, and what caused it. */
export interface Failure {
  readonly message: string;
  readonly cause: Error | undefined;
}

export function failed(
  { message, cause }: Failure,
  canRetry: boolean,
): ThinkingStatus {
  return Object.freeze({ kind: 'error', message, cause, canRetry });
}

export function failureOf(error: unknown): Failure {
  const cause = error instanceof Error ? error : new Error(String(error));
  return { message: cause.message, cause };
}
