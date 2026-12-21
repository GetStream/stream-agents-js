import { VERSION } from '../backend/client-info.js';
import {
  AndroidThermalState,
  AppleThermalState,
  type ClientDetails,
  type Sdk,
  SdkType,
} from '../generated/sfu/video/sfu/models/models.js';
import type { SendStatsRequest } from '../generated/sfu/video/sfu/signal_rpc/signal.js';
import type { DeviceState, MediaPlatform } from './media-platform.js';

/** Which SDK is calling, as `setSdkInfo` takes it. */
export type SdkName = 'PLAIN_JAVASCRIPT' | 'REACT' | 'REACT_NATIVE';

/** `version` split into the SFU's `Sdk`. */
const sdkOf = (type: SdkType, version: string): Sdk => {
  const [major = '0', minor = '0', patch = '0'] = version.split('.');
  return { type, major, minor, patch };
};

// Ported from stream-video-js@beec92140 packages/client/src/helpers/client-details.ts (sdkInfo)
/**
 * The SDK this client tells the SFU and the coordinator it is, in `ClientDetails`, the stats
 * and `X-Stream-Client`: this package alone, until a UI SDK says which it is.
 */
let sdkInfo: Sdk = sdkOf(SdkType.PLAIN_JAVASCRIPT, VERSION);

// Ported from stream-video-js@beec92140 packages/client/src/helpers/client-details.ts (setSdkInfo)
/**
 * Says which SDK makes the calls, and its release, for Stream's call statistics: an app never
 * calls it. `@stream-io/stream-agents-react` and `@stream-io/stream-agents-react-native` call it
 * as they load, as stream-video-js's SDKs do: React as `REACT`, React Native as `REACT_NATIVE`.
 * Without them, this package reports itself as `PLAIN_JAVASCRIPT`, with its own version.
 */
export const setSdkInfo = (info: {
  readonly type: SdkName;
  readonly version: string;
}): void => {
  sdkInfo = sdkOf(SdkType[info.type], info.version);
};

// Ported from stream-video-js@beec92140 packages/client/src/helpers/client-details.ts (getSdkInfo)
/** The SDK calling, as `setSdkInfo` last said, as the SFU's `Sdk`. */
export const getSdkInfo = (): Sdk => sdkInfo;

// Ported from stream-video-js@beec92140 packages/client/src/helpers/client-details.ts (getClientDetails)
/**
 * Who is calling, for the join request and the stats: the SDK as `setSdkInfo` said, and the
 * platform's part from `MediaPlatform.clientDetails()`, which in a browser carries the browser
 * too, rather than from what `setOSInfo` and friends stored.
 */
export const getClientDetails = async (
  platform: MediaPlatform,
): Promise<ClientDetails> => {
  const { os, device, webrtcVersion, browser } = await platform.clientDetails();
  return {
    sdk: getSdkInfo(),
    os: { name: os.name, version: os.version, architecture: os.architecture },
    ...(browser
      ? { browser: { name: browser.name, version: browser.version } }
      : {}),
    device: { name: device.name, version: device.version },
    webrtcVersion,
  };
};

// Ported from stream-video-js@87866c1d9 packages/client/src/helpers/client-details.ts (setThermalState, setPowerState, getDeviceState)
/**
 * The device state sent with the stats. stream-video-js keeps it in a module that the React
 * Native SDK writes with `setThermalState` and `setPowerState`; here it is read from
 * `MediaPlatform.deviceState()` at each report, and built the same way from the OS name.
 */
export const toSfuDeviceState = (
  osName: string | undefined,
  state: DeviceState | undefined,
): SendStatsRequest['deviceState'] => {
  if (!osName || !state) return { oneofKind: undefined };
  if (osName === 'android') {
    return {
      oneofKind: 'android',
      android: {
        thermalState:
          (state.thermalState &&
            AndroidThermalState[
              state.thermalState as keyof typeof AndroidThermalState
            ]) ||
          AndroidThermalState.UNSPECIFIED,
        isPowerSaverMode: state.isLowPowerMode,
      },
    };
  }
  if (osName.toLowerCase() === 'ios') {
    return {
      oneofKind: 'apple',
      apple: {
        thermalState:
          (state.thermalState &&
            AppleThermalState[
              state.thermalState as keyof typeof AppleThermalState
            ]) ||
          AppleThermalState.UNSPECIFIED,
        isLowPowerModeEnabled: state.isLowPowerMode,
      },
    };
  }
  return { oneofKind: undefined };
};

// Ported from stream-video-js@87866c1d9 packages/client/src/stats/utils.ts (getSdkName)
export const getSdkName = (sdk: Sdk | undefined): string =>
  sdk && sdk.type === SdkType.REACT
    ? 'stream-react'
    : sdk && sdk.type === SdkType.REACT_NATIVE
      ? 'stream-react-native'
      : 'stream-js';

// Ported from stream-video-js@87866c1d9 packages/client/src/stats/utils.ts (getSdkVersion)
export const getSdkVersion = (sdk: Sdk | undefined): string =>
  sdk ? `${sdk.major}.${sdk.minor}.${sdk.patch}` : '0.0.0-development';

// Ported from stream-video-js@beec92140 packages/client/src/coordinator/connection/client.ts (getUserAgent)
/**
 * What the coordinator receives in `X-Stream-Client`. stream-video-js's SDKs set no
 * `clientAppIdentifier`, so they send the default `sdkName` (`js`) and the bundle they run: here
 * with the release of the SDK `setSdkInfo` named, and `react-native` or `browser` by that SDK.
 */
export const coordinatorUserAgent = (): string => {
  const sdk = getSdkInfo();
  return [
    `stream-video-js-v${getSdkVersion(sdk)}`,
    `client_bundle=${sdk.type === SdkType.REACT_NATIVE ? 'react-native' : 'browser'}`,
  ].join('|');
};

// Ported from stream-video-js@beec92140 packages/client/src/stats/utils.ts (getStreamClientId)
/** What the SFU receives in `X-Stream-Client`. */
export const getStreamClientId = (sdk: Sdk | undefined): string => {
  const sdkPlatforms: Partial<Record<SdkType, string>> = {
    [SdkType.REACT]: 'react',
    [SdkType.REACT_NATIVE]: 'react-native',
  };
  const platform = (sdk && sdkPlatforms[sdk.type]) || 'js';
  return `stream-video-${platform}-v${getSdkVersion(sdk)}`;
};
