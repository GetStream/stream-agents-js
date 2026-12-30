import {
  Image,
  type ImageResizeMode,
  type ImageStyle,
  StyleSheet,
} from 'react-native';
import { textOf } from '@stream-io/stream-agents/react/a2ui';
import { AudioView } from './AudioView';
import { VideoView } from './VideoView';

import type { A2UIComponentProps } from '../types';

import { primitives } from '../../../internal/tokens';
import { useNativeA2UIEngine } from '../../surface/context';
import { useA2UITheme, usePalette } from '../shared';

const IMAGE_SIZES: Record<string, ImageStyle> = {
  avatar: { borderRadius: 24, height: 48, width: 48 },
  header: { height: 200, width: '100%' },
  icon: { height: 24, width: 24 },
  largeFeature: { height: 240, width: '100%' },
  mediumFeature: { height: 160, width: '100%' },
  smallFeature: { height: 72, width: 72 },
};

const RESIZE_MODES: Record<string, ImageResizeMode> = {
  contain: 'contain',
  cover: 'cover',
  fill: 'stretch',
  none: 'center',
  scaleDown: 'contain',
};

// The address to load for a link the agent wrote, as the renderer's `mediaUrl` allows: by
// default a public web link, never one on the person's network.
const useMediaSource = (value: unknown) =>
  useNativeA2UIEngine()?.mediaSource(value);

export const ImageComponent = ({ props }: A2UIComponentProps) => {
  const theme = useA2UITheme();
  const palette = usePalette();
  const url = useMediaSource(props.url);
  if (!url) return null;
  const size = IMAGE_SIZES[textOf(props.variant)] ?? IMAGE_SIZES.mediumFeature;
  const description = textOf(props.description);
  return (
    <Image
      accessibilityIgnoresInvertColors
      accessibilityLabel={description || undefined}
      accessible={!!description}
      resizeMode={RESIZE_MODES[textOf(props.fit)] ?? 'cover'}
      source={{ uri: url }}
      style={[
        styles.image,
        { backgroundColor: palette.subtleSurface },
        size,
        theme.image,
      ]}
    />
  );
};

export const Video = ({ props }: A2UIComponentProps) => {
  const palette = usePalette();
  const url = useMediaSource(props.url);
  const poster = useMediaSource(props.posterUrl);
  if (!url) return null;
  return <VideoView palette={palette} posterUrl={poster} url={url} />;
};

export const AudioPlayer = ({ props }: A2UIComponentProps) => {
  const palette = usePalette();
  const url = useMediaSource(props.url);
  if (!url) return null;
  return (
    <AudioView
      description={textOf(props.description) || undefined}
      palette={palette}
      url={url}
    />
  );
};

const styles = StyleSheet.create({
  image: { borderRadius: primitives.radiusMd },
});
