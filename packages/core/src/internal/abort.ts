/**
 * A signal that aborts when any of `signals` does, as `AbortSignal.any`, which some runtimes the
 * package runs in, such as React Native's Hermes, do not have.
 */
export function anySignal(signals: readonly AbortSignal[]): AbortSignal {
  if (signals.length === 1) {
    return signals[0]!;
  }
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([...signals]);
  }
  const controller = new AbortController();
  for (const signal of signals) {
    if (signal.aborted) {
      controller.abort(signal.reason);
      return controller.signal;
    }
  }
  for (const signal of signals) {
    signal.addEventListener('abort', () => controller.abort(signal.reason), {
      once: true,
    });
  }
  return controller.signal;
}

/**
 * @internal A signal that aborts after `ms`, as `AbortSignal.timeout`, which some runtimes the
 * package runs in, such as React Native's Hermes, do not have. `clear` lets go of its timer once
 * what it bounds is over.
 */
export function timeoutSignal(ms: number): {
  readonly signal: AbortSignal;
  clear(): void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  (timer as { unref?: () => void }).unref?.();
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

/** Waits, or stops waiting as soon as `signal` aborts. */
export function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, Math.max(0, ms));
    signal.addEventListener('abort', done, { once: true });
  });
}

/** Waits, or rejects with the signal's reason as soon as it aborts. */
export function pause(
  ms: number,
  signal: AbortSignal | undefined,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const aborted = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', aborted);
      resolve();
    }, ms);
    signal?.addEventListener('abort', aborted, { once: true });
  });
}

export function isAbortError(error: unknown): boolean {
  return (error as { name?: unknown } | undefined)?.name === 'AbortError';
}

/** Some native runtimes expose only the aborted flag. */
function abortReason(signal: AbortSignal): unknown {
  return (
    signal.reason ??
    Object.assign(new Error('The operation was aborted'), {
      name: 'AbortError',
    })
  );
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortReason(signal);
}

/**
 * Wait for work scoped to a long-lived signal. A token provider or custom fetch may ignore
 * cancellation. Stop waiting either way, and detach listeners once the operation settles.
 */
export async function whileActive<T>(
  owner: AbortSignal,
  run: (signal: AbortSignal) => Promise<T>,
  caller?: AbortSignal,
): Promise<T> {
  throwIfAborted(owner);
  throwIfAborted(caller);
  const local = new AbortController();
  let stop!: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    stop = () => {
      const reason = abortReason(owner.aborted ? owner : (caller ?? owner));
      local.abort(reason);
      reject(reason);
    };
  });
  owner.addEventListener('abort', stop, { once: true });
  caller?.addEventListener('abort', stop, { once: true });
  try {
    return await Promise.race([cancelled, run(local.signal)]);
  } finally {
    owner.removeEventListener('abort', stop);
    caller?.removeEventListener('abort', stop);
  }
}
