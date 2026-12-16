/**
 * What says whether the device has a network, for a runtime with no browser to ask: React
 * Native's, which `@stream-io/stream-agents-react-native` reads from
 * `@react-native-community/netinfo` when the app has it, or an app's own. Handed to
 * `setNetworkSource`.
 *
 * A session that drops while it says there is none shows `offline` and dials nothing until it
 * says there is again, so it should say none only when it knows: a reachability check that a
 * firewall can fail would hold every reconnect.
 */
export interface NetworkSource {
  /** Whether the device has no network now. False where it cannot tell yet. */
  offline(): boolean;
  /**
   * Calls `changed` each time what `offline()` says may have changed. Returns what stops it.
   * Calling it when nothing changed is harmless: only a change is acted on.
   */
  subscribe(changed: () => void): () => void;
  /**
   * Calls `shown` each time the app comes back to the foreground, as a page shown again does in
   * a browser, so a socket the device let go of while it was away is dialled again at once.
   * Returns what stops it. Optional: without it, a socket is found gone once it goes quiet.
   */
  subscribeForeground?(shown: () => void): () => void;
}

/**
 * A browser's network: `navigator.onLine`, and its `online` and `offline` events. Where there is
 * none, as in Node, it is always online and never calls anybody.
 */
const browserNetwork: NetworkSource = {
  offline() {
    const navigator = (globalThis as { navigator?: { onLine?: unknown } })
      .navigator;
    return navigator?.onLine === false;
  },
  subscribe(changed) {
    const target = globalThis as {
      addEventListener?: (type: string, listener: () => void) => void;
      removeEventListener?: (type: string, listener: () => void) => void;
    };
    if (typeof target.addEventListener !== 'function') {
      return () => undefined;
    }
    target.addEventListener('online', changed);
    target.addEventListener('offline', changed);
    return () => {
      target.removeEventListener?.('online', changed);
      target.removeEventListener?.('offline', changed);
    };
  },
};

/** The app's own, which `setNetworkSource` names. */
let appSource: NetworkSource | undefined;

/** The platform's, which `setPlatformNetworkSource` names, read where the app named none. */
let platformSource: NetworkSource | undefined;

/** What every session and conversation reads the device's network from. */
let networkSource: NetworkSource = browserNetwork;

/** What each follower of the network does when `setNetworkSource` names another source. */
const switching = new Set<() => void>();

/**
 * Says where the device's network is read from, for every session and conversation, the ones
 * already open included: the network is the device's, not one client's. Undefined goes back to
 * the platform's: `@stream-io/stream-agents-react-native` reads
 * `@react-native-community/netinfo` when the app has it, and elsewhere it is the browser's. An
 * app with another way to tell sets its own, before or after the SDK loads. Without a
 * `subscribeForeground`, the platform's still says when the app comes back.
 *
 * ```ts
 * setNetworkSource({
 *   offline: () => !connected,
 *   subscribe: (changed) => onConnectivityChange(changed),
 * });
 * ```
 */
export function setNetworkSource(source: NetworkSource | undefined): void {
  appSource = source;
  switchNetwork();
}

/**
 * @internal The platform's network, which an SDK names for its platform: read wherever the app
 * named none with `setNetworkSource`, whichever of the two is set first.
 */
export function setPlatformNetworkSource(
  source: NetworkSource | undefined,
): void {
  platformSource = source;
  switchNetwork();
}

function switchNetwork(): void {
  networkSource = appSource ?? platformSource ?? browserNetwork;
  for (const follower of [...switching]) follower();
}

/** Calls `shown` when the app comes back: from the source read, else from the platform's. */
const subscribeForeground = (shown: () => void) =>
  (networkSource.subscribeForeground
    ? networkSource
    : platformSource
  )?.subscribeForeground?.(shown);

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
 * @internal The device's, from the source `setNetworkSource` named, else the browser's. A watch
 * wakes only when the network comes back from none, not on every call of its source, which may
 * call when nothing changed: a reconnect woken each time would dial with no wait between. It
 * also wakes when another source is named, so the reconnect reads that one.
 */
export const deviceNetwork: Network = {
  offline() {
    return networkSource.offline();
  },
  watch(wake) {
    const page = (
      globalThis as { document?: EventTarget & { visibilityState?: string } }
    ).document;
    const visible = () => {
      if (page?.visibilityState === 'visible') {
        wake();
      }
    };
    let stopForeground = subscribeForeground(wake);
    const stopFollowing = followNetwork(
      (gone) => {
        if (!gone) {
          wake();
        }
      },
      () => {
        stopForeground?.();
        stopForeground = subscribeForeground(wake);
        wake();
      },
    );
    page?.addEventListener('visibilitychange', visible);
    return () => {
      stopFollowing();
      stopForeground?.();
      page?.removeEventListener('visibilitychange', visible);
    };
  },
};

/**
 * @internal Calls `changed` with whether the device has gone offline, each time its network
 * source says it went or came back. Only a change counts: a first reading of none is not believed
 * as a change, since a router on this device can still be reached. When `setNetworkSource` names
 * another source it follows that one, and a reading of it that differs is a change; `switched`
 * is called after. Where there is nothing to read it never calls. Returns what stops it.
 */
export function followNetwork(
  changed: (gone: boolean) => void,
  switched?: () => void,
): () => void {
  let online = !networkSource.offline();
  let stop: () => void = () => undefined;
  const follow = () => {
    const source = networkSource;
    const read = () => {
      const now = !source.offline();
      if (now === online) {
        return;
      }
      online = now;
      changed(!now);
    };
    stop = source.subscribe(read);
    return read;
  };
  follow();
  const onSwitch = () => {
    stop();
    follow()();
    switched?.();
  };
  switching.add(onSwitch);
  return () => {
    switching.delete(onSwitch);
    stop();
  };
}
