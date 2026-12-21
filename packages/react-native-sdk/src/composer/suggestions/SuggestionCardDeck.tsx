import {
  type SuggestionsViewProps as CoreSuggestionsViewProps,
  suggestionCard,
  useStableCallback,
} from '@stream-io/stream-agents/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type LayoutChangeEvent, Pressable, StyleSheet } from 'react-native';
import Animated, {
  runOnJS,
  scrollTo,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { FOLD_SPRING } from '../../internal/motion';
import { useComponentOverrides } from '../../session/component-factory/context';
import { useEmptyLift } from '../../session/chat-list/emptyLift';
import { useAgentTranslation } from '../../i18n/index';
import { useAgentTheme } from '../../theme/context';
import { cardLabel, SuggestionCardContent } from './SuggestionCardContent';
import {
  BORDER,
  type Box,
  COMPACT_HEIGHT,
  GAP,
  LIST_PADDING,
  type Motion,
  SIDE,
  STACK_TOP,
  STACKED,
} from './deckLayout';
import { MovingCard } from './MovingCard';

export type SuggestionCardDeckProps = CoreSuggestionsViewProps & {
  /**
   * Whether all the starters show as a list over the conversation, rather than as a stack. Pass it
   * with `onExpandedChange` to close the list from outside, such as from a close button in the header.
   */
  readonly isExpanded?: boolean | undefined;
  /** Called as a tap on the stack opens the list, and as a pick from the stack opens it. */
  readonly onExpandedChange?: ((expanded: boolean) => void) | undefined;
  /** Asks a card's prompt when its `actionTitle` button is tapped. Cards show no button without it. */
  readonly onSuggestionSend?: ((prompt: string) => void) | undefined;
};

const LAND_SPRING = { ...FOLD_SPRING, energyThreshold: 1e-5 };

type Phase = 'stack' | 'open' | 'closing';

/**
 * The starters of an empty conversation, under its greeting: a stack of cards, the front one with
 * the next two peeking out beneath it. A tap on the stack opens the list of them all over the
 * conversation, each card moving from its place in the stack to its place in the list and growing
 * to show all of itself, and the list scrolls under the composer. Picking one hands on what it asks
 * and moves its card above the composer as the others fade. Closing the list, with `isExpanded`, moves
 * them back into the stack. A lone starter is picked from the stack.
 *
 * The list covers the conversation in the composer's `backdrop`.
 */
export const SuggestionCardDeck = ({
  isExpanded,
  onExpandedChange,
  onSuggestionSend,
  onSuggestionTap,
  suggestions,
}: SuggestionCardDeckProps) => {
  const { t } = useAgentTranslation();
  const { SuggestionContent = SuggestionCardContent } = useComponentOverrides();
  const {
    composer: { backdrop },
    suggestions: theme,
  } = useAgentTheme();
  const cards = useMemo(() => suggestions.map(suggestionCard), [suggestions]);
  const [ownOpen, setOwnOpen] = useState(false);
  const open = isExpanded ?? ownOpen;
  const [phase, setPhase] = useState<Phase>('stack');
  const [picked, setPicked] = useState<number>();
  const [coverWidth, setCoverWidth] = useState<number>();
  const [stackWidth, setStackWidth] = useState<number>();
  const measured = useRef<number[]>([]);
  const [measuredCount, setMeasuredCount] = useState(0);

  const cover = useSharedValue<Box>({ height: 0, width: 0, x: 0, y: 0 });
  const heights = useSharedValue<readonly number[]>([]);
  const lift = useEmptyLift();
  const others = useSharedValue(1);
  const othersStacked = useSharedValue(false);
  const pickedIndex = useSharedValue(-1);
  const pickedHeight = useSharedValue(0);
  const pickProgress = useSharedValue(0);
  const progress = useSharedValue(0);
  const scrollY = useSharedValue(0);
  const stack = useSharedValue<Box>({ height: 0, width: 0, x: 0, y: 0 });
  const stackLift = useSharedValue(0);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const stackShift = useDerivedValue(
    () => ((1 - progress.value) * (stackLift.value - lift.value)) / 2,
  );
  const held = useDerivedValue(() =>
    othersStacked.value && pickedIndex.value >= 0
      ? (progress.value * (stackLift.value - lift.value)) / 2
      : 0,
  );
  const pickLift = useDerivedValue(() =>
    pickedIndex.value >= 0 ? lift.value + stackShift.value : 0,
  );
  const listLift = useDerivedValue(() =>
    progress.value > 0 || pickedIndex.value >= 0 ? lift.value : 0,
  );
  const shifted = useAnimatedStyle(() => ({
    transform: [{ translateY: stackShift.value }],
  }));
  const motion = useMemo<Motion>(
    () => ({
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
    }),
    [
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
    ],
  );
  const ready =
    coverWidth !== undefined &&
    measuredCount >= cards.length &&
    cards.length > 0;

  const settle = useCallback(() => {
    setPhase((current) => (current === 'closing' ? 'stack' : current));
    setPicked(undefined);
  }, []);

  useEffect(() => {
    if (open) {
      setPhase('open');
      return;
    }
    setOwnOpen(false);
    setPhase((current) => (current === 'stack' ? current : 'closing'));
  }, [open]);

  useEffect(() => {
    if (phase === 'open' && ready) {
      progress.value = withSpring(1, FOLD_SPRING);
      if (picked === undefined) {
        pickedIndex.value = -1;
        othersStacked.value = false;
        others.value = 1;
      }
    }
    if (phase === 'closing') {
      if (pickedIndex.value >= 0) {
        othersStacked.value = true;
        others.value = withTiming(1, { duration: 300 });
      }
      pickProgress.value = withSpring(0, FOLD_SPRING);
      progress.value = withSpring(0, FOLD_SPRING, (finished) => {
        if (!finished) return;
        pickedIndex.value = -1;
        othersStacked.value = false;
        scrollTo(scrollRef, 0, 0, false);
        scrollY.value = 0;
        runOnJS(settle)();
      });
    }
  }, [
    others,
    othersStacked,
    phase,
    picked,
    pickProgress,
    pickedIndex,
    progress,
    ready,
    scrollRef,
    scrollY,
    settle,
  ]);

  const onMeasure = useStableCallback((index: number, height: number) => {
    if (measured.current[index] === height) return;
    measured.current[index] = height;
    heights.value = [...measured.current];
    if (index === pickedIndex.value) {
      pickedHeight.value = withSpring(height, LAND_SPRING);
    }
    const done = measured.current.filter((each) => each !== undefined).length;
    if (done >= cards.length) setMeasuredCount(done);
  });

  const onCoverLayout = useStableCallback((event: LayoutChangeEvent) => {
    const { height, width } = event.nativeEvent.layout;
    cover.value = { height, width, x: 0, y: 0 };
    if (width !== coverWidth) {
      measured.current = [];
      setMeasuredCount(0);
      setCoverWidth(width);
    }
  });
  const onStackLayout = useStableCallback((event: LayoutChangeEvent) => {
    stack.value = event.nativeEvent.layout;
    stackLift.value = lift.value;
    setStackWidth(event.nativeEvent.layout.width);
  });

  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });
  const backdropStyle = useAnimatedStyle(() => ({ opacity: progress.value }));
  const backdropColor = useMemo(
    () => ({ backgroundColor: backdrop }),
    [backdrop],
  );
  const count = cards.length;
  const listEnd = useAnimatedStyle(() => {
    let total = LIST_PADDING * 2 - GAP;
    for (let index = 0; index < count; index += 1) {
      total += (heights.value[index] ?? COMPACT_HEIGHT) + GAP;
    }
    return { height: total + listLift.value };
  });

  const several = cards.length > 1;
  const setOpen = useStableCallback((next: boolean) => {
    setOwnOpen(next);
    onExpandedChange?.(next);
  });
  const handOn = useStableCallback((index: number) =>
    onSuggestionTap(cards[index]!.prompt),
  );
  const pick = useStableCallback((index: number) => {
    pickedHeight.value = heights.value[index] ?? COMPACT_HEIGHT;
    pickedIndex.value = index;
    others.value = withTiming(0, { duration: 150 });
    pickProgress.value = withSpring(1, LAND_SPRING, (finished) => {
      if (finished) runOnJS(handOn)(index);
    });
    setPicked(index);
    if (!open) setOpen(true);
  });
  const sendCard = useStableCallback((index: number) =>
    onSuggestionSend?.(cards[index]!.prompt),
  );
  const onSend = onSuggestionSend ? sendCard : undefined;
  const onStackPress = useStableCallback(() =>
    several ? setOpen(true) : pick(0),
  );
  const onCardPress = useStableCallback((index: number) =>
    phase === 'stack' ? onStackPress() : pick(index),
  );

  if (cards.length === 0) return null;

  const resting = phase === 'stack';
  const front = cards[0]!;
  return (
    <>
      <Animated.View
        accessibilityElementsHidden={!resting}
        importantForAccessibility={resting ? 'auto' : 'no-hide-descendants'}
        onLayout={onStackLayout}
        pointerEvents={resting ? 'auto' : 'none'}
        style={[styles.stack, theme?.stack]}
        testID={resting ? 'ai-suggestions' : undefined}
      >
        <Pressable
          accessibilityHint={
            several
              ? t(
                  'composer.suggestions.showAll.description',
                  'Shows all the suggestions',
                )
              : undefined
          }
          accessibilityLabel={cardLabel(front)}
          accessibilityRole="button"
          onPress={onStackPress}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
      <Animated.View
        accessibilityElementsHidden={resting}
        importantForAccessibility={resting ? 'no-hide-descendants' : 'auto'}
        onLayout={onCoverLayout}
        pointerEvents={
          phase === 'open' && picked === undefined ? 'auto' : 'none'
        }
        style={[
          StyleSheet.absoluteFill,
          (stackWidth === undefined || coverWidth === undefined) && styles.away,
        ]}
        testID={resting ? undefined : 'ai-suggestions'}
      >
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, backdropColor, backdropStyle]}
        />
        <Animated.ScrollView
          accessibilityLabel={t('composer.suggestions.label', 'Suggestions')}
          keyboardShouldPersistTaps="handled"
          onScroll={onScroll}
          ref={scrollRef}
          scrollEnabled={phase === 'open' && picked === undefined}
          scrollEventThrottle={16}
          style={theme?.list}
        >
          <Animated.View style={listEnd} />
          <Animated.View
            pointerEvents="box-none"
            style={[StyleSheet.absoluteFill, shifted]}
          >
            {coverWidth === undefined
              ? null
              : cards
                  .map((card, index) => (
                    <MovingCard
                      Content={SuggestionContent}
                      card={card}
                      compactWidth={
                        stackWidth === undefined
                          ? undefined
                          : stackWidth -
                            2 *
                              (SIDE +
                                STACKED[Math.min(index, STACKED.length - 1)]!
                                  .inset +
                                BORDER)
                      }
                      contentWidth={coverWidth - 2 * (SIDE + BORDER)}
                      index={index}
                      key={card.id ?? `${index}:${card.title}`}
                      motion={motion}
                      onMeasure={onMeasure}
                      onPress={onCardPress}
                      onSend={onSend}
                      picked={picked}
                    />
                  ))
                  .reverse()}
          </Animated.View>
        </Animated.ScrollView>
      </Animated.View>
    </>
  );
};

const styles = StyleSheet.create({
  away: { opacity: 0 },
  stack: {
    alignSelf: 'stretch',
    height: STACK_TOP + COMPACT_HEIGHT + 20,
  },
});
