/*
 * The part of vitest's API that stream-video-js's playback tests use, on `node:test`, so they
 * are ported as they are written: `describe`, `it`, the hooks, `expect` with the matchers they
 * call, and `vi` with mocks, spies and fake timers (on `@sinonjs/fake-timers`, as vitest's are).
 */
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import {
  afterEach as nodeAfterEach,
  beforeEach as nodeBeforeEach,
  describe as nodeDescribe,
  it as nodeIt,
} from 'node:test';

import { install } from '@sinonjs/fake-timers';

type InstalledClock = ReturnType<typeof install>;

// --- mocks ---

type AnyFunction = (...args: any[]) => any;

/** A mock function, as `vi.fn()` makes one. */
export interface Mock<F extends AnyFunction = AnyFunction> {
  (...args: Parameters<F>): ReturnType<F>;
  readonly mock: {
    readonly calls: Parameters<F>[];
    readonly results: { type: 'return' | 'throw'; value: unknown }[];
    /** When each call was made, counted across every mock, as vitest counts it. */
    readonly invocationCallOrder: number[];
  };
  mockImplementation(impl: F): this;
  mockImplementationOnce(impl: F): this;
  mockReturnValue(value: ReturnType<F>): this;
  mockResolvedValue(value?: Awaited<ReturnType<F>>): this;
  mockResolvedValueOnce(value?: Awaited<ReturnType<F>>): this;
  mockRejectedValue(value: unknown): this;
  mockRejectedValueOnce(value: unknown): this;
  mockClear(): this;
  mockReset(): this;
  mockRestore(): void;
}

export type MockInstance<F extends AnyFunction = AnyFunction> = Mock<F>;

const isMock = Symbol('mock');
let invocations = 0;
const restorers = new Set<() => void>();

function fn<F extends AnyFunction = AnyFunction>(impl?: F): Mock<F> {
  let implementation: AnyFunction | undefined = impl;
  const once: AnyFunction[] = [];
  const state = {
    calls: [] as Parameters<F>[],
    results: [] as { type: 'return' | 'throw'; value: unknown }[],
    invocationCallOrder: [] as number[],
  };
  let restore: (() => void) | undefined;
  const mock = function (this: unknown, ...args: Parameters<F>) {
    state.calls.push(args);
    state.invocationCallOrder.push(++invocations);
    const run = once.shift() ?? implementation;
    try {
      const value: unknown = run ? run.apply(this, args) : undefined;
      state.results.push({ type: 'return', value });
      return value;
    } catch (error) {
      state.results.push({ type: 'throw', value: error });
      throw error;
    }
  } as Mock<F>;
  Object.defineProperty(mock, isMock, { value: true });
  Object.defineProperty(mock, 'mock', { value: state });
  Object.assign(mock, {
    mockImplementation(next: F) {
      implementation = next;
      return mock;
    },
    mockImplementationOnce(next: F) {
      once.push(next);
      return mock;
    },
    mockReturnValue(value: unknown) {
      implementation = () => value;
      return mock;
    },
    mockResolvedValue(value: unknown) {
      implementation = () => Promise.resolve(value);
      return mock;
    },
    mockResolvedValueOnce(value: unknown) {
      once.push(() => Promise.resolve(value));
      return mock;
    },
    mockRejectedValue(value: unknown) {
      implementation = () => Promise.reject(value);
      return mock;
    },
    mockRejectedValueOnce(value: unknown) {
      once.push(() => Promise.reject(value));
      return mock;
    },
    mockClear() {
      state.calls.length = 0;
      state.results.length = 0;
      state.invocationCallOrder.length = 0;
      return mock;
    },
    mockReset() {
      state.calls.length = 0;
      state.results.length = 0;
      state.invocationCallOrder.length = 0;
      once.length = 0;
      implementation = undefined;
      return mock;
    },
    mockRestore() {
      restore?.();
      restore = undefined;
    },
  });
  (mock as unknown as { setRestore(r: () => void): void }).setRestore = (r) => {
    restore = r;
  };
  return mock;
}

