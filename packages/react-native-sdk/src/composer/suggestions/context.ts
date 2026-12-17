import { createContext, useContext } from 'react';
import type { SharedValue } from 'react-native-reanimated';

/**
 * Where a starter card is, for what it shows inside to follow it. The card mounts what's inside
 * once and keeps it as it moves between the stack and the list, so it changes its look itself, on
 * the UI thread, from `progress`.
 */
export type SuggestionCardState = {
  /**
   * 0 as the card rests in the stack, 1 in the list, and between as it moves, through the open, a
   * pick and the close. Read it in a worklet, such as in `useAnimatedStyle`.
   */
  readonly progress: SharedValue<number>;
  /** How tall the inside of the card is in the stack. */
  readonly stackHeight: number;
  /** How wide the inside of the card is in the stack, once the stack has been laid out. */
  readonly stackWidth: number | undefined;
  /** How wide the inside of the card is in the list. */
  readonly listWidth: number;
};

export const SuggestionCardContext = createContext<
  SuggestionCardState | undefined
>(undefined);

/**
 * Where the starter card around it is: for what the `SuggestionContent` slot renders. Lay it out at
 * its size in the list, which the card measures for its place there, and change its look from
 * `progress` with transforms and opacity; the card clips it to `stackHeight` in the stack.
 */
export const useSuggestionCard = (): SuggestionCardState => {
  const state = useContext(SuggestionCardContext);
  if (!state) {
    throw new Error(
      'useSuggestionCard is for what the SuggestionContent slot renders, inside a starter card.',
    );
  }
  return state;
};
