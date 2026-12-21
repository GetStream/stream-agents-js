import { NetworkMonitor } from '@stream-io/ws';

/**
 * The device's network, for every session and conversation, the ones already open included: the
 * network is the device's, not one client's. In a browser it follows the
 * `online` and `offline` events, and takes a page shown again for the app coming back.
 * `@stream-io/stream-agents-react-native` has it read `@react-native-community/netinfo` and
 * `AppState` instead. An app with another way to tell says so here:
 *
 * ```ts
 * network.setStatusReporter((report) => onConnectivityChange(report));
 * // or, as it changes
 * network.setStatus(false);
 * // the app is back in the foreground
 * network.notifyForeground();
 * ```
 *
 * A session that drops while the network is known to be gone shows `offline` and dials nothing
 * until it is back, so say it is gone only when that is known: a reachability check that a
 * firewall can fail would hold every reconnect.
 */
export const network = new NetworkMonitor();

/**
 * @internal What a session's reconnect reads: whether the device has a network, and a call when
 * it comes back or the page or app is shown again, so it dials at once rather than wait.
 */
export interface Network {
  /** Whether the device says it has no network. Never true where it cannot tell. */
  offline(): boolean;
  /**
   * Calls `wake` when the network comes back or the page or app is shown again. Returns what
   * stops it.
   */
  watch(wake: () => void): () => void;
}

/**
 * @internal The device's, as `network` has it. A watch wakes when the network goes or comes
 * back, and when the app comes back: not on a reading that changed nothing, such as the first one
 * of a network that was there all along, which would dial with no wait between.
 */
export const deviceNetwork: Network = {
  offline() {
    return network.isOffline;
  },
  watch(wake) {
    const stopStatus = followNetwork(() => wake());
    const stopForeground = network.onForeground(wake);
    return () => {
      stopStatus();
      stopForeground();
    };
  },
};

/**
 * @internal Calls `changed` with whether the device has gone offline, each time its network
 * went or came back. Returns what stops it.
 */
export function followNetwork(changed: (gone: boolean) => void): () => void {
  // What is known when it starts is where it starts from, not a change: a reporter says what it
  // knows as soon as it is listened to.
  let gone: boolean | undefined;
  const stop = network.subscribe((isOnline) => {
    const now = isOnline === false;
    if (gone !== undefined && now !== gone) {
      gone = now;
      changed(now);
    }
  });
  gone = network.isOffline;
  return stop;
}
