import type { TestContext } from 'node:test';

import { install } from '@sinonjs/fake-timers';

// Taken when this module loads, before any test mocks the timers, so waiting on real I/O still
// works while a fake clock is running.
const realSetTimeout = globalThis.setTimeout;
const realSetImmediate = globalThis.setImmediate;

/** Waits `ms` of real time, whatever clock the test runs on. */
export function realSleep(ms: number): Promise<void> {
  return new Promise((resolve) => realSetTimeout(resolve, ms));
}

/**
 * Lets pending socket and HTTP I/O through without moving a fake clock: a few turns of the event
 * loop, then a millisecond of real time.
 */
export async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await new Promise<void>((resolve) => realSetImmediate(resolve));
  }
  await realSleep(1);
}

/** A clock a test moves, in place of the real one. */
export interface FakeClock {
  /** Whether it moves on its own, as `useFakeClock(t, { autoAdvance: true })` makes it. */
  readonly auto: boolean;
  /** Moves the clock `ms` ahead at once, firing what falls due, with no I/O in between. */
  tick(ms: number): void;
  /**
   * Moves the clock `ms` ahead in steps of `stepMs`, letting sockets and requests through
   * between steps, so what the SDK sends at a given time reaches the router before the clock
   * moves on.
   */
  advance(ms: number, stepMs?: number): Promise<void>;
  /**
   * Moves the clock in steps of `stepMs`, letting I/O through between steps, until `promise`
   * settles, and returns what it resolved with. Rejects with what it rejected with, or once the
   * clock moved `within` ms without it settling, so code that never settles fails the test
   * rather than hanging it.
   */
  run<T>(
    promise: Promise<T>,
    options?: { within?: number; stepMs?: number },
  ): Promise<T>;
  /** How far the clock has moved since the test took it over. */
  elapsed(): number;
  /** Puts the real timers back now, rather than when the test ends. */
  restore(): void;
}

let active: FakeClock | undefined;

/** The fake clock the running test took over, if it took one. */
export function activeClock(): FakeClock | undefined {
  return active;
}

/**
 * Takes over `setTimeout`, `setInterval`, `Date` and `performance.now()` for the rest of the test, so waits the SDK
 * makes (timeouts, backoffs, throttles) pass when the test moves the clock rather than in real
 * time. `setImmediate` and I/O stay real. The timers are restored when the test ends.
 *
 * With `autoAdvance`, the clock moves on its own: it lets pending I/O through, then moves
 * `autoAdvance` ms (50 for `true`), over and over, so a test that awaits what the SDK does
 * meanwhile needs no step of its own and its waits pass many times faster than in real time.
 * What the SDK does at one time still lands before the clock moves on, as with `advance`.
 */
export function useFakeClock(
  t: TestContext,
  { autoAdvance = false }: { autoAdvance?: boolean | number } = {},
): FakeClock {
  // @sinonjs/fake-timers rather than node:test's mock timers, which can lose a timer: one that a
  // callback sets for the moment the clock is at stays queued and never fires.
  const fake = install({
    toFake: [
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
      'Date',
      'performance',
    ],
    now: Date.now(),
    // A real timer set before the clock was taken over is still cleared by what clears it.
    shouldClearNativeTimers: true,
  });
  let moved = 0;
  let running = true;
  const tick = (ms: number) => {
    moved += ms;
    fake.tick(ms);
  };
  const step = autoAdvance === true ? 50 : autoAdvance || 0;
  const clock: FakeClock = {
    auto: step > 0,
    tick,
    async advance(ms, stepMs = 100) {
      await settle();
      for (let elapsed = 0; elapsed < ms && running; elapsed += stepMs) {
        tick(Math.min(stepMs, ms - elapsed));
        await settle();
      }
    },
    async run(promise, { within = 60_000, stepMs = 50 } = {}) {
      let settled = false;
      const watched = promise.finally(() => {
        settled = true;
      });
      // Keeps a rejection from going unhandled while the clock still moves.
      watched.catch(() => undefined);
      const from = moved;
      await settle();
      while (!settled) {
        if (moved - from >= within) {
          throw new Error(`still waiting after ${within} ms on the fake clock`);
        }
        if (step === 0 && running) {
          tick(stepMs);
        }
        await settle();
      }
      return watched;
    },
    elapsed: () => moved,
    restore() {
      if (running) {
        running = false;
        if (active === clock) {
          active = undefined;
        }
        fake.uninstall();
      }
    },
  };
  active = clock;
  t.after(() => clock.restore());
  if (step > 0) {
    void (async () => {
      while (running) {
        await settle();
        if (running) {
          tick(step);
        }
      }
    })();
  }
  return clock;
}
