import { useContext } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import Svg, { Path } from 'react-native-svg';

import { A2UIEngineContext } from '@stream-io/stream-agents/react/a2ui';

import { A2UI_ICON_PATHS } from '../iconPaths';

import { primitives } from '../../../internal/tokens';

export type MediaPalette = {
  accent: string;
  onAccent: string;
  secondaryText: string;
  subtleSurface: string;
  text: string;
};

export const PlayIcon = ({
  color,
  playing,
}: {
  color: string;
  playing: boolean;
}) => (
  <Svg
    accessibilityElementsHidden
    height={24}
    importantForAccessibility="no-hide-descendants"
    viewBox="0 0 24 24"
    width={24}
  >
    <Path
      d={(playing ? A2UI_ICON_PATHS.pause : A2UI_ICON_PATHS.play)!}
      fill={color}
    />
  </Svg>
);

/** A link to media the device plays where it opens, for an app with no player. */
export const MediaLink = ({
  label,
  palette,
  url,
}: {
  label: string;
  palette: MediaPalette;
  url: string;
}) => {
  const engine = useContext(A2UIEngineContext);
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => engine?.host.open(url)}
      style={({ pressed }) => [
        linkStyles.link,
        { backgroundColor: palette.subtleSurface, opacity: pressed ? 0.7 : 1 },
      ]}
    >
      <PlayIcon color={palette.accent} playing={false} />
      <Text
        numberOfLines={2}
        style={[linkStyles.label, { color: palette.accent }]}
      >
        {label}
      </Text>
    </Pressable>
  );
};

export const linkStyles = StyleSheet.create({
  label: {
    flexShrink: 1,
    fontSize: primitives.typographyFontSizeMd,
    fontWeight: '600',
  },
  link: {
    alignItems: 'center',
    borderRadius: primitives.radiusMd,
    flexDirection: 'row',
    gap: primitives.spacingXs,
    padding: primitives.spacingSm,
  },
});
