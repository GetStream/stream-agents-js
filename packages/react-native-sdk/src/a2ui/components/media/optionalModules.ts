// The players an app may have, found at load: expo-video or react-native-video for video,
// expo-audio or react-native-video for audio. A2UI's Video and AudioPlayer play in place with
// the one there is, and an app with none of them gets a link that opens where the device plays it.
import type React from 'react';
import type { ComponentType } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

type ExpoVideoPlayer = {
  addListener: (
    event: 'playToEnd',
    listener: () => void,
  ) => { remove: () => void };
  currentTime: number;
  pause: () => void;
  play: () => void;
};

type ExpoVideo = {
  useVideoPlayer: (source: string) => ExpoVideoPlayer;
  VideoView: ComponentType<{
    contentFit?: 'contain';
    nativeControls?: boolean;
    player: ExpoVideoPlayer;
    style?: StyleProp<ViewStyle>;
    testID?: string;
  }>;
};

type ExpoAudioPlayer = {
  pause: () => void;
  play: () => void;
  seekTo: (seconds: number) => Promise<void>;
};

type ExpoAudio = {
  setAudioModeAsync?: (mode: { playsInSilentMode: boolean }) => Promise<void>;
  useAudioPlayer: (
    source: string,
    options?: { updateInterval?: number },
  ) => ExpoAudioPlayer;
  useAudioPlayerStatus: (player: ExpoAudioPlayer) => {
    currentTime: number;
    didJustFinish: boolean;
    duration: number;
    playing: boolean;
  };
};

export type RNVideoRef = { seek: (seconds: number) => void };

type RNVideo = ComponentType<{
  audioOnly?: boolean;
  ignoreSilentSwitch?: 'ignore' | 'obey';
  onEnd?: () => void;
  onProgress?: (progress: {
    currentTime: number;
    seekableDuration: number;
  }) => void;
  paused: boolean;
  ref?: React.Ref<RNVideoRef>;
  resizeMode?: 'contain';
  source: { uri: string };
  style?: StyleProp<ViewStyle>;
  testID?: string;
}>;

export let expoVideo: ExpoVideo | undefined;

export let expoAudio: ExpoAudio | undefined;

export let rnVideo: RNVideo | undefined;

try {
  expoVideo = require('expo-video');
} catch {
  // `expo-video` is not installed.
}

try {
  expoAudio = require('expo-audio');
} catch {
  // `expo-audio` is not installed.
}

try {
  rnVideo = require('react-native-video').default;
} catch {
  // `react-native-video` is not installed.
}

export const playInSilentMode = () =>
  expoAudio
    ?.setAudioModeAsync?.({ playsInSilentMode: true })
    .catch(() => undefined) ?? Promise.resolve();
