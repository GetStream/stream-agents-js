import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import type { SharedValue } from 'react-native-reanimated';

import type { LegendListRef } from '@legendapp/list/react-native';

import { type KeyboardFrame, keyboardOverlapOf } from './useKeyboardOverlap';

// How far from the end still counts as at the end.
const END_SLACK = 32;

export type UseEndInViewOptions = {
  /** The room for a composer floating over the bottom of the list, which is not in view. */
  bottomInset: number;
  /** The height of the list's header, which its positions leave out. */
  headerSize: RefObject<number>;
  /** The keyboard, which covers the bottom of the list by as much as it reaches over it. */
  keyboard: SharedValue<KeyboardFrame>;
  /** How far above the bottom of the screen the list ends. */
  keyboardOffset: RefObject<number>;
  listRef: RefObject<LegendListRef | null>;
};

/**
 * Whether the end of the last row's content is in view: not the room the anchored latest turn
 * leaves under a short reply, nor the room for the floating composer, nor the room the last row
 * keeps past its content (`setEndContent`). Call `scheduleCheckEnd`
 * whenever that may have changed: a scroll, or a row changing size without one, such as an answer
 * typing out, or the keyboard moving. It checks once a frame at most.
 */
export const useEndInView = ({
  bottomInset,
  headerSize,
  keyboard,
  keyboardOffset,
  listRef,
}: UseEndInViewOptions) => {
  const [isEndInView, setIsEndInView] = useState(true);
  const bottomInsetRef = useRef(bottomInset);
  bottomInsetRef.current = bottomInset;
  // The height of the last row's content, when the row keeps more than that.
  const endContent = useRef<number | undefined>(undefined);
  const checkEnd = useCallback(() => {
    const state = listRef.current?.getState();
    const last = (state?.data.length ?? 0) - 1;
    if (!state || last < 0) return;
    const size = state.sizeAtIndex(last);
    const end =
      headerSize.current +
      state.positionAtIndex(last) +
      Math.min(size, endContent.current ?? size);
    const covered = keyboardOverlapOf(keyboard.value, keyboardOffset.current);
    const visibleEnd =
      state.scroll + state.scrollLength - bottomInsetRef.current - covered;
    setIsEndInView(end <= visibleEnd + END_SLACK);
  }, [headerSize, keyboard, keyboardOffset, listRef]);

  const checkFrame = useRef<number | undefined>(undefined);
  const scheduleCheckEnd = useCallback(() => {
    if (checkFrame.current !== undefined) return;
    checkFrame.current = requestAnimationFrame(() => {
      checkFrame.current = undefined;
      checkEnd();
    });
  }, [checkEnd]);
  useEffect(() => () => cancelAnimationFrame(checkFrame.current ?? 0), []);

  const setEndContent = useCallback(
    (height: number) => {
      endContent.current = height;
      scheduleCheckEnd();
    },
    [scheduleCheckEnd],
  );

  return { isEndInView, scheduleCheckEnd, setEndContent };
};
