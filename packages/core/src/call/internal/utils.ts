// Ported from stream-video-js@87866c1d9 packages/client/src/coordinator/connection/utils.ts (sleep)
export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

// Ported from stream-video-js@87866c1d9 packages/client/src/coordinator/connection/utils.ts (timeboxed)
export const timeboxed = async <T extends Promise<unknown>[]>(
  promises: [...T],
  ms: number,
): Promise<{ [K in keyof T]: Awaited<T[K]> }> => {
  let timerId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timerId = setTimeout(() => reject(new Error('timebox error')), ms);
  });
  try {
    return (await Promise.race([Promise.all(promises), timeout])) as {
      [K in keyof T]: Awaited<T[K]>;
    };
  } finally {
    clearTimeout(timerId);
  }
};

// Ported from stream-video-js@87866c1d9 packages/client/src/coordinator/connection/utils.ts (retryInterval)
/** A retry delay, from 0.25 s up to 5 s, that grows with the failures and is spread at random. */
export function retryInterval(numberOfFailures: number): number {
  const max = Math.min(500 + numberOfFailures * 2000, 5000);
  const min = Math.min(Math.max(250, (numberOfFailures - 1) * 2000), 5000);
  return Math.floor(Math.random() * (max - min) + min);
}

function hex(bytes: Uint8Array): string {
  let s = '';
  for (const byte of bytes) s += byte.toString(16).padStart(2, '0');
  return s;
}

const getRandomValues = (() => {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    return (bytes: Uint8Array<ArrayBuffer>) => crypto.getRandomValues(bytes);
  }
  return function getRandomValuesWithMathRandom(
    bytes: Uint8Array<ArrayBuffer>,
  ): void {
    const max = Math.pow(2, (8 * bytes.byteLength) / bytes.length);
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.random() * max;
    }
  };
})();

// Ported from stream-video-js@87866c1d9 packages/client/src/coordinator/connection/utils.ts (generateUUIDv4)
export function generateUUIDv4(): string {
  const bytes = new Uint8Array(16);
  getRandomValues(bytes);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40; // version
  bytes[8] = (bytes[8]! & 0xbf) | 0x80; // variant
  return [
    hex(bytes.subarray(0, 4)),
    hex(bytes.subarray(4, 6)),
    hex(bytes.subarray(6, 8)),
    hex(bytes.subarray(8, 10)),
    hex(bytes.subarray(10, 16)),
  ].join('-');
}

// Ported from stream-video-js@87866c1d9 packages/client/src/helpers/array.ts (pushToIfMissing)
export const pushToIfMissing = <T>(arr: T[], ...values: T[]): T[] => {
  for (const v of values) {
    if (!arr.includes(v)) arr.push(v);
  }
  return arr;
};

// Ported from stream-video-js@87866c1d9 packages/client/src/helpers/array.ts (removeFromIfPresent)
export const removeFromIfPresent = <T>(arr: T[], ...values: T[]): T[] => {
  for (const v of values) {
    const index = arr.indexOf(v);
    if (index !== -1) arr.splice(index, 1);
  }
  return arr;
};

// Ported from stream-video-js@87866c1d9 packages/client/src/helpers/SlidingWindowRateLimiter.ts (SlidingWindowRateLimiter)
/** At most `maxAttempts` registrations inside a rolling `windowMs`. */
export class SlidingWindowRateLimiter {
  private maxAttempts: number;
  private windowMs: number;
  private timestamps: number[] = [];

  constructor(maxAttempts: number, windowMs: number) {
    this.maxAttempts = maxAttempts;
    this.windowMs = windowMs;
  }

  tryRegister = (now: number = Date.now()): boolean => {
    this.prune(now);
    if (this.timestamps.length >= this.maxAttempts) return false;
    this.timestamps.push(now);
    return true;
  };

  canRegister = (now: number = Date.now()): boolean => {
    this.prune(now);
    return this.timestamps.length < this.maxAttempts;
  };

  reset = (): void => {
    this.timestamps = [];
  };

  setLimits = (maxAttempts: number, windowMs: number): void => {
    this.maxAttempts = maxAttempts;
    this.windowMs = windowMs;
  };

  private prune = (now: number): void => {
    const cutoff = now - this.windowMs;
    this.timestamps = this.timestamps.filter((t) => t >= cutoff);
  };
}
