import {
  type Suggestion,
  suggestionCard,
  type SuggestionsViewProps as CoreSuggestionsViewProps,
  useStableCallback,
} from '@stream-io/stream-agents/react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type LayoutChangeEvent,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  measure,
  runOnJS,
  scrollTo,
  type SharedValue,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { FOLD_SPRING } from '../internal/motion';
import { primitives } from '../internal/tokens';
import { useEmptyLift } from '../session/list/emptyLift';
import { useAgentStrings } from '../strings';
import { useAgentTheme } from '../theme';

export type SuggestionsViewProps = CoreSuggestionsViewProps & {
  /**
   * Whether all the starters show as a list over the conversation, rather than as a stack. Pass it
   * with `onOpenChange` to close the list from outside, such as from a close button in the header.
   */
  readonly open?: boolean | undefined;
  /** Called as a tap on the stack opens the list, and as a pick from the stack opens it. */
  readonly onOpenChange?: ((open: boolean) => void) | undefined;
};

const LAND_SPRING = { ...FOLD_SPRING, energyThreshold: 1e-5 };
const COMPACT_HEIGHT = 72;
const BORDER = 1;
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
  readonly stackLift: SharedValue<number>;
  readonly cover: SharedValue<Box>;
  readonly heights: SharedValue<readonly number[]>;
  readonly scrollY: SharedValue<number>;
  readonly lift: SharedValue<number>;
  readonly progress: SharedValue<number>;
  readonly pickProgress: SharedValue<number>;
  readonly pickedIndex: SharedValue<number>;
  readonly others: SharedValue<number>;
  readonly othersStacked: SharedValue<boolean>;
};

const CompactContent = ({ card }: { readonly card: Suggestion }) => {
  const { suggestions: theme } = useAgentTheme();
  return (
    <View style={styles.compact}>
      {card.icon ? <IconTile icon={card.icon} /> : null}
      <View style={styles.text}>
        <Text
          numberOfLines={1}
          style={[styles.title, { color: theme?.title }, theme?.titleText]}
        >
          {card.title}
        </Text>
        {card.description ? (
          <Text
            numberOfLines={1}
            style={[
              styles.descriptionCompact,
              { color: theme?.description },
              theme?.descriptionText,
            ]}
          >
            {card.description}
          </Text>
        ) : null}
      </View>
    </View>
  );
};

const ExpandedContent = ({ card }: { readonly card: Suggestion }) => {
  const { suggestions: theme } = useAgentTheme();
  return (
    <>
      <View style={styles.header}>
        {card.icon ? <IconTile icon={card.icon} /> : null}
        <Text
          numberOfLines={2}
          style={[styles.title, { color: theme?.title }, theme?.titleText]}
        >
          {card.title}
        </Text>
      </View>
      {card.description ? (
        <Text
          style={[
            styles.descriptionExpanded,
            { color: theme?.description },
            theme?.descriptionText,
          ]}
        >
          {card.description}
        </Text>
      ) : null}
    </>
  );
};

