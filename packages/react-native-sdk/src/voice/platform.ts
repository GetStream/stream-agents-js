import type {
  DeviceState,
  MediaPlatform,
  PlatformDetails,
} from '@stream-io/stream-agents/voice';
import { Platform } from 'react-native';

import { onNetworkChange } from '../internal/network';
import NativeStreamAgentsAudio from '../native-specs/NativeStreamAgentsAudio';
import NativeStreamAgentsCamera from '../native-specs/NativeStreamAgentsCamera';
import { audioSessionStarted, callAudioSession } from './callAudio';
import { nativeCamera } from './camera';
import { requireWebRTC } from './webrtc';

/** The device, from `StreamAgentsAudio`, or what React Native knows where it isn't built in. */
const deviceDetails = () => {
  const native = NativeStreamAgentsAudio?.deviceDetails();
  if (native) {
    return native;
  }
  return {
    osName: Platform.OS,
    osVersion: String(Platform.Version),
    architecture: '',
    deviceName: '',
    deviceVersion: '',
  };
};

const camera = nativeCamera(NativeStreamAgentsCamera);

/**
 * React Native, for the call client behind `@stream-io/stream-agents/voice`: WebRTC from
 * `@stream-io/react-native-webrtc-audio-only` or else `@stream-io/react-native-webrtc`, the
 * network from NetInfo, the audio session and the device from `StreamAgentsAudio`, and the camera
 * the agent looks through from `StreamAgentsCamera`, where the app has it. WebRTC plays the remote
 * audio on its own, so there is no `createAudioPlayback`.
 */
export const reactNativeMediaPlatform: MediaPlatform = {
  ...(camera ? { camera } : {}),
  createPeerConnection: (configuration) => {
    const { RTCPeerConnection } = requireWebRTC().module;
    return new RTCPeerConnection(configuration);
  },
  getMicrophone: async (constraints) => {
    const { mediaDevices } = requireWebRTC().module;
    await audioSessionStarted();
    return mediaDevices.getUserMedia({ audio: constraints });
  },
  onNetworkChange,
  audioSession: callAudioSession,
  clientDetails: async (): Promise<PlatformDetails> => {
    const { isAudioOnly, webrtcVersion } = requireWebRTC();
    const device = deviceDetails();
    return {
      os: {
        name: device.osName,
        version: device.osVersion,
        architecture: device.architecture,
      },
      device: { name: device.deviceName, version: device.deviceVersion },
      webrtcVersion,
      webrtcAudioOnly: isAudioOnly,
    };
  },
  deviceState: (): DeviceState | undefined => {
    const state = NativeStreamAgentsAudio?.deviceState();
    return state
      ? {
          thermalState: state.thermalState || undefined,
          isLowPowerMode: state.isLowPowerMode,
        }
      : undefined;
  },
};
