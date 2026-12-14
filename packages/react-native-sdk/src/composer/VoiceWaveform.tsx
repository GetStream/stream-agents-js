import { useState } from 'react';
import { type LayoutChangeEvent, StyleSheet, View } from 'react-native';
import Animated, {
  type SharedValue,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
} from 'react-native-reanimated';

/** A bar's width and the space after it, which decide how many fit. */
const BAR_PITCH = 4;
const BAR_WIDTH = 2;
/** How tall the bars can grow. */
const HEIGHT = 24;
/** How often a new bar comes in on the right, in milliseconds. */
const SAMPLE_EVERY = 70;

export type VoiceWaveformProps = {
  /** The microphone's level, from 0 to 1, or `null` while it isn't listening: silence. */
  readonly level: SharedValue<number | null>;
  readonly color: string;
};

type BarProps = {
  readonly index: number;
  readonly color: string;
  readonly history: SharedValue<number[]>;
};

const Bar = ({ color, history, index }: BarProps) => {
  const style = useAnimatedStyle(() => ({
    height: Math.max(BAR_WIDTH, (history.value[index] ?? 0) * HEIGHT),
  }));
  return (
    <Animated.View style={[styles.bar, { backgroundColor: color }, style]} />
  );
};

/**
 * Bars that follow the microphone as the person dictates: the newest comes in on the right and
 * the older ones move left. Decorative: the buttons beside it say what is going on.
 */
export const VoiceWaveform = ({ color, level }: VoiceWaveformProps) => {
  const [count, setCount] = useState(0);
  const history = useSharedValue<number[]>([]);
  const last = useSharedValue(0);

  useFrameCallback(({ timestamp }) => {
    if (timestamp - last.value < SAMPLE_EVERY) {
      return;
    }
    last.value = timestamp;
    const next = history.value.slice(1);
    next.push(Math.min(1, Math.max(0, level.value ?? 0)));
    history.value = next;
  });

  const onLayout = ({ nativeEvent }: LayoutChangeEvent) => {
    const fits = Math.max(
      1,
      Math.floor(
        (nativeEvent.layout.width + BAR_PITCH - BAR_WIDTH) / BAR_PITCH,
      ),
    );
    if (fits !== count) {
      history.value = new Array<number>(fits).fill(0);
      setCount(fits);
    }
  };

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={onLayout}
      style={styles.waveform}
      testID="ai-composer-waveform"
    >
      {Array.from({ length: count }, (_, index) => (
        <Bar color={color} history={history} index={index} key={index} />
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  bar: { borderRadius: BAR_WIDTH / 2, width: BAR_WIDTH },
  waveform: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: BAR_PITCH - BAR_WIDTH,
    height: HEIGHT,
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
});
