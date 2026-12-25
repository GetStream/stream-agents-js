// The players an app may have, found at load: expo-video or react-native-video for video,
// expo-audio or react-native-video for audio. A message's videos and A2UI's Video and AudioPlayer
// play in place with the one there is, and an app with none of them gets a link that opens where
// the device plays it.
import type React from 'react';
import type { ComponentType } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

type Size = { height: number; width: number };

type ExpoVideoEvents = {
  playToEnd: () => void;
  sourceLoad: (payload: {
    availableVideoTracks: { size: Size }[];
    duration: number;
  }) => void;
  statusChange: (payload: { status: ExpoVideoStatus }) => void;
  timeUpdate: (payload: { currentTime: number }) => void;
};

type ExpoVideoStatus = 'error' | 'idle' | 'loading' | 'readyToPlay';

type ExpoVideoPlayer = {
  addListener: <Event extends keyof ExpoVideoEvents>(
    event: Event,
    listener: ExpoVideoEvents[Event],
  ) => { remove: () => void };
  currentTime: number;
  duration: number;
  /** Turned upright, unlike the size of a track. */
  generateThumbnailsAsync?: (
    times: number,
    options?: { maxHeight?: number; maxWidth?: number },
  ) => Promise<Size[]>;
  pause: () => void;
  play: () => void;
  status: ExpoVideoStatus;
  timeUpdateEventInterval: number;
  videoTrack: { size: Size } | null;
};

type ExpoVideo = {
  useVideoPlayer: (
    source: string,
    setup?: (player: ExpoVideoPlayer) => void,
  ) => ExpoVideoPlayer;
  VideoView: ComponentType<{
    contentFit?: 'contain' | 'cover';
    nativeControls?: boolean;
    onFirstFrameRender?: (() => void) | undefined;
    player: ExpoVideoPlayer;
    style?: StyleProp<ViewStyle>;
    surfaceType?: 'surfaceView' | 'textureView';
    testID?: string;
    useExoShutter?: boolean;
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
  onError?: (() => void) | undefined;
  onLoad?: (loaded: { duration: number; naturalSize?: Size }) => void;
  onProgress?: (progress: {
    currentTime: number;
    seekableDuration: number;
  }) => void;
  onReadyForDisplay?: (() => void) | undefined;
  paused: boolean;
  progressUpdateInterval?: number;
  ref?: React.Ref<RNVideoRef>;
  resizeMode?: 'contain' | 'cover';
  shutterColor?: string;
  source: { uri: string };
  style?: StyleProp<ViewStyle>;
  testID?: string;
  /** `ViewType.TEXTURE` is 0. */
  viewType?: number;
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
