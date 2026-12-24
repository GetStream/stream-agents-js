import React, { type ReactNode, useLayoutEffect, useMemo, useRef } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedRef,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
} from 'react-native-reanimated';

import { KeyboardAwareLegendList } from '@legendapp/list/keyboard';
import type {
  LegendListRef,
  LegendListRenderItemProps,
} from '@legendapp/list/react-native';

import { EmptyLiftContext } from './emptyLift';
import { EndContentContext } from './endContent';
import {
  type RiseFromComposer,
  RiseFromComposerContext,
} from './riseFromComposer';
import { useChatListController } from './useChatListController';
import { keyboardOverlapOf } from './useKeyboardOverlap';

import { useAIIcons } from '../../icons';
import { useBottomSafeArea } from '../../internal/hooks/useBottomSafeArea';
import { useReduceMotion } from '../../internal/hooks/useReduceMotion';
import { POP_IN, POP_OUT } from '../../internal/motion';
import { primitives } from '../../internal/tokens';
import { useAgentTranslation } from '../../i18n';
import { useAgentTheme } from '../../theme/context';

export type AIChatListProps<T> = {
  /** The key of the row to pin to the top of what is visible, such as the latest question's. */
  anchorKey: string | undefined;
  data: T[];
  getItemType: (item: T) => string;
  keyExtractor: (item: T) => string;
  renderItem: (props: LegendListRenderItemProps<T>) => ReactNode;
  /** The room for a composer floating over the bottom of the list. */
  bottomInset?: number | undefined;
  /** What shows while there are no rows, centered. */
  emptyContent?: ReactNode | undefined;
  /**
   * How far above the bottom of the screen the composer sits, such as above a tab bar: the
   * keyboard covers the list only as far as it rises past that. Defaults to the bottom safe area.
   */
  keyboardOffset?: number | undefined;
  /**
   * Loads the rows before the first one, settling once the load is over: it failed when it
   * resolves to `false` or rejects, and is asked again 3 s later. `undefined` once there are none left.
   */
  loadOlderMessages?: (() => Promise<boolean | void> | void) | undefined;
  testID?: string | undefined;
};

const LoadingOlder = () => {
  const { t } = useAgentTranslation();
  const { colors, conversation } = useAgentTheme();
  return (
    <View
      accessibilityLabel={t(
        'session.messageList.loadingOlder.accessibilityLabel',
        'Loading older messages',
      )}
      accessibilityRole="progressbar"
      accessible
      style={[styles.loadingOlder, conversation?.loadingOlder]}
    >
      <ActivityIndicator
        color={conversation?.loadingIndicator ?? colors.textTertiary}
      />
    </View>
  );
};

// How far past what is visible rows are laid out, each way. Replies run from a line to several
// screens, so a row the list reuses for another is placed by an estimate until it is measured: far
// enough out, that happens off screen even in a fast fling, rather than as rows briefly showing
// what they held before or overlapping. LegendList's default is 250.
const DRAW_DISTANCE = 1000;

const ScrollToLatestButton = ({ onPress }: { onPress: () => void }) => {
  const { t } = useAgentTranslation();
  const { colors, conversation } = useAgentTheme();
  const { ArrowDown } = useAIIcons();
  return (
    <Pressable
      accessibilityLabel={t(
        'session.messageList.scrollToLatest.accessibilityLabel',
        'Scroll to bottom',
      )}
      accessibilityRole="button"
      hitSlop={2}
      onPress={onPress}
      style={({ pressed }) => [
        styles.scrollButton,
        {
          backgroundColor:
            conversation?.scrollButtonBackground ??
            colors.backgroundCoreElevation1,
          borderColor:
            conversation?.scrollButtonBorder ?? colors.borderCoreDefault,
          opacity: pressed ? 0.7 : 1,
        },
        conversation?.scrollButton,
      ]}
    >
      <ArrowDown
        color={conversation?.scrollButtonIcon ?? colors.textPrimary}
        size={20}
      />
    </Pressable>
  );
};

/**
 * The list of a chat with an agent: virtualised on Reanimated LegendList, reusing the views of
 * rows scrolled out of sight. It pins `anchorKey`'s row to the top of what is visible, opens at the
 * end, loads older rows as the person scrolls to the start, and offers a button back to the latest
 * row when the end is out of view. What the rows are is the caller's.
 */
