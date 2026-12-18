// Ported from stream-video-js@87866c1d9 packages/client/src/helpers/promise.ts (SafePromise)
export interface SafePromise<T> {
  (): Promise<T>;
  checkPending(): boolean;
}

type Fulfillment<T> =
  { status: 'resolved'; result: T } | { status: 'rejected'; error: unknown };

// Ported from stream-video-js@87866c1d9 packages/client/src/helpers/promise.ts (makeSafePromise)
/**
 * Keeps a long-lived promise that may reject from ever rejecting unhandled: the returned callback
 * builds a new promise that settles along with it.
 */
export function makeSafePromise<T>(promise: Promise<T>): SafePromise<T> {
  let isPending = true;

  const safePromise: Promise<Fulfillment<T>> = promise
    .then(
      (result) => ({ status: 'resolved' as const, result }),
      (error: unknown) => ({ status: 'rejected' as const, error }),
    )
    .finally(() => (isPending = false));

  const unwrapPromise = () =>
    safePromise.then((fulfillment) => {
      if (fulfillment.status === 'rejected') throw fulfillment.error;
      return fulfillment.result;
    });

  unwrapPromise.checkPending = () => isPending;
  return unwrapPromise;
}

export type PromiseWithResolvers<T> = {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason: unknown) => void;
  isResolved: () => boolean;
  isRejected: () => boolean;
};

// Ported from stream-video-js@87866c1d9 packages/client/src/helpers/promise.ts (promiseWithResolvers)
export const promiseWithResolvers = <T = void>(): PromiseWithResolvers<T> => {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((_resolve, _reject) => {
    resolve = _resolve;
    reject = _reject;
  });

  let isResolved = false;
  let isRejected = false;

  return {
    promise,
    resolve: (value) => {
      isResolved = true;
      resolve(value);
    },
    reject: (reason) => {
      isRejected = true;
      reject(reason);
    },
    isResolved: () => isResolved,
    isRejected: () => isRejected,
  };
};
