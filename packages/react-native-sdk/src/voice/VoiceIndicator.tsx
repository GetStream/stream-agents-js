import {
  type VoiceAgentState,
  voiceIndicatorColors,
  type VoiceVisual,
} from '@stream-io/stream-agents/react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import type { SharedValue } from 'react-native-reanimated';

import { primitives } from '../internal/tokens';
import { useAgentTheme } from '../theme/context';
import { VoiceGlow } from './VoiceGlow';
import { VoiceWave } from './VoiceWave';

export type VoiceIndicatorProps = {
  /** What the agent is doing, which sets how the visual moves. */
  readonly state: VoiceAgentState;
  /** What it is doing, in words, under the visual: such as "Listening". Empty shows nothing. */
  readonly label: string;
  /** The level of whoever is talking, from 0 to 1, read once a frame on the UI thread. */
  readonly audioLevel?: SharedValue<number | null> | undefined;
  readonly visual?: VoiceVisual | undefined;
  /** The visual's colors. The theme's `voiceVisualization.colors` by default. */
  readonly colors?: readonly string[] | undefined;
  /** The visual's colors while the person talks. `DEFAULT_LISTENING_COLORS` by default. */
  readonly listeningColors?: readonly string[] | undefined;
  /** The side of the square the glow takes in the layout. 201 by default. */
  readonly size?: number | undefined;
  /** Whether the label shows. True by default. */
  readonly showStatusLabel?: boolean | undefined;
  readonly style?: ViewStyle | undefined;
};

// The glow draws about half as wide as its canvas, which reaches past the glow's own square.
const CANVAS_RATIO = 1.6;

/** The agent on a call: its glow or wave, moving with whoever talks, and what it is doing in words. */
export const VoiceIndicator = ({
  audioLevel,
  colors,
  label,
  listeningColors,
  showStatusLabel = true,
  size = 201,
  state,
  style,
  visual = 'glow',
}: VoiceIndicatorProps) => {
  const theme = useAgentTheme();
  const shown = voiceIndicatorColors(state, colors, listeningColors);
  const canvas = size * CANVAS_RATIO;
  const props = {
    audioLevel,
    state,
    style:
      visual === 'wave'
        ? styles.wave
        : { height: canvas, margin: (size - canvas) / 2, width: canvas },
    ...(shown ? { colors: [...shown] } : {}),
  };
  return (
    <View
      style={[visual === 'wave' ? styles.wide : null, styles.container, style]}
    >
      {visual === 'wave' ? <VoiceWave {...props} /> : <VoiceGlow {...props} />}
      {showStatusLabel ? (
        // The line keeps its height, so the visual does not move as it changes.
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.label, { color: theme.colors.textTertiary }]}
        >
          {label || ' '}
        </Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { alignItems: 'center', gap: 8 },
  label: { fontSize: primitives.typographyFontSizeMd, fontWeight: '600' },
  wave: { alignSelf: 'stretch', height: 160 },
  wide: { alignSelf: 'stretch' },
});
