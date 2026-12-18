import {
  Easing,
  FadeIn,
  FadeOut,
  Keyframe,
  type LayoutAnimationFunction,
  LinearTransition,
  withSpring,
} from 'react-native-reanimated';

/** How a fold opens and closes, and what turns with it. */
export const FOLD_SPRING = { damping: 26.5, mass: 1, stiffness: 195 };

/** A part that changes size or place moves to it on the fold's spring. */
export const SETTLE = LinearTransition.springify()
  .damping(FOLD_SPRING.damping)
  .mass(FOLD_SPRING.mass)
  .stiffness(FOLD_SPRING.stiffness);

/** `SETTLE` for a part whose parent grows or shrinks with it from the bottom: its bottom edge stays put. */
export const SETTLE_FROM_BOTTOM: LayoutAnimationFunction = (values) => {
  'worklet';
  return {
    initialValues: {
      originX: values.currentOriginX,
      originY:
        values.currentOriginY + values.targetHeight - values.currentHeight,
      width: values.currentWidth,
      height: values.currentHeight,
    },
    animations: {
      originX: withSpring(values.targetOriginX, FOLD_SPRING),
      originY: withSpring(values.targetOriginY, FOLD_SPRING),
      width: withSpring(values.targetWidth, FOLD_SPRING),
      height: withSpring(values.targetHeight, FOLD_SPRING),
    },
  };
};

/** A button, or something as small, grows in from a little smaller as it shows. */
export const POP_IN = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.8 }] },
  100: {
    easing: Easing.inOut(Easing.ease),
    opacity: 1,
    transform: [{ scale: 1 }],
  },
}).duration(200);

/** And shrinks away as it goes. */
export const POP_OUT = new Keyframe({
  0: { opacity: 1, transform: [{ scale: 1 }] },
  100: {
    easing: Easing.inOut(Easing.ease),
    opacity: 0,
    transform: [{ scale: 0.8 }],
  },
}).duration(200);

/** A part that shows in place fades in. */
export const FADE_IN = FadeIn.duration(200).easing(Easing.out(Easing.ease));

/** And out. */
export const FADE_OUT = FadeOut.duration(200).easing(Easing.inOut(Easing.ease));

export const mix = (t: number, from: number, to: number) => {
  'worklet';
  return from + (to - from) * t;
};
