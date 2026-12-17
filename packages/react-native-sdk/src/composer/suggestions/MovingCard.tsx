import type { Suggestion } from '@stream-io/stream-agents/react';
import { type ComponentType, memo, useCallback, useMemo } from 'react';
import {
  type LayoutChangeEvent,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useDerivedValue,
} from 'react-native-reanimated';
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
  LIST_PADDING,
  type Motion,
  ROW,
  SIDE,
  STACK_TOP,
  STACKED,
} from './deckLayout';
import { mix } from '../../internal/motion';

const useCardSurface = () => {
  const { suggestions: theme } = useAgentTheme();
  const background = theme?.background;
  const border = theme?.border;
  const card = theme?.card;
  return useMemo(
    () => [
      styles.card,
      { backgroundColor: background, borderColor: border },
      card,
    ],
    [background, border, card],
  );
};

/**
 * A card on its way between its place in the stack and its place in the list, or above the
 * composer once picked. It widens and grows as it goes, around the `SuggestionContent` slot, which
 * follows it.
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
    onSend,
    picked,
  }: {
    readonly card: Suggestion;
    readonly Content: ComponentType<SuggestionContentProps>;
    readonly compactWidth: number | undefined;
    readonly contentWidth: number;
    readonly index: number;
    readonly motion: Motion;
    readonly onMeasure: (index: number, height: number) => void;
    readonly onPress: (index: number) => void;
    readonly onSend: ((index: number) => void) | undefined;
    readonly picked: number | undefined;
  }) => {
    const surface = useCardSurface();
    const {
      cover,
      heights,
      held,
      others,
      othersStacked,
      pickedHeight,
      pickedIndex,
      pickLift,
      pickProgress,
      progress,
      scrollY,
      stack,
    } = motion;

    const frame = useAnimatedStyle(() => {
      const p =
        othersStacked.value &&
        pickedIndex.value >= 0 &&
        pickedIndex.value !== index
          ? 0
          : progress.value;
      const q = pickProgress.value;
      const stacked = STACKED[Math.min(index, STACKED.length - 1)]!;
      const all = heights.value;
      const heightOf = (at: number) =>
        at === pickedIndex.value
          ? pickedHeight.value
          : (all[at] ?? COMPACT_HEIGHT);
      const height = heightOf(index);
      let listTop = LIST_PADDING;
      for (let before = 0; before < index; before += 1) {
        listTop += heightOf(before) + GAP;
      }
      const stackTop =
        scrollY.value + stack.value.y + held.value + STACK_TOP + stacked.drop;
      let top = mix(p, stackTop, listTop);
      let opacity = mix(p, index < STACKED.length ? stacked.opacity : 0, 1);
      if (pickedIndex.value === index) {
        top = mix(
          q,
          othersStacked.value ? stackTop : top,
          scrollY.value + cover.value.height - pickLift.value - GAP - height,
        );
      } else if (pickedIndex.value >= 0) {
        opacity *= others.value;
      }
      return {
        borderRadius: mix(p, 24, 32),
        height: mix(p, COMPACT_HEIGHT, height),
        left: mix(p, stack.value.x + SIDE + stacked.inset, SIDE),
        opacity,
        top,
        width: mix(
          p,
          stack.value.width - 2 * (SIDE + stacked.inset),
          cover.value.width - 2 * SIDE,
        ),
      };
    });
    const content = useDerivedValue(() =>
      othersStacked.value &&
      pickedIndex.value >= 0 &&
      pickedIndex.value !== index
        ? 0
        : progress.value,
    );
    const clip = useAnimatedStyle(() => ({
      borderRadius: mix(content.value, 24, 32),
    }));
    const state = useMemo<SuggestionCardState>(
      () => ({
        listWidth: contentWidth,
        progress: content,
        stackHeight: ROW,
        stackWidth: compactWidth,
      }),
      [compactWidth, content, contentWidth],
    );

    const press = useCallback(() => onPress(index), [index, onPress]);
    const sendable = onSend !== undefined && picked !== index;
    const send = useMemo(
      () => (sendable ? () => onSend?.(index) : undefined),
      [index, onSend, sendable],
    );
    const pick = picked === undefined ? press : undefined;
    const inside = useMemo(
      () => <Content card={card} index={index} onPick={pick} onSend={send} />,
      [Content, card, index, pick, send],
    );

    const layOut = useCallback(
      (event: LayoutChangeEvent) =>
        onMeasure(index, event.nativeEvent.layout.height + 2 * BORDER),
      [index, onMeasure],
    );
    const width = useMemo(() => ({ width: contentWidth }), [contentWidth]);

    const isPicked = picked === index;
    const hidden = picked !== undefined && !isPicked;
    const drillIn = Boolean(card.actionTitle) && send !== undefined;
    return (
      <Animated.View
        accessibilityElementsHidden={hidden}
        importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
        pointerEvents={hidden ? 'none' : 'auto'}
        style={[surface, styles.moving, frame]}
      >
        <Pressable
          accessibilityLabel={drillIn ? undefined : cardLabel(card)}
          accessibilityRole={picked === undefined ? 'button' : undefined}
          accessible={drillIn ? false : undefined}
          disabled={picked !== undefined}
          focusable={drillIn ? false : undefined}
          importantForAccessibility={drillIn ? 'no' : undefined}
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
    shadowColor: '#000000',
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