export const AIChatList = <T,>({
  anchorKey,
  bottomInset = 0,
  data,
  emptyContent,
  getItemType,
  keyboardOffset: keyboardOffsetProp,
  keyExtractor,
  loadOlderMessages,
  renderItem,
  testID,
}: AIChatListProps<T>) => {
  const { conversation } = useAgentTheme();
  const listRef = useRef<LegendListRef>(null);
  const isEmpty = data.length === 0;
  const {
    isEndInView,
    keyboard,
    keyboardOffset,
    listProps,
    loadsOlder,
    scrollToEnd,
    setEndContent,
  } = useChatListController({
    anchorKey,
    bottomInset,
    data,
    keyExtractor,
    listRef,
    loadOlderMessages: isEmpty ? undefined : loadOlderMessages,
  });

  const contentContainerStyle = useMemo(
    () =>
      StyleSheet.flatten([
        { paddingBottom: primitives.spacingMd },
        conversation?.content,
      ]),
    [conversation?.content],
  );
  const composerInset = useSharedValue(bottomInset);
  useLayoutEffect(() => {
    composerInset.value = bottomInset;
  }, [bottomInset, composerInset]);

  const bottomSafeArea = useBottomSafeArea();
  const offset = keyboardOffsetProp ?? bottomSafeArea;
  keyboardOffset.current = offset;

  // The button rides the keyboard, so it stays in sight above it.
  const buttonLift = useAnimatedStyle(() => ({
    transform: [{ translateY: -keyboardOverlapOf(keyboard.value, offset) }],
  }));
  // What shows while there are no rows stays centered in what the keyboard leaves of the list.
  const lift = useDerivedValue(
    () => bottomInset + keyboardOverlapOf(keyboard.value, offset),
  );
  const emptyLift = useAnimatedStyle(() => ({ paddingBottom: lift.value }));

  const rootRef = useAnimatedRef<Animated.View>();
  const reduceMotion = useReduceMotion();
  const risen = useRef(new Set<string>()).current;
  const rise = useMemo<RiseFromComposer>(
    () => ({ below: lift, reduceMotion, risen, root: rootRef }),
    [lift, reduceMotion, risen, rootRef],
  );

  return (
    <Animated.View
      ref={rootRef}
      style={[styles.container, conversation?.container]}
      testID={testID}
    >
      {/* Mounted even while there are no rows: the list follows the keyboard only from its next
          move, so one mounted while the keyboard is up would leave the first turn under it. The
          keyboard comes up over the list, which makes room for it below the latest turn: the room
          the pinned question leaves takes it first. */}
      <EndContentContext.Provider value={setEndContent}>
        <RiseFromComposerContext.Provider value={rise}>
          <KeyboardAwareLegendList
            {...listProps}
            contentContainerStyle={contentContainerStyle}
            contentInsetEndAdjustment={composerInset}
            data={data}
            drawDistance={DRAW_DISTANCE}
            getItemType={getItemType}
            initialScrollAtEnd
            keyboardOffset={offset}
            keyboardShouldPersistTaps="handled"
            keyExtractor={keyExtractor}
            ListHeaderComponent={loadsOlder ? LoadingOlder : null}
            maintainVisibleContentPosition
            recycleItems
            ref={listRef}
            renderItem={renderItem}
            {...(testID ? { testID: `${testID}-list` } : {})}
          />
        </RiseFromComposerContext.Provider>
      </EndContentContext.Provider>
      {isEmpty ? (
        <Animated.View
          pointerEvents="box-none"
          style={[styles.empty, emptyLift, conversation?.empty]}
          testID={testID && `${testID}-empty`}
        >
          <EmptyLiftContext.Provider value={lift}>
            {emptyContent}
          </EmptyLiftContext.Provider>
        </Animated.View>
      ) : null}
      {!isEndInView && !isEmpty ? (
        <Animated.View
          pointerEvents="box-none"
          style={[
            styles.scrollButtonContainer,
            { bottom: bottomInset },
            buttonLift,
          ]}
        >
          <Animated.View entering={POP_IN} exiting={POP_OUT}>
            <ScrollToLatestButton onPress={scrollToEnd} />
          </Animated.View>
        </Animated.View>
      ) : null}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  empty: {
    alignItems: 'center',
    bottom: 0,
    justifyContent: 'center',
    left: 0,
    overflow: 'hidden',
    position: 'absolute',
    right: 0,
    top: 0,
  },
  loadingOlder: { alignItems: 'center', paddingTop: primitives.spacingMd },
  scrollButton: {
    alignItems: 'center',
    borderRadius: 22,
    borderWidth: 1,
    elevation: 2,
    height: 44,
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { height: 2, width: 0 },
    shadowOpacity: 0.14,
    shadowRadius: 3,
    width: 44,
  },
  scrollButtonContainer: {
    alignItems: 'center',
    left: 0,
    position: 'absolute',
    right: 0,
  },
});
