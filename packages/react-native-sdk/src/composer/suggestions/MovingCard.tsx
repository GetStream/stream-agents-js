import type { Suggestion } from '@stream-io/stream-agents/react';
import { type ComponentType, memo, useCallback, useMemo } from 'react';
import {
  type LayoutChangeEvent,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { shadowColorOf } from '../../internal/shadow';
import { useAgentTheme } from '../../theme/context';
import {
  cardLabel,
  type SuggestionContentProps,
} from './SuggestionCardContent';
import { SuggestionCardContext, type SuggestionCardState } from './context';
import {
  BORDER,
  COMPACT_HEIGHT,
  GAP,
  type Motion,
  ROW,
  SIDE,
  STACK_TOP,
  STACKED,
} from './deckLayout';
import { mix } from '../../internal/motion';

const useCardSurface = () => {
  const { colors, suggestions: theme } = useAgentTheme();
  const shadowColor = shadowColorOf(colors);
  const background = theme?.background;
  const border = theme?.border;
  const card = theme?.card;
  return useMemo(
    () => [
      styles.card,
      { backgroundColor: background, borderColor: border, shadowColor },
      card,
    ],
    [background, border, card, shadowColor],
  );
};

/**
 * A card on its way between its place in the stack and its place in the list. It widens and grows
 * as it goes, around the `SuggestionContent` slot, which follows it.
 */
export const MovingCard = memo(
  ({
    card,
    Content,
    compactWidth,
    contentWidth,
    index,
    motion,
    onMeasure,
    onPress,
  }: {
    readonly card: Suggestion;
    readonly Content: ComponentType<SuggestionContentProps>;
    readonly compactWidth: number | undefined;
    readonly contentWidth: number;
    readonly index: number;
    readonly motion: Motion;
    readonly onMeasure: (index: number, height: number) => void;
    readonly onPress: ((index: number) => void) | undefined;
  }) => {
    const surface = useCardSurface();
    const { cover, heights, listTop, progress, scrollY, stack } = motion;

    const frame = useAnimatedStyle(() => {
      const p = progress.value;
      const stacked = STACKED[Math.min(index, STACKED.length - 1)]!;
      const all = heights.value;
      let top = listTop.value;
      for (let before = 0; before < index; before += 1) {
        top += (all[before] ?? COMPACT_HEIGHT) + GAP;
      }
      return {
        borderRadius: mix(p, 24, 32),
        height: mix(p, COMPACT_HEIGHT, all[index] ?? COMPACT_HEIGHT),
        left: mix(p, stack.value.x + SIDE + stacked.inset, SIDE),
        opacity: mix(p, index < STACKED.length ? stacked.opacity : 0, 1),
        top: mix(
          p,
          scrollY.value + stack.value.y + STACK_TOP + stacked.drop,
          top,
        ),
        width: mix(
          p,
          stack.value.width - 2 * (SIDE + stacked.inset),
          cover.value.width - 2 * SIDE,
        ),
      };
    });
    const clip = useAnimatedStyle(() => ({
      borderRadius: mix(progress.value, 24, 32),
    }));
    const state = useMemo<SuggestionCardState>(
      () => ({
        listWidth: contentWidth,
        progress,
        stackHeight: ROW,
        stackWidth: compactWidth,
      }),
      [compactWidth, contentWidth, progress],
    );

    const press = useMemo(
      () => (onPress ? () => onPress(index) : undefined),
      [index, onPress],
    );
    const inside = useMemo(
      () => <Content card={card} index={index} onPick={press} />,
      [Content, card, index, press],
    );

    const layOut = useCallback(
      (event: LayoutChangeEvent) =>
        onMeasure(index, event.nativeEvent.layout.height + 2 * BORDER),
      [index, onMeasure],
    );
    const width = useMemo(() => ({ width: contentWidth }), [contentWidth]);

    return (
      <Animated.View style={[surface, styles.moving, frame]}>
        <Pressable
          accessibilityLabel={cardLabel(card)}
          accessibilityRole="button"
          disabled={!press}
          onPress={press}
          style={StyleSheet.absoluteFill}
        >
          <Animated.View style={[styles.clip, clip]}>
            <View onLayout={layOut} style={[styles.content, width]}>
              <SuggestionCardContext.Provider value={state}>
                {inside}
              </SuggestionCardContext.Provider>
            </View>
          </Animated.View>
        </Pressable>
      </Animated.View>
    );
  },
);
MovingCard.displayName = 'MovingCard';

const styles = StyleSheet.create({
  card: {
    borderWidth: BORDER,
    elevation: 2,
    shadowOffset: { height: 2, width: 0 },
    shadowOpacity: 0.14,
    shadowRadius: 3,
  },
  clip: {
    bottom: 0,
    end: 0,
    overflow: 'hidden',
    position: 'absolute',
    start: 0,
    top: 0,
  },
  content: { position: 'absolute', start: 0, top: 0 },
  moving: { position: 'absolute' },
});
