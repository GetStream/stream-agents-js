import {
  createContext,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, {
  type AnimatedRef,
  measure,
  runOnJS,
  runOnUI,
  useAnimatedRef,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
  withTiming,
} from 'react-native-reanimated';

import { FOLD_SPRING } from '../../internal/motion';

export type RiseFromComposer = {
  /** How much of the bottom of the list the composer and the keyboard cover. */
  readonly below: SharedValue<number>;
  readonly reduceMotion: boolean;
  /** The rows that have risen, so a row the list reuses or remounts doesn't rise again. */
  readonly risen: Set<string>;
  /** The list's view, whose bottom the composer sits `below` above. */
  readonly root: AnimatedRef<Animated.View>;
};

const RESTING = { opacity: 1, transform: [{ translateY: 0 }] };

export const RiseFromComposerContext = createContext<
  RiseFromComposer | undefined
>(undefined);

/**
 * Whether a row rises from the composer to its place as it first shows, as a question just sent
 * does: once per key, when `rises` is true then.
 */
export const useRisesFromComposer = (key: string, rises: boolean) => {
  const rise = useContext(RiseFromComposerContext);
  const latest = useRef({ rise, rises });
  latest.current = { rise, rises };
  return useMemo(() => {
    const { rise: current, rises: risesNow } = latest.current;
    return (
      !!current && risesNow && !current.reduceMotion && !current.risen.has(key)
    );
  }, [key]);
};

type RisingRowProps = {
  children: ReactNode;
  /** Whether this row rises now, as `useRisesFromComposer` says for its key. */
  rises: boolean;
  riseKey: string;
  style: StyleProp<ViewStyle>;
};

/**
 * A person's message row, which starts at the composer and rises to its place when `rises`. A
 * row the list reuses for another key keeps its view and only resets.
 */
export const RisingRow = ({
  children,
  rises,
  riseKey,
  style,
}: RisingRowProps) => {
  const rise = useContext(RiseFromComposerContext);
  const riseRef = useRef(rise);
  riseRef.current = rise;
  const ref = useAnimatedRef<Animated.View>();
  const opacity = useSharedValue(0);
  const translateY = useSharedValue(0);
  const [placed, setPlaced] = useState<string>();
  const waiting = rises && placed !== riseKey;

  useLayoutEffect(() => {
    const current = riseRef.current;
    if (!rises || !current) return;
    current.risen.add(riseKey);
    const { below, root } = current;
    runOnUI(() => {
      'worklet';
      const list = measure(root);
      const frame = measure(ref);
      translateY.value =
        list && frame
          ? list.pageY + list.height - below.value - frame.pageY
          : 0;
      translateY.value = withSpring(0, FOLD_SPRING);
      opacity.value = 0;
      opacity.value = withTiming(1, { duration: 120 });
      // Shown once the start above has reached the view. A frame for the values to be applied,
      // another so React's next commit carries them rather than the row's last ones. I don't
      // particularly like this hack or the hoops we need to jump through here, but because of
      // the row itself getting recycled on a shared value level I don't think there's anything
      // else we can immediately do.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => runOnJS(setPlaced)(riseKey)),
      );
    })();
  }, [opacity, ref, riseKey, rises, translateY]);

  const animatedStyle = useAnimatedStyle(() =>
    rises
      ? {
          opacity: opacity.value,
          transform: [{ translateY: translateY.value }],
        }
      : RESTING,
  );

  return (
    <Animated.View ref={ref} style={[style, animatedStyle]}>
      <View style={waiting ? styles.waiting : undefined}>{children}</View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({ waiting: { opacity: 0 } });
