import {
  type NetworkSource,
  setPlatformNetworkSource,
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
  // reconnecting, unless the app says where its network is read from with `setNetworkSource`.
  // The app coming back to the foreground is still followed.
}

/**
 * The device's network as NetInfo reports it, which React Native has in place of a browser's
 * `online` and `offline` events. It is offline only when NetInfo says it is not connected, never
 * on `isInternetReachable`: that is a request to a server of NetInfo's own, which a firewall can
 * fail, and a session told there is no network dials nothing until there is.
 *
 * It listens to NetInfo only while somebody listens to it, and tells them only when whether it
 * is connected changed: NetInfo reports every change to the connection, such as the Wi-Fi's
 * strength. Its first reading counts as one, unlike a browser's: NetInfo asks the device itself.
 */
/**
 * Calls `shown` each time the app comes back to the foreground. A socket the device let go of
 * while the app was away is then dialled again at once, rather than once it is found quiet.
 */
export const appForeground = (shown: () => void): (() => void) => {
  let last: string | null | undefined = AppState.currentState;
  const subscription = AppState.addEventListener('change', (next) => {
    if (next === 'active' && last !== 'active') {
      shown();
    }
    last = next;
  });
  return () => subscription.remove();
};

const netInfoNetwork = (source: NetInfo): NetworkSource => {
  const listeners = new Set<() => void>();
  // Null while NetInfo cannot tell, or has not said yet.
  let connected: boolean | null = null;
  let stop: (() => void) | undefined;
  return {
    subscribeForeground: appForeground,
    offline: () => connected === false,
    subscribe(changed) {
      listeners.add(changed);
      stop ??= source.addEventListener(({ isConnected }) => {
        const wasOffline = connected === false;
        connected = isConnected;
        if (wasOffline !== (connected === false)) {
          for (const listener of [...listeners]) listener();
        }
      });
      return () => {
        if (listeners.delete(changed) && listeners.size === 0) {
          stop?.();
          stop = undefined;
        }
      };
    },
  };
};

// The platform's: a source the app names with `setNetworkSource`, before or after this loads, is
// read over it.
setPlatformNetworkSource(
  netInfo
    ? netInfoNetwork(netInfo)
    : {
        offline: () => false,
        subscribe: () => () => undefined,
        subscribeForeground: appForeground,
      },
);
