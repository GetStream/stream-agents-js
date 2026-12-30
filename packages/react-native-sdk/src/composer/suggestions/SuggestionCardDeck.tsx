import {
  type SuggestionsViewProps as CoreSuggestionsViewProps,
  suggestionCard,
  useStableCallback,
} from '@stream-io/stream-agents/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  type LayoutChangeEvent,
  Platform,
  Pressable,
  StyleSheet,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  runOnJS,
  scrollTo,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withDecay,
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
  GREETING_GAP,
  GREETING_TOP,
  LIST_END,
  LIST_PADDING,
  type Motion,
  SIDE,
  STACK_HEIGHT,
  STACK_TOP,
  STACKED,
} from './deckLayout';
import { useEmptyStage } from './emptyStage';
import { MovingCard } from './MovingCard';

export type SuggestionCardDeckProps = CoreSuggestionsViewProps;

const SWIPE_SLOP = 8;

const SWIPE_COMMIT = 1 / 3;

const FLICK_SECONDS = 0.15;

const MIN_WAY = 80;

// Further than any side of the conversation, which clips it.
const ANYWHERE = 2000;

const FADE_OUT = { duration: 200 };

const FADE_IN = { duration: 300 };

const clamp = (value: number, low: number, high: number) => {
  'worklet';
  return Math.min(high, Math.max(low, value));
};

/**
 * The starters of an empty conversation, under its greeting: a stack of cards, the front one with
 * the next two peeking out beneath it. A tap on the stack, or a swipe up on it or anywhere around
 * it, opens the list of them all under the greeting, each card moving from its place in the stack to
 * its place in the list and growing to show all of itself. The cards follow the finger, and once
 * they are all the way open the same swipe goes on to scroll the list. Pulling down from the top of
 * the list takes them back.
 *
 * Picking a card, or its button, fades the starters out and hands on what it asks. They stay away while
 * `suggestions` is empty, as `useStarters` leaves it while the composer holds something. A lone starter is picked
 * from the stack.
 */
