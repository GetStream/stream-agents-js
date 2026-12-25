import type { ReactNode } from 'react';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import {
  EmptyStageContext,
  greetingPlace,
  useNewEmptyStage,
} from '../../composer/suggestions/emptyStage';
import { useEmptyLift } from '../chat-list/emptyLift';

/**
 * The greeting of an empty conversation with its starters under it. The greeting goes up as they
 * fly out into their list, scrolls with it, and is centered on its own once they step aside.
 */
export const EmptyConversation = ({
  children,
  greeting,
}: {
  readonly children: ReactNode;
  readonly greeting: ReactNode;
}) => {
  const stage = useNewEmptyStage();
  const lift = useEmptyLift();
  const move = useAnimatedStyle(() => ({
    transform: [{ translateY: greetingPlace(stage, lift.value) }],
  }));
  return (
    <EmptyStageContext.Provider value={stage}>
      <Animated.View
        onLayout={(event) => {
          stage.greeting.value = event.nativeEvent.layout.height;
        }}
        pointerEvents="box-none"
        style={move}
      >
        {greeting}
      </Animated.View>
      {children}
    </EmptyStageContext.Provider>
  );
};
