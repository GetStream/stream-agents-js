import {
  type ForegroundReporter,
  network,
  type NetworkStatusReporter,
} from '@stream-io/stream-agents';
import { AppState } from 'react-native';

type NetInfoState = { readonly isConnected: boolean | null };
type NetInfo = {
  addEventListener: (listener: (state: NetInfoState) => void) => () => void;
};

let netInfo: NetInfo | undefined;

try {
  netInfo = require('@react-native-community/netinfo').default;
} catch {
  // `@react-native-community/netinfo` is not installed: a lost network shows only as the session
  // reconnecting, unless the app says where its network is with `network.setStatusReporter` or
  // `network.setStatus`. The app coming back to the foreground is still followed.
}

/**
 * Calls `shown` each time the app comes back to the foreground. A socket the device let go of
 * while the app was away is then dialled again at once, rather than once it is found quiet.
 */
export const appForeground: ForegroundReporter = (shown) => {
  let last: string | null | undefined = AppState.currentState;
  const subscription = AppState.addEventListener('change', (next) => {
    if (next === 'active' && last !== 'active') {
      shown();
    }
    last = next;
  });
  return () => subscription.remove();
};

/**
 * The device's network as NetInfo reports it, which React Native has in place of a browser's
 * `online` and `offline` events. It is offline only when NetInfo says it is not connected, never
 * on `isInternetReachable`: that is a request to a server of NetInfo's own, which a firewall can
 * fail, and a session told there is no network dials nothing until there is. A network NetInfo
 * cannot tell about is not taken for none.
 *
 * Its first reading counts: NetInfo asks the device itself. Where
 * `@react-native-community/netinfo` is not installed it reports nothing.
 *
 * `network` reads it from the moment this package loads, unless the app named a reporter of its
 * own, and again after `network.setStatusReporter(undefined)`.
 */
export const netInfoStatus: NetworkStatusReporter = (report) =>
  netInfo
    ? netInfo.addEventListener(({ isConnected }) =>
        report(isConnected !== false),
      )
    : () => undefined;

// The platform's: reporters the app names on `network`, before or after this loads, are read
// over them.
network.setPlatformReporters({
  statusReporter: netInfoStatus,
  foregroundReporter: appForeground,
});

/**
 * Calls `listener` with whether the device is online, as `network` has it (NetInfo, or what the
 * app reports instead), each time that changes, until the returned function is called: the
 * voice call's `MediaPlatform.onNetworkChange`. A network that cannot be told about counts as
 * online, as for the sessions.
 */
export const onNetworkChange = (
  listener: (online: boolean) => void,
): (() => void) => {
  let last: boolean | undefined;
  return network.subscribe((isOnline) => {
    const online = isOnline !== false;
    if (online !== last) {
      last = online;
      listener(online);
    }
  });
};
