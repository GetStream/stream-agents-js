import { act, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { StyleSheet, Text } from 'react-native';
import Animated, {
  useAnimatedRef,
  useSharedValue,
} from 'react-native-reanimated';

import {
  RiseFromComposerContext,
  RisingRow,
} from '../src/session/chat-list/riseFromComposer';

const Rise = ({ children }: { children: ReactNode }) => {
  const below = useSharedValue(0);
  const root = useAnimatedRef<Animated.View>();
  return (
    <Animated.View ref={root}>
      <RiseFromComposerContext.Provider
        value={{ below, reduceMotion: false, risen: new Set(), root }}
      >
        {children}
      </RiseFromComposerContext.Provider>
    </Animated.View>
  );
};

// How opaque a text shows, through every view around it, animated or not.
const opacityOf = (text: string) => {
  let opacity = 1;
  for (let node = screen.getByText(text).parent; node; node = node.parent) {
    const style = node.props.jestAnimatedStyle
      ? node.props.jestAnimatedStyle.value
      : StyleSheet.flatten(node.props.style);
    if (style && typeof style.opacity === 'number') opacity *= style.opacity;
  }
  return opacity;
};

const row = (key: string) => (
  <Rise>
    <RisingRow rises riseKey={key} style={undefined}>
      <Text>{key}</Text>
    </RisingRow>
  </Rise>
);

describe('RisingRow', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('stays hidden when the list reuses it for another question about to rise', () => {
    const { rerender } = render(row('first'));
    act(() => jest.advanceTimersByTime(1000));
    expect(opacityOf('first')).toBe(1);

    rerender(row('second'));
    expect(opacityOf('second')).toBe(0);

    act(() => jest.advanceTimersByTime(1000));
    expect(opacityOf('second')).toBe(1);
  });
});