function spyOn(
  target: object,
  key: string,
  access?: 'get' | 'set',
): Mock<AnyFunction> {
  const owner = target as Record<string, unknown>;
  let holder: object | null = target;
  let descriptor: PropertyDescriptor | undefined;
  while (holder && !descriptor) {
    descriptor = Object.getOwnPropertyDescriptor(holder, key);
    if (!descriptor) holder = Object.getPrototypeOf(holder) as object | null;
  }
  const own = Object.getOwnPropertyDescriptor(target, key);
  const original = access
    ? descriptor?.[access]
    : ((descriptor?.value as AnyFunction | undefined) ??
      (descriptor?.get?.call(target) as AnyFunction | undefined));
  const spy = fn(original as AnyFunction | undefined);
  if (access) {
    const accessors: PropertyDescriptor = {
      configurable: true,
      enumerable: descriptor?.enumerable ?? true,
    };
    const get = access === 'get' ? spy : descriptor?.get;
    const set = access === 'set' ? spy : descriptor?.set;
    if (get) accessors.get = get;
    if (set) accessors.set = set;
    Object.defineProperty(target, key, accessors);
  } else {
    Object.defineProperty(target, key, {
      configurable: true,
      enumerable: descriptor?.enumerable ?? true,
      writable: true,
      value: spy,
    });
  }
  const restore = () => {
    if (own) Object.defineProperty(target, key, own);
    else delete owner[key];
  };
  (spy as unknown as { setRestore(r: () => void): void }).setRestore(restore);
  restorers.add(() => spy.mockRestore());
  return spy;
}

// --- timers ---

let clock: InstalledClock | undefined;

const useFakeTimers = () => {
  clock?.uninstall();
  // vitest's fake clock starts at the real time, so module state keyed on `Date.now()` (the
  // shared audio context's gesture throttle) moves on from one test to the next
  clock = install({
    now: Date.now(),
    toFake: [
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
      'setImmediate',
      'clearImmediate',
      'Date',
    ],
  });
};

const useRealTimers = () => {
  clock?.uninstall();
  clock = undefined;
};

const theClock = (): InstalledClock => {
  if (!clock) throw new Error('vi.useFakeTimers() was not called');
  return clock;
};

export const vi = {
  fn,
  spyOn,
  mocked: <T>(value: T): T => value,
  useFakeTimers,
  useRealTimers,
  advanceTimersByTime: (ms: number) => {
    theClock().tick(ms);
  },
  advanceTimersByTimeAsync: async (ms: number) => {
    await theClock().tickAsync(ms);
  },
  runAllTimers: () => {
    theClock().runAll();
  },
  runAllTimersAsync: async () => {
    await theClock().runAllAsync();
  },
  runOnlyPendingTimers: () => {
    theClock().runToLast();
  },
  restoreAllMocks: () => {
    for (const restore of restorers) restore();
    restorers.clear();
  },
  waitFor: async <T>(callback: () => T | Promise<T>, timeout = 1000) => {
    const started = Date.now();
    for (;;) {
      try {
        return await callback();
      } catch (error) {
        if (Date.now() - started > timeout) throw error;
        await new Promise((resolve) => setImmediate(resolve));
      }
    }
  },
};

// --- expect ---

const anything = Symbol('anything');

const equals = (actual: unknown, expected: unknown): boolean => {
  if (expected === anything) return actual !== null && actual !== undefined;
  if (Array.isArray(expected)) {
    return (
      Array.isArray(actual) &&
      actual.length === expected.length &&
      expected.every((value, i) => equals(actual[i], value))
    );
  }
  if (
    expected &&
    typeof expected === 'object' &&
    Object.getPrototypeOf(expected) === Object.prototype
  ) {
    if (!actual || typeof actual !== 'object') return false;
    const defined = (o: object) =>
      Object.entries(o).filter(([, v]) => v !== undefined);
    const a = defined(actual);
    const e = defined(expected);
    return (
      a.length === e.length &&
      e.every(([k, v]) => equals((actual as Record<string, unknown>)[k], v))
    );
  }
  return Object.is(actual, expected) || isDeepStrictEqual(actual, expected);
};

const calls = (actual: unknown): unknown[][] => {
  if (typeof actual !== 'function' || !(isMock in actual)) {
    throw new TypeError('expected a mock function');
  }
  return (actual as unknown as Mock).mock.calls as unknown[][];
};

const show = (value: unknown) => {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
};

