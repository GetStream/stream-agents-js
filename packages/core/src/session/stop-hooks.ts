/** As much of a stream-chat `Channel` as the stop button of Stream Chat's composers calls. */
interface StopsAIResponse {
  stopAIResponse(): Promise<void>;
}

/**
 * Makes the channel's `stopAIResponse`, which the default stop button of Stream Chat's composers
 * calls, stop the reply through `interrupt`. What the button did before still runs after: Stream
 * Chat's own only sends `ai_indicator.stop`, which the agent does not act on, but the views that
 * follow it need it, such as a reply that stops typing itself out. Returns what gives the channel
 * back what it had, undefined for a channel that has no `stopAIResponse`.
 */
/**
 * The stop hooks sessions have put on channels, and what each found there: a hook let go of
 * while another session's was on top of it stays in that one's chain until the top one goes,
 * which then puts back what the dead one found rather than the dead one.
 */
const stopHooks = new WeakMap<
  object,
  {
    readonly before: () => Promise<void>;
    readonly setOnChannel: boolean;
    released: boolean;
  }
>();

export function interruptsOnStop(
  channel: unknown,
  interrupt: () => Promise<void>,
): (() => void) | undefined {
  if (typeof channel !== 'object' || channel === null) {
    return undefined;
  }
  // Whatever the button calls now, not only Stream Chat's own from the class: the client hands
  // every caller the same channel object, so an app may have set its own on it, or another
  // session still holding the channel its hook. Replacing either would lose it for good.
  const stoppable = channel as Partial<StopsAIResponse>;
  const before = stoppable.stopAIResponse;
  if (typeof before !== 'function') {
    return undefined;
  }
  const setOnChannel = Object.prototype.hasOwnProperty.call(
    channel,
    'stopAIResponse',
  );
  // Dropped once let go of, so a hook left in another's chain holds no session.
  let interrupting: (() => Promise<void>) | undefined = interrupt;
  const stop = async (): Promise<void> => {
    if (interrupting) {
      try {
        // Over HTTP while the socket is away, so a blip does not leave the reply running.
        await interrupting();
      } catch {
        // The router could not be told, and the button must still do what it did before
        // rather than reject.
      }
    }
    await before.call(channel);
  };
  const hook = { before, setOnChannel, released: false };
  stopHooks.set(stop, hook);
  stoppable.stopAIResponse = stop;
  return () => {
    interrupting = undefined;
    hook.released = true;
    // Let go of out of order, under another session's hook, this one only passes through.
    if (stoppable.stopAIResponse !== stop) {
      return;
    }
    // What this one found, past any hooks under it that were let go of already.
    let restored = { before, setOnChannel };
    for (
      let under = stopHooks.get(before);
      under?.released;
      under = stopHooks.get(restored.before)
    ) {
      restored = { before: under.before, setOnChannel: under.setOnChannel };
    }
    if (restored.setOnChannel) {
      stoppable.stopAIResponse = restored.before;
    } else {
      delete stoppable.stopAIResponse;
    }
  };
}
