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

/**
 * The `SdkType` this client tells the SFU it is, in `ClientDetails`, the stats and the
 * `X-Stream-Client` header.
 *
 * TODO(E3): the SFU team has not decided the value for the agents React Native SDK yet.
 * `REACT_NATIVE` is what stream-video-js's React Native SDK sends; change it here, once, when
 * the SFU names the agents SDK's own.
 */
export const SDK_TYPE: SdkType = SdkType.REACT_NATIVE;

// Ported from stream-video-js@87866c1d9 packages/client/src/helpers/client-details.ts (sdkInfo)
/** This SDK, as the SFU's `Sdk`: its type and this package's release. */
export const getSdkInfo = (): Sdk => {
  const [major = '0', minor = '0', patch = '0'] = VERSION.split('.');
  return { type: SDK_TYPE, major, minor, patch };
};

// Ported from stream-video-js@87866c1d9 packages/client/src/helpers/client-details.ts (getClientDetails)
/**
 * Who is calling, for the join request and the stats: the React Native branch of
 * stream-video-js's `getClientDetails`, with the platform's part read from
 * `MediaPlatform.clientDetails()` rather than from what `setOSInfo` and friends stored.
 */
export const getClientDetails = async (
  platform: MediaPlatform,
): Promise<ClientDetails> => {
  const { os, device, webrtcVersion } = await platform.clientDetails();
  return {
    sdk: getSdkInfo(),
    os: { name: os.name, version: os.version, architecture: os.architecture },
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

// Ported from stream-video-js@87866c1d9 packages/client/src/coordinator/connection/client.ts (getUserAgent)
/**
 * What the coordinator receives in `X-Stream-Client`. stream-video-js's React Native SDK sets no
 * `clientAppIdentifier`, so it sends the default `sdkName` (`js`) and the bundle it runs.
 *
 * TODO(E3): decided along with `SDK_TYPE`.
 */
export const coordinatorUserAgent = (): string =>
  [
    `stream-video-js-v${getSdkVersion(getSdkInfo())}`,
    'client_bundle=react-native',
  ].join('|');

// Ported from stream-video-js@87866c1d9 packages/client/src/stats/utils.ts (getStreamClientId)
/** What the SFU receives in `X-Stream-Client`. */
export const getStreamClientId = (sdk: Sdk | undefined): string => {
  const sdkPlatforms: Partial<Record<SdkType, string>> = {
    [SdkType.REACT]: 'react',
    [SdkType.REACT_NATIVE]: 'react-native',
  };
  const platform = (sdk && sdkPlatforms[sdk.type]) || 'js';
  return `stream-video-${platform}-v${getSdkVersion(sdk)}`;
};
