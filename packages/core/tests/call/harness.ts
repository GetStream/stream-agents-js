import { it, type TestContext } from 'node:test';

import type {
  VoiceCall,
  VoiceCallingState,
  VoiceCallState,
} from '../../src/call/types.js';
import { useFakeClock as useSharedFakeClock } from '../clock.js';
import { type FakeOptions, FakeStreamBackend } from '../helpers/fake-sfu.js';
import { createVoiceCall } from './adapter.js';
import { FakePlatform } from './platform.js';

/** The pinned reference every scenario cites; paths are under `packages/client/src/`. */
export const SVJS = 'stream-video-js@87866c1d9';

export const CALL_TYPE = 'agent';
export const CALL_ID = 'call-1';
export const CID = `${CALL_TYPE}:${CALL_ID}`;
export const USER_ID = 'alice';
export const USER_TOKEN = 'user-token-1';

const realSetTimeout = globalThis.setTimeout.bind(globalThis);
const realSetImmediate = globalThis.setImmediate.bind(globalThis);

/** Waits in wall time, whatever a test did to the timers. */
export const realSleep = (ms: number) =>
  new Promise<void>((resolve) => realSetTimeout(resolve, ms));

/** One scenario's world: the fake backend, the platform and the call under test. */
export interface World {
  readonly fake: FakeStreamBackend;
  readonly platform: FakePlatform;
  readonly call: VoiceCall;
  /** Every calling state the call went through, the initial one first. */
  readonly states: VoiceCallingState[];
  /** How many times the user token was asked for. */
  readonly tokenRequests: () => number;
  /** The call's state now. */
  readonly now: () => VoiceCallState;
  /** Resolves once the call is in `state`; rejects after `timeoutMs` of wall time. */
  waitForState(state: VoiceCallingState, timeoutMs?: number): Promise<void>;
}

export interface ScenarioOptions {
  readonly fake?: FakeOptions;
  /** Per-test timeout, wall time. */
  readonly timeout?: number;
  /** Swaps the user token provider, e.g. for an expired token. */
  readonly token?: () => Promise<string>;
  /** Lists the scenario as skipped, with this reason, instead of running it. */
  readonly skip?: string;
}

const TODO =
  'needs the call client: fill in createVoiceCall in tests/call/adapter.ts';

/**
 * Declares one scenario. `sources` cites where in stream-video-js its expectation comes
 * from (`file:line`, under `packages/client/src/`), or the approved deviation it checks.
 * Listed as `todo`, and not run, until `tests/call/adapter.ts` provides the client.
 */
export function scenario(
  name: string,
  sources: readonly string[],
  fn: (world: World, t: TestContext) => Promise<void>,
  options: ScenarioOptions = {},
): void {
  const factory = createVoiceCall;
  if (!factory) {
    it(name, { todo: TODO }, () => {});
    return;
  }
  if (options.skip) {
    it(name, { skip: options.skip }, () => {});
    return;
  }
  it(name, { timeout: options.timeout ?? 15000 }, async (t) => {
    for (const source of sources) t.diagnostic(`source: ${source}`);
    const fake = await FakeStreamBackend.start(options.fake);
    const platform = new FakePlatform();
    let tokens = 0;
    const call = factory(
      {
        type: CALL_TYPE,
        id: CALL_ID,
        platform,
        credentials: {
          apiKey: fake.apiKey,
          userId: USER_ID,
          baseUrl: fake.coordinatorUrl,
          token:
            options.token ??
            (async () => {
              tokens++;
              // a fresh token each time it is asked again, as a provider would
              return tokens === 1 ? USER_TOKEN : `user-token-${tokens}`;
            }),
        },
      },
      { locationHintUrl: fake.hintUrl },
    );
    const states: VoiceCallingState[] = [];
    const unsubscribe = call.state.subscribe((value) => {
      if (states.at(-1) !== value.callingState) states.push(value.callingState);
    });
    const world: World = {
      fake,
      platform,
      call,
      states,
      tokenRequests: () => tokens,
      now: () => call.state.getLatestValue(),
      waitForState: (state, timeoutMs = 5000) =>
        new Promise<void>((resolve, reject) => {
          const timer = realSetTimeout(() => {
            stop();
            reject(
              new Error(
                `Timed out waiting for '${state}'; went through ${states.join(' → ')}`,
              ),
            );
          }, timeoutMs);
          const stop = call.state.subscribe((value) => {
            if (value.callingState !== state) return;
            clearTimeout(timer);
            queueMicrotask(() => stop());
            resolve();
          });
        }),
    };
    try {
      await fn(world, t);
    } finally {
      unsubscribe();
      // Leave and close before the test ends and gives the clock back.
      if (call.state.getLatestValue().callingState !== 'left') {
        await call.leave().catch(() => undefined);
      }
      await fake.close();
      await settle();
    }
  });
}

/**
 * Takes over the timers and the clock for the rest of the test (`tests/clock.ts`), so time-based
 * behaviour can be asserted to the millisecond. The fake backend keeps real timers, and
 * records with the mocked `Date.now()`.
 */
export function useFakeClock(t: TestContext) {
  // Not node:test's mock timers: there, a timer the client clears once its own test is over, as
  // when its last stats report lands late, takes one out of the next test's queue instead.
  const clock = useSharedFakeClock(t);
  return {
    /**
     * Moves the clock `ms` ahead in steps, letting sockets and requests through in between,
     * so what the client sends at a given time reaches the fake before the clock moves on.
     */
    async advance(ms: number, stepMs = 100): Promise<void> {
      for (let elapsed = 0; elapsed < ms; elapsed += stepMs) {
        clock.tick(Math.min(stepMs, ms - elapsed));
        await settle();
      }
    },
    /** Lets pending I/O through without moving the clock. */
    settle,
  };
}

/**
 * Puts the rest of the scenario on a fake clock that moves on its own (`tests/clock.ts`), for a
 * scenario that waits on the client's timers rather than asserting when they fire: the waits
 * pass many times faster than in wall time, with I/O let through between steps. A scenario that
 * moves the clock itself takes {@link useFakeClock} instead.
 */
export function useRunningClock(t: TestContext) {
  return useSharedFakeClock(t, { autoAdvance: true });
}

/**
 * When the client sent each request whose path ends in `path`, by the clock the test moves. The
 * fake stamps a request on arrival, over a real connection, which can be a step or more of the
 * fake clock later.
 */
export function watchRequests(t: TestContext, path: string): number[] {
  const sentAt: number[] = [];
  const { fetch } = globalThis;
  t.mock.method(
    globalThis,
    'fetch',
    (...args: Parameters<typeof globalThis.fetch>) => {
      const [input] = args;
      const url = input instanceof Request ? input.url : String(input);
      if (url.endsWith(path)) sentAt.push(Date.now());
      return fetch(...args);
    },
  );
  return sentAt;
}

/** Lets pending socket and HTTP I/O through. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await new Promise<void>((resolve) => realSetImmediate(resolve));
  }
  await realSleep(2);
}

/** Joins and waits for the publisher's first SetPublisher, the end of a normal join. */
export async function joinAndPublish(world: World): Promise<void> {
  await world.call.join({ create: true });
  await world.fake.waitForRpc('SetPublisher');
}