const IconTile = ({ icon }: { readonly icon: Suggestion['icon'] }) => {
  const { suggestions: theme } = useAgentTheme();
  return (
    <View
      style={[
        styles.iconTile,
        { backgroundColor: theme?.iconBackground },
        theme?.iconTile,
      ]}
    >
      {icon}
    </View>
  );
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
 * composer once picked. It widens and grows as it goes, its one-line content giving way to the
 * whole of it.
 */
const MovingCard = memo(
  ({
    card,
    contentWidth,
    index,
    motion,
    onMeasure,
    onPress,
    picked,
  }: {
    readonly card: Suggestion;
    readonly contentWidth: number;
    readonly index: number;
    readonly motion: Motion;
    readonly onMeasure: (index: number, height: number) => void;
    readonly onPress: (index: number) => void;
    readonly picked: number | undefined;
  }) => {
    const surface = useCardSurface();
    const {
      cover,
      heights,
      lift,
      others,
      othersStacked,
      pickedIndex,
      pickProgress,
      progress,
      scrollY,
      stack,
      stackLift,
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
      const height = all[index] ?? COMPACT_HEIGHT;
      let listTop = LIST_PADDING;
      for (let before = 0; before < index; before += 1) {
        listTop += (all[before] ?? COMPACT_HEIGHT) + GAP;
      }
      const stackTop =
        scrollY.value +
        stack.value.y +
        (stackLift.value - lift.value) / 2 +
        STACK_TOP +
        stacked.drop;
      let top = mix(p, stackTop, listTop);
      let opacity = mix(p, index < STACKED.length ? stacked.opacity : 0, 1);
      if (pickedIndex.value === index) {
        top = mix(
          q,
          othersStacked.value ? stackTop : top,
          scrollY.value + cover.value.height - lift.value - GAP - height,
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
    const clip = useAnimatedStyle(() => ({
      borderRadius: mix(
        othersStacked.value &&
          pickedIndex.value >= 0 &&
          pickedIndex.value !== index
          ? 0
          : progress.value,
        24,
        32,
      ),
    }));
    const compact = useAnimatedStyle(() => ({
      opacity: interpolate(
        othersStacked.value &&
          pickedIndex.value >= 0 &&
          pickedIndex.value !== index
          ? 0
          : progress.value,
        [0, 0.4],
        [1, 0],
        Extrapolation.CLAMP,
      ),
    }));
    const expanded = useAnimatedStyle(() => ({
      opacity: interpolate(
        othersStacked.value &&
          pickedIndex.value >= 0 &&
          pickedIndex.value !== index
          ? 0
          : progress.value,
        [0.3, 1],
        [0, 1],
        Extrapolation.CLAMP,
      ),
    }));

    const press = useCallback(() => onPress(index), [index, onPress]);
    const layOut = useCallback(
      (event: LayoutChangeEvent) =>
        onMeasure(index, event.nativeEvent.layout.height + 2 * BORDER),
      [index, onMeasure],
    );
    const width = useMemo(() => ({ width: contentWidth }), [contentWidth]);

    const isPicked = picked === index;
    const hidden = picked !== undefined && !isPicked;
    return (
      <Animated.View
        accessibilityElementsHidden={hidden}
        importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
        style={[surface, styles.moving, frame]}
      >
        <Pressable
          accessibilityRole={picked === undefined ? 'button' : undefined}
          disabled={picked !== undefined}
          onPress={press}
          style={StyleSheet.absoluteFill}
        >
          <Animated.View style={[styles.clip, clip]}>
            <Animated.View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={[styles.compactLayer, compact]}
            >
              <CompactContent card={card} />
            </Animated.View>
            <Animated.View
              onLayout={layOut}
              style={[styles.expanded, width, expanded]}
            >
              <ExpandedContent card={card} />
            </Animated.View>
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
 * and moves its card above the composer as the others fade. Closing the list, with `open`, moves
 * them back into the stack. A lone starter is picked from the stack.
 *
 * The list covers the conversation in the composer's `backdrop`.
 */
export const SuggestionsView = ({
  onOpenChange,
  onSuggestionTap,
  open: openProp,
  suggestions,
}: SuggestionsViewProps) => {
  const strings = useAgentStrings();
  const {
    composer: { backdrop },
    suggestions: theme,
  } = useAgentTheme();
  const cards = useMemo(() => suggestions.map(suggestionCard), [suggestions]);
  const [ownOpen, setOwnOpen] = useState(false);
  const open = openProp ?? ownOpen;
  const [phase, setPhase] = useState<Phase>('stack');
  const [picked, setPicked] = useState<number>();
  const [coverWidth, setCoverWidth] = useState<number>();
  const [placed, setPlaced] = useState(false);
  const measured = useRef<number[]>([]);
  const [measuredCount, setMeasuredCount] = useState(0);

  const cover = useSharedValue<Box>({ height: 0, width: 0, x: 0, y: 0 });
  const heights = useSharedValue<readonly number[]>([]);
  const lift = useEmptyLift();
  const others = useSharedValue(1);
  const othersStacked = useSharedValue(false);
  const pickedIndex = useSharedValue(-1);
  const pickProgress = useSharedValue(0);
  const progress = useSharedValue(0);
  const scrollY = useSharedValue(0);
  const stack = useSharedValue<Box>({ height: 0, width: 0, x: 0, y: 0 });
  const stackLift = useSharedValue(0);
  const stackRef = useAnimatedRef<Animated.View>();
  const coverRef = useAnimatedRef<Animated.View>();
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const motion = useMemo<Motion>(
    () => ({
      cover,
      heights,
      lift,
      others,
      othersStacked,
      pickedIndex,
      pickProgress,
      progress,
      scrollY,
      stack,
      stackLift,
    }),
    [
      cover,
      heights,
      lift,
      others,
      othersStacked,
      pickedIndex,
      pickProgress,
      progress,
      scrollY,
      stack,
      stackLift,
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

  useAnimatedReaction(
    () => lift.value,
    (now, before) => {
      if (before === null || now === before) return;
      const box = measure(stackRef);
      const within = measure(coverRef);
      if (!box || !within) return;
      stack.value = {
        height: box.height,
        width: box.width,
        x: box.pageX - within.pageX,
        y: box.pageY - within.pageY,
      };
      stackLift.value = before;
    },
  );

  const onMeasure = useStableCallback((index: number, height: number) => {
    if (measured.current[index] === height) return;
    measured.current[index] = height;
    heights.value = [...measured.current];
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
    setPlaced(true);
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
    return { height: total + lift.value };
  });

  const several = cards.length > 1;
  const setOpen = useStableCallback((next: boolean) => {
    setOwnOpen(next);
    onOpenChange?.(next);
  });
  const handOn = useStableCallback((index: number) =>
    onSuggestionTap(cards[index]!.prompt),
  );
  const pick = useStableCallback((index: number) => {
    pickedIndex.value = index;
    others.value = withTiming(0, { duration: 150 });
    pickProgress.value = withSpring(1, LAND_SPRING, (finished) => {
      if (finished) runOnJS(handOn)(index);
    });
    setPicked(index);
    if (!open) setOpen(true);
  });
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
        ref={stackRef}
        style={[styles.stack, theme?.stack]}
        testID={resting ? 'ai-suggestions' : undefined}
      >
        <Pressable
          accessibilityHint={several ? strings.showAllSuggestions : undefined}
          accessibilityLabel={
            front.description
              ? `${front.title}, ${front.description}`
              : front.title
          }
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
        ref={coverRef}
        style={[
          StyleSheet.absoluteFill,
          (!placed || coverWidth === undefined) && styles.away,
        ]}
        testID={resting ? undefined : 'ai-suggestions'}
      >
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, backdropColor, backdropStyle]}
        />
        <Animated.ScrollView
          accessibilityLabel={strings.suggestions}
          keyboardShouldPersistTaps="handled"
          onScroll={onScroll}
          ref={scrollRef}
          scrollEnabled={phase === 'open' && picked === undefined}
          scrollEventThrottle={16}
          style={theme?.list}
        >
          <Animated.View style={listEnd} />
          {coverWidth === undefined
            ? null
            : cards
                .map((card, index) => (
                  <MovingCard
                    card={card}
                    contentWidth={coverWidth - 2 * (SIDE + BORDER)}
                    index={index}
                    key={`${index}:${card.title}`}
                    motion={motion}
                    onMeasure={onMeasure}
                    onPress={onCardPress}
                    picked={picked}
                  />
                ))
                .reverse()}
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
  compact: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: primitives.spacingMd,
    height: COMPACT_HEIGHT - 2,
    paddingHorizontal: primitives.spacingMd - 1,
  },
  compactLayer: { end: 0, position: 'absolute', start: 0, top: 0 },
  descriptionCompact: {
    fontSize: primitives.typographyFontSizeXs,
    lineHeight: primitives.typographyLineHeightTight,
  },
  descriptionExpanded: {
    fontSize: primitives.typographyFontSizeMd,
    lineHeight: primitives.typographyLineHeightNormal,
  },
  expanded: {
    gap: primitives.spacingMd,
    padding: 20,
    position: 'absolute',
    start: 0,
    top: 0,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: primitives.spacingSm,
  },
  iconTile: {
    alignItems: 'center',
    borderRadius: primitives.radiusXl,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  moving: { position: 'absolute' },
  stack: {
    alignSelf: 'stretch',
    height: STACK_TOP + COMPACT_HEIGHT + 20,
  },
  text: { flex: 1 },
  title: {
    flexShrink: 1,
    fontSize: primitives.typographyFontSizeMd,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightNormal,
  },
});
