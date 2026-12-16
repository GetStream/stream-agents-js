import {
  type Suggestion,
  suggestionCard,
  type SuggestionsViewProps as CoreSuggestionsViewProps,
  useStableCallback,
} from '@stream-io/stream-agents/react';
import {
  type ComponentType,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  type LayoutChangeEvent,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import Animated, {
  runOnJS,
  scrollTo,
  type SharedValue,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { FOLD_SPRING } from '../internal/motion';
import { primitives } from '../internal/tokens';
import { useComponentOverrides } from '../session/component-factory/context';
import { useEmptyLift } from '../session/list/emptyLift';
import { useAgentTranslation } from '../i18n';
import { useAgentTheme } from '../theme';
import {
  cardLabel,
  SuggestionCardContent,
  SuggestionCardContext,
  type SuggestionCardState,
  type SuggestionContentProps,
} from './SuggestionCard';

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
const COMPACT_HEIGHT = 72;
const BORDER = 1;
const ROW = COMPACT_HEIGHT - 2 * BORDER;
const STACK_TOP = primitives.spacingSm;
const SIDE = primitives.spacingMd;
const GAP = primitives.spacingSm;
const LIST_PADDING = primitives.spacingMd;
const STACKED = [
  { drop: 0, inset: 0, opacity: 1 },
  { drop: 8, inset: 6, opacity: 0.75 },
  { drop: 16, inset: 12, opacity: 0.5 },
] as const;

type Phase = 'stack' | 'open' | 'closing';
type Box = { x: number; y: number; width: number; height: number };

const mix = (t: number, from: number, to: number) => {
  'worklet';
  return from + (to - from) * t;
};

type Motion = {
  readonly stack: SharedValue<Box>;
  readonly held: SharedValue<number>;
  readonly pickLift: SharedValue<number>;
  readonly cover: SharedValue<Box>;
  readonly heights: SharedValue<readonly number[]>;
  readonly scrollY: SharedValue<number>;
  readonly progress: SharedValue<number>;
  readonly pickProgress: SharedValue<number>;
  readonly pickedIndex: SharedValue<number>;
  readonly pickedHeight: SharedValue<number>;
  readonly others: SharedValue<number>;
  readonly othersStacked: SharedValue<boolean>;
};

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
const MovingCard = memo(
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
  stack: {
    alignSelf: 'stretch',
    height: STACK_TOP + COMPACT_HEIGHT + 20,
  },
});
