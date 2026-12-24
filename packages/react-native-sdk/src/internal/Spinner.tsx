import { useEffect } from 'react';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { useReduceMotion } from './hooks/useReduceMotion';
import { LoadingIcon } from './icons/ComposerIcons';

export type SpinnerProps = {
  readonly color: string;
  readonly size?: number | undefined;
  readonly track: string;
};

export const Spinner = ({ color, size = 20, track }: SpinnerProps) => {
  const reducedMotion = useReduceMotion();
  const turn = useSharedValue(0);
  useEffect(() => {
    if (!reducedMotion) {
      turn.value = withRepeat(
        withTiming(360, { duration: 900, easing: Easing.linear }),
        -1,
      );
    }
    return () => cancelAnimation(turn);
  }, [reducedMotion, turn]);
  const style = useAnimatedStyle(() => ({
    transform: [{ rotate: `${turn.value}deg` }],
  }));
  return (
    <Animated.View style={style}>
      <LoadingIcon color={color} size={size} track={track} />
    </Animated.View>
  );
};