export const SuggestionCardDeck = ({
  onSuggestionTap,
  suggestions,
}: SuggestionCardDeckProps) => {
  const { t } = useAgentTranslation();
  const { SuggestionContent = SuggestionCardContent } = useComponentOverrides();
  const { suggestions: theme } = useAgentTheme();
  const [kept, setKept] = useState(suggestions);
  const offered = suggestions.length > 0;
  if (offered && kept !== suggestions) setKept(suggestions);
  const cards = useMemo(() => kept.map(suggestionCard), [kept]);
  const count = cards.length;
  const several = count > 1;

  const [open, setOpen] = useState(false);
  if (open && !offered) setOpen(false);
  const [coverWidth, setCoverWidth] = useState<number>();
  const [stackWidth, setStackWidth] = useState<number>();
  const [picks, setPicks] = useState(0);
  const picking = useRef(false);
  const measured = useRef<number[]>([]);

  const stage = useEmptyStage();
  const { aside, greeting, progress, scrollY, stack, stackLift } = stage;
  const lift = useEmptyLift();
  const cover = useSharedValue<Box>({ height: 0, width: 0, x: 0, y: 0 });
  const heights = useSharedValue<readonly number[]>([]);
  const shown = useSharedValue(offered ? 1 : 0);
  const dragging = useSharedValue(false);
  const dragFrom = useSharedValue(0);
  const touchedAt = useSharedValue(0);
  const coast = useSharedValue(0);
  const coasting = useSharedValue(false);
  const caught = useSharedValue(false);
  const gliding = useSharedValue(false);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const listTop = useDerivedValue(
    () => GREETING_TOP + greeting.value + GREETING_GAP + LIST_PADDING,
  );
  const stackShift = useDerivedValue(
    () => ((1 - progress.value) * (stackLift.value - lift.value)) / 2,
  );
  const contentHeight = useDerivedValue(() => {
    let end = listTop.value - GAP;
    for (let index = 0; index < count; index += 1) {
      end += (heights.value[index] ?? COMPACT_HEIGHT) + GAP;
    }
    return end + LIST_END + lift.value;
  });
  const motion = useMemo<Motion>(
    () => ({ cover, heights, listTop, progress, scrollY, stack }),
    [cover, heights, listTop, progress, scrollY, stack],
  );

  useEffect(() => {
    progress.value = withSpring(open ? 1 : 0, FOLD_SPRING, (finished) => {
      if (!finished || open) return;
      scrollTo(scrollRef, 0, 0, false);
      scrollY.value = 0;
    });
  }, [open, progress, scrollRef, scrollY]);

  useEffect(() => {
    if (!offered) cancelAnimation(coast);
    shown.value = withTiming(offered ? 1 : 0, offered ? FADE_IN : FADE_OUT);
    aside.value = withSpring(offered ? 0 : 1, FOLD_SPRING);
  }, [aside, coast, offered, picks, shown]);

  useAnimatedReaction(
    () => coast.value,
    (y, before) => {
      if (coasting.value && before !== null && y !== before) {
        scrollTo(scrollRef, 0, y, false);
      }
    },
  );

  const canOpen = !open && offered && several;
  const canClose = open && offered;
  const swipe = useMemo(() => {
    // How far the front card goes, so that it stays under the finger.
    const wayOut = () => {
      'worklet';
      return Math.max(
        MIN_WAY,
        stack.value.y +
          STACK_TOP +
          (stackLift.value - lift.value) / 2 -
          listTop.value,
      );
    };
    const settle = (velocityY: number, opening: boolean, success: boolean) => {
      'worklet';
      const speed = -velocityY / wayOut();
      const landing = progress.value + speed * FLICK_SECONDS;
      const opens = success
        ? landing > (opening ? SWIPE_COMMIT : 1 - SWIPE_COMMIT)
        : !opening;
      progress.value = withSpring(opens ? 1 : 0, {
        ...FOLD_SPRING,
        velocity: speed,
      });
      if (opens === opening) runOnJS(setOpen)(opens);
    };
    const out = Gesture.Pan()
      .enabled(canOpen)
      .withTestId('ai-suggestions-open')
      .hitSlop(ANYWHERE)
      .activeOffsetY(-SWIPE_SLOP)
      .failOffsetY(SWIPE_SLOP)
      .onBegin(({ absoluteY }) => {
        touchedAt.value = absoluteY;
      })
      // From where the finger landed: a quick swipe is well on its way by the time it is one.
      .onStart(() => {
        dragging.value = true;
        dragFrom.value =
          touchedAt.value - SWIPE_SLOP + progress.value * wayOut();
      })
      .onUpdate(({ absoluteY }) => {
        const way = wayOut();
        const moved = dragFrom.value - absoluteY;
        progress.value = clamp(moved / way, 0, 1);
        const furthest = Math.max(0, contentHeight.value - cover.value.height);
        const y = clamp(moved - way, 0, furthest);
        if (y > 0 || scrollY.value > 0) {
          scrollTo(scrollRef, 0, y, false);
          scrollY.value = y;
        }
      })
      .onFinalize(({ velocityY }, success) => {
        if (!dragging.value) return;
        dragging.value = false;
        if (scrollY.value <= 0) {
          settle(velocityY, true, success);
          return;
        }
        runOnJS(setOpen)(true);
        coasting.value = true;
        coast.value = scrollY.value;
        coast.value = withDecay(
          {
            clamp: [0, Math.max(0, contentHeight.value - cover.value.height)],
            rubberBandEffect: Platform.OS === 'ios',
            velocity: -velocityY,
          },
          () => {
            coasting.value = false;
          },
        );
      });
    // As in a bottom sheet, the list stays put while the cards are on their way, and scrolls once
    // they are all the way open.
    const back = Gesture.Pan()
      .enabled(canClose)
      .withTestId('ai-suggestions-close')
      .activeOffsetY([-SWIPE_SLOP, SWIPE_SLOP])
      .onBegin(() => {
        caught.value = coasting.value;
        gliding.value = false;
        cancelAnimation(coast);
      })
      .onStart(({ translationY }) => {
        dragFrom.value =
          translationY -
          (1 - progress.value) * wayOut() +
          Math.min(0, scrollY.value);
      })
      .onUpdate(({ translationY }) => {
        const moved = translationY - dragFrom.value;
        if (
          !dragging.value &&
          (scrollY.value > 0.5 || (progress.value === 1 && moved <= 0))
        ) {
          dragFrom.value = translationY;
          return;
        }
        progress.value = clamp(1 - moved / wayOut(), 0, 1);
        dragging.value = progress.value < 1;
        if (dragging.value) scrollTo(scrollRef, 0, 0, false);
      })
      .onFinalize(({ velocityY }, success) => {
        if (!dragging.value) return;
        dragging.value = false;
        settle(velocityY, false, success);
      });
    return { back: Gesture.Simultaneous(back, Gesture.Native()), out };
  }, [
    canClose,
    canOpen,
    caught,
    coast,
    coasting,
    contentHeight,
    cover,
    dragFrom,
    dragging,
    gliding,
    lift,
    listTop,
    progress,
    scrollRef,
    scrollY,
    stack,
    stackLift,
    touchedAt,
  ]);

  const onScroll = useAnimatedScrollHandler({
    onBeginDrag: () => {
      gliding.value = false;
    },
    onEndDrag: ({ contentOffset }) => {
      gliding.value = contentOffset.y > 1;
    },
    onScroll: ({ contentOffset }) => {
      if (dragging.value && progress.value < 1) {
        scrollTo(scrollRef, 0, 0, false);
        scrollY.value = 0;
        return;
      }
      scrollY.value = contentOffset.y;
    },
  });
  // A finger pulling down from the top closes the list rather than bouncing or stretching it.
  const bounce = useAnimatedProps(() => {
    const furthest = contentHeight.value - cover.value.height;
    const gives = gliding.value || scrollY.value > furthest / 2;
    return {
      bounces: gives,
      overScrollMode: gives ? 'auto' : 'never',
    } as const;
  });

  const onMeasure = useStableCallback((index: number, height: number) => {
    if (measured.current[index] === height) return;
    measured.current[index] = height;
    heights.value = [...measured.current];
  });
  const onCoverLayout = useStableCallback((event: LayoutChangeEvent) => {
    const { height, width } = event.nativeEvent.layout;
    cover.value = { height, width, x: 0, y: 0 };
    setCoverWidth(width);
  });
  const onStackLayout = useStableCallback((event: LayoutChangeEvent) => {
    stack.value = event.nativeEvent.layout;
    stackLift.value = lift.value;
    setStackWidth(event.nativeEvent.layout.width);
  });
  const shifted = useAnimatedStyle(() => ({
    transform: [{ translateY: stackShift.value }],
  }));
  const fade = useAnimatedStyle(() => ({ opacity: shown.value }));
  const listEnd = useAnimatedStyle(() => ({ height: contentHeight.value }));

  const handOn = useStableCallback((prompt: string, faded: boolean) => {
    picking.current = false;
    // Cut short as the starters step aside: the person wrote something of their own meanwhile.
    if (!faded) return;
    setOpen(false);
    setPicks((before) => before + 1);
    onSuggestionTap(prompt);
  });
  const pick = useStableCallback((index: number) => {
    // A touch that stops the list as it coasts isn't a tap on the card under it.
    if (picking.current || (open && caught.value)) return;
    picking.current = true;
    const { prompt } = cards[index]!;
    // The keyboard holds up a frame or more as it opens, which would swallow the fade.
    shown.value = withTiming(0, FADE_OUT, (finished) => {
      runOnJS(handOn)(prompt, finished === true);
    });
  });

  if (count === 0) return null;

  const resting = !open && offered;
  const listed = open && offered;
  const front = cards[0]!;
  return (
    <>
      <GestureDetector gesture={swipe.out}>
        <Animated.View
          accessibilityElementsHidden={!resting}
          // iOS gives the swipe only the touches the view itself takes, taps around the stack included.
          hitSlop={Platform.OS === 'ios' && canOpen ? ANYWHERE : undefined}
          importantForAccessibility={resting ? 'auto' : 'no-hide-descendants'}
          onLayout={onStackLayout}
          onResponderRelease={Keyboard.dismiss}
          onStartShouldSetResponder={() => true}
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
            onPress={() => (several ? setOpen(true) : pick(0))}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      </GestureDetector>
      <Animated.View
        accessibilityElementsHidden={!listed}
        collapsable={false}
        importantForAccessibility={listed ? 'auto' : 'no-hide-descendants'}
        needsOffscreenAlphaCompositing
        onAccessibilityEscape={() => setOpen(false)}
        onLayout={onCoverLayout}
        pointerEvents={listed ? 'auto' : 'none'}
        style={[
          StyleSheet.absoluteFill,
          fade,
          (stackWidth === undefined || coverWidth === undefined) && styles.away,
        ]}
        testID={listed ? 'ai-suggestions' : undefined}
      >
        <GestureDetector gesture={swipe.back}>
          <Animated.ScrollView
            accessibilityLabel={t('composer.suggestions.label', 'Suggestions')}
            animatedProps={bounce}
            keyboardShouldPersistTaps="handled"
            onScroll={onScroll}
            ref={scrollRef}
            scrollEnabled={listed}
            scrollEventThrottle={16}
            scrollToOverflowEnabled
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
                        onPress={listed ? pick : undefined}
                      />
                    ))
                    .reverse()}
            </Animated.View>
          </Animated.ScrollView>
        </GestureDetector>
      </Animated.View>
    </>
  );
};

const styles = StyleSheet.create({
  away: { opacity: 0 },
  stack: {
    alignSelf: 'stretch',
    height: STACK_HEIGHT,
    marginTop: GREETING_GAP,
    // Under the greeting, so that a button in it still works within the hit slop.
    zIndex: -1,
  },
});
