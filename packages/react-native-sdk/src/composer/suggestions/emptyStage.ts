import { createContext, useContext, useMemo } from 'react';
import { type SharedValue, useSharedValue } from 'react-native-reanimated';

import { mix } from '../../internal/motion';
import { type Box, GREETING_GAP, GREETING_TOP } from './deckLayout';

/** What the greeting of an empty conversation and the starters under it move by, together. */
export type EmptyStage = {
  /** 0 with the starters in their stack, 1 with them in the list, under the greeting. */
  readonly progress: SharedValue<number>;
  /** How far the list is scrolled. */
  readonly scrollY: SharedValue<number>;
  /** 1 once the starters have stepped aside, which centers the greeting without them. */
  readonly aside: SharedValue<number>;
  /** Where the stack is laid out, and the bottom the conversation kept clear as it was. */
  readonly stack: SharedValue<Box>;
  readonly stackLift: SharedValue<number>;
  /** How tall the greeting over the stack is, 0 without one. */
  readonly greeting: SharedValue<number>;
};

/** How far the greeting's place is from where it is laid out, over the stack. */
export const greetingPlace = (stage: EmptyStage, lift: number) => {
  'worklet';
  const { height, y } = stage.stack.value;
  const top =
    y -
    GREETING_GAP -
    stage.greeting.value +
    (stage.stackLift.value - lift) / 2;
  return mix(
    stage.progress.value,
    (stage.aside.value * (height + GREETING_GAP)) / 2,
    GREETING_TOP - top - stage.scrollY.value,
  );
};

export const EmptyStageContext = createContext<EmptyStage | undefined>(
  undefined,
);

export const useNewEmptyStage = (): EmptyStage => {
  const progress = useSharedValue(0);
  const scrollY = useSharedValue(0);
  const aside = useSharedValue(0);
  const stack = useSharedValue<Box>({ height: 0, width: 0, x: 0, y: 0 });
  const stackLift = useSharedValue(0);
  const greeting = useSharedValue(0);
  return useMemo(
    () => ({ aside, greeting, progress, scrollY, stack, stackLift }),
    [aside, greeting, progress, scrollY, stack, stackLift],
  );
};

/** The stage of the empty conversation around it, or one of its own outside one. */
export const useEmptyStage = (): EmptyStage => {
  const own = useNewEmptyStage();
  return useContext(EmptyStageContext) ?? own;
};