type Matchers = {
  toBe(expected: unknown): void;
  toEqual(expected: unknown): void;
  toBeNull(): void;
  toBeUndefined(): void;
  toBeDefined(): void;
  toBeTruthy(): void;
  toBeFalsy(): void;
  toHaveLength(length: number): void;
  toBeGreaterThan(value: number): void;
  toBeLessThan(value: number): void;
  toContain(value: unknown): void;
  toHaveBeenCalled(): void;
  toHaveBeenCalledOnce(): void;
  toHaveBeenCalledTimes(times: number): void;
  toHaveBeenCalledWith(...args: unknown[]): void;
  toHaveBeenLastCalledWith(...args: unknown[]): void;
};

const matchers = (actual: unknown, negate: boolean): Matchers => {
  const check = (pass: boolean, message: string) => {
    if (pass === negate) {
      assert.fail(`${negate ? 'not: ' : ''}${message}`);
    }
  };
  return {
    toBe: (expected) =>
      check(
        Object.is(actual, expected),
        `expected ${show(actual)} to be ${show(expected)}`,
      ),
    toEqual: (expected) =>
      check(
        equals(actual, expected),
        `expected ${show(actual)} to equal ${show(expected)}`,
      ),
    toBeNull: () =>
      check(actual === null, `expected ${show(actual)} to be null`),
    toBeUndefined: () =>
      check(actual === undefined, `expected ${show(actual)} to be undefined`),
    toBeDefined: () =>
      check(actual !== undefined, `expected a value, got undefined`),
    toBeTruthy: () => check(!!actual, `expected ${show(actual)} to be truthy`),
    toBeFalsy: () => check(!actual, `expected ${show(actual)} to be falsy`),
    toHaveLength: (length) =>
      check(
        (actual as { length: number }).length === length,
        `expected length ${length}, got ${(actual as { length: number }).length}`,
      ),
    toBeGreaterThan: (value) =>
      check((actual as number) > value, `expected ${show(actual)} > ${value}`),
    toBeLessThan: (value) =>
      check((actual as number) < value, `expected ${show(actual)} < ${value}`),
    toContain: (value) =>
      check(
        (actual as unknown[]).includes(value),
        `expected ${show(actual)} to contain ${show(value)}`,
      ),
    toHaveBeenCalled: () =>
      check(calls(actual).length > 0, `expected the mock to be called`),
    toHaveBeenCalledOnce: () =>
      check(
        calls(actual).length === 1,
        `expected one call, got ${calls(actual).length}`,
      ),
    toHaveBeenCalledTimes: (times) =>
      check(
        calls(actual).length === times,
        `expected ${times} calls, got ${calls(actual).length}`,
      ),
    toHaveBeenCalledWith: (...args) =>
      check(
        calls(actual).some((call) => equals(call, args)),
        `expected a call with ${show(args)}, got ${show(calls(actual))}`,
      ),
    toHaveBeenLastCalledWith: (...args) =>
      check(
        equals(calls(actual).at(-1), args),
        `expected the last call with ${show(args)}, got ${show(calls(actual).at(-1))}`,
      ),
  };
};

export const expect = Object.assign(
  (actual: unknown): Matchers & { not: Matchers } =>
    Object.assign(matchers(actual, false), { not: matchers(actual, true) }),
  { anything: () => anything as unknown },
);

// --- suites ---

const format = (name: string, args: readonly unknown[]) => {
  let i = 0;
  return name.replace(/%[sdij]/g, () => String(args[i++]));
};

/** `it.each(table)(name, fn)`: a test per row, its `%s` filled from the row. */
const each =
  (table: readonly unknown[]) =>
  (name: string, callback: (...args: any[]) => unknown) => {
    for (const row of table) {
      const args = Array.isArray(row) ? row : [row];
      nodeIt(format(name, args), async () => {
        await callback(...args);
      });
    }
  };

export const describe = nodeDescribe;
export const it = Object.assign(
  (name: string, callback: () => unknown) =>
    nodeIt(name, async () => {
      await callback();
    }),
  { each },
);
export const test = it;
export const beforeEach = nodeBeforeEach;
export const afterEach = (callback: () => unknown) =>
  nodeAfterEach(async () => {
    await callback();
  });

// Each test starts with real timers and no spies left over, as vitest's config resets them.
nodeAfterEach(() => {
  vi.restoreAllMocks();
  useRealTimers();
});
