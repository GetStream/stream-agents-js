interface PendingPromise {
  promise: Promise<unknown>;
  onContinued: () => void;
}

type TagKey = string | symbol | object;

type AsyncWrapper<T> = (
  tag: TagKey,
  cb: () => Promise<T>,
) => {
  cb: () => Promise<T>;
  onContinued: () => void;
};

const pendingPromises = new Map<TagKey, PendingPromise>();

// Ported from stream-video-js@87866c1d9 packages/client/src/helpers/concurrency.ts (withoutConcurrency)
/**
 * Runs async functions with the same tag one after another; different tags run in parallel.
 */
export const withoutConcurrency = <T>(
  tag: TagKey,
  cb: () => Promise<T>,
): Promise<T> => run(wrapWithContinuationTracking, tag, cb);

// Ported from stream-video-js@87866c1d9 packages/client/src/helpers/concurrency.ts (singleFlight)
/** Concurrent calls share the call already in flight instead of queueing another. */
export function singleFlight<P extends unknown[], T>(
  cb: (...args: P) => Promise<T>,
): (...args: P) => Promise<T> {
  let pending: Promise<T> | undefined;
  return (...args: P): Promise<T> => {
    if (pending) return pending;
    const promise = cb(...args).finally(() => {
      if (pending === promise) pending = undefined;
    });
    pending = promise;
    return promise;
  };
}

// Ported from stream-video-js@87866c1d9 packages/client/src/helpers/concurrency.ts (hasPending)
export function hasPending(tag: TagKey): boolean {
  return pendingPromises.has(tag);
}

// Ported from stream-video-js@87866c1d9 packages/client/src/helpers/concurrency.ts (settled)
export async function settled(tag: TagKey): Promise<void> {
  let pending: PendingPromise | undefined;
  while ((pending = pendingPromises.get(tag))) {
    await pending.promise;
  }
}

// Ported from stream-video-js@87866c1d9 packages/client/src/helpers/concurrency.ts (createRunner)
function run<T>(wrapper: AsyncWrapper<T>, tag: TagKey, cb: () => Promise<T>) {
  const { cb: wrapped, onContinued } = wrapper(tag, cb);
  const pending = pendingPromises.get(tag);
  pending?.onContinued();
  const promise = pending ? pending.promise.then(wrapped, wrapped) : wrapped();
  pendingPromises.set(tag, { promise, onContinued });
  return promise;
}

// Ported from stream-video-js@87866c1d9 packages/client/src/helpers/concurrency.ts (wrapWithContinuationTracking)
function wrapWithContinuationTracking<T>(tag: TagKey, cb: () => Promise<T>) {
  let hasContinuation = false;
  const wrapped = () =>
    cb().finally(() => {
      if (!hasContinuation) pendingPromises.delete(tag);
    });
  const onContinued = () => (hasContinuation = true);
  return { cb: wrapped, onContinued };
}
