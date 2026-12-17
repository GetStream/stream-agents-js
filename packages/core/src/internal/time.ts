/**
 * @internal A message's `created_at` in milliseconds: a Date in stream-chat 9, unix nanoseconds
 * in 10, or the string either was given. NaN for anything else.
 */
export function millisecondsOf(at: unknown): number {
  if (at instanceof Date) {
    return at.getTime();
  }
  if (typeof at === 'string') {
    return Date.parse(at);
  }
  // Nanoseconds since 1970 pass 1e14 in 1973; milliseconds do not until the year 5138.
  return typeof at === 'number' ? (at > 1e14 ? at / 1e6 : at) : NaN;
}

/** The longest delay a timer takes, 2^31 - 1 milliseconds; a longer one fires at once. */
export const MAX_TIMER_MS = 2_147_483_647;
