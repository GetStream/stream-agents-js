import { createContext, useContext } from 'react';

import { type SharedValue, useSharedValue } from 'react-native-reanimated';

/**
 * How far up from the bottom of an empty conversation what shows there keeps clear: the room for a
 * floating composer and what the keyboard covers.
 */
export const EmptyLiftContext = createContext<SharedValue<number> | undefined>(
  undefined,
);

/** The bottom an empty conversation keeps clear, or none outside one. */
export const useEmptyLift = () => {
  const none = useSharedValue(0);
  return useContext(EmptyLiftContext) ?? none;
};
