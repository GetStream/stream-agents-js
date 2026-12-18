/**
 * A synchronous listener may also be an async function (TypeScript allows it for void).
 * Observe its rejection without making the next listener wait for it.
 */
export function notify(
  call: () => unknown,
  failed: (cause: unknown) => void,
): void {
  try {
    const result = call();
    if (result !== undefined) void Promise.resolve(result).catch(failed);
  } catch (cause) {
    failed(cause);
  }
}
