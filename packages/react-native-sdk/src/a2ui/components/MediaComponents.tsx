import {
  I18nManager,
  Image,
  type ImageStyle,
  type ImageResizeMode,
  StyleSheet,
} from 'react-native';

import Svg, { Path } from 'react-native-svg';

import { isRecord } from '@stream-io/stream-agents/react';
import { textOf } from '@stream-io/stream-agents/react/a2ui';
import { A2UI_ICON_PATHS } from './iconPaths';
import { AudioView } from './media/AudioView';
import { VideoView } from './media/VideoView';

import type { A2UIComponentProps } from './types';

import { primitives } from '../../internal/tokens';
import { useNativeA2UIEngine } from '../surface/context';
import { useA2UITheme, usePalette } from './shared';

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

// Icons that point somewhere, which a right-to-left layout turns around.
const MIRRORED_ICONS = new Set([
  'arrowBack',
  'arrowForward',
  'help',
  'send',
  'volumeUp',
]);

// An SVG path the agent writes for an icon of its own: commands and numbers only.
const SVG_PATH = /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s+-]+$/;

const ICON_SIZE = 24;

export const Icon = ({ props }: A2UIComponentProps) => {
  const engine = useNativeA2UIEngine();
  const palette = usePalette();
  const { name } = props;
  // The app's own icon, by the name the agent gives.
  const AppIcon = typeof name === 'string' ? engine?.icons[name] : undefined;
  if (AppIcon) return <AppIcon color={palette.text} size={ICON_SIZE} />;
  const drawn =
    isRecord(name) &&
    typeof name.svgPath === 'string' &&
    SVG_PATH.test(name.svgPath)
      ? name.svgPath
      : undefined;
  // A name the catalog doesn't have shows a neutral icon rather than nothing, so the layout
  // around it holds.
  const d =
    drawn ??
    (typeof name === 'string' ? A2UI_ICON_PATHS[name] : undefined) ??
    A2UI_ICON_PATHS.help!;
  const mirrored =
    I18nManager.isRTL && typeof name === 'string' && MIRRORED_ICONS.has(name);
  return (
    <Svg
      accessibilityElementsHidden
      height={ICON_SIZE}
      importantForAccessibility="no-hide-descendants"
      viewBox="0 0 24 24"
      width={ICON_SIZE}
    >
      <Path
        d={d}
        fill={palette.text}
        {...(mirrored ? { transform: 'matrix(-1 0 0 1 24 0)' } : {})}
      />
    </Svg>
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
