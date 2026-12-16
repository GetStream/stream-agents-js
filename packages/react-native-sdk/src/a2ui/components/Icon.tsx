import { I18nManager } from 'react-native';

import Svg, { Path } from 'react-native-svg';

import { isRecord } from '@stream-io/stream-agents/react';
import { A2UI_ICON_PATHS } from './iconPaths';

import type { A2UIComponentProps } from './types';
import { useNativeA2UIEngine } from '../surface/context';
import { usePalette } from './shared';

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
