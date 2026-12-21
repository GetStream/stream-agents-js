import { useStableCallback } from '@stream-io/stream-agents/react';
import {
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import {
  FAN_MS,
  FAN_STAGGER_MS,
  SCROLL_COMMIT,
  SCROLL_FLY_DISTANCE,
  SCROLL_FOLLOW_MS,
  SCROLL_IDLE_MS,
  SCROLL_NOTCH_IDLE_MS,
} from './motion.js';

/** Which way a scroll is taking the cards: out of the stack into the list, or back. */
export type FlyOutScrub = 'opening' | 'closing';

/** Where a scrub came to rest: the list or the stack, reached (`open`, `close`) or gone back to. */
export type FlyOutLanding = 'open' | 'close' | 'stack' | 'list';

type Run = {
  mode: FlyOutScrub;
  /** The whole fly-out, in ms: the last card's delay and its rise. */
  total: number;
  /** Where the cards are drawn, in ms into the fly-out. */
  shown: number;
  /** Where the scroll has taken it, or, once let go, where it is playing to. */
  target: number;
  /** Whether a scroll is still under way. */
  held: boolean;
  /** The group's height with the cards stacked, and with them all in the list. */
  from: number;
  to: number | undefined;
  frame: number | undefined;
  last: number | undefined;
};

type Gesture = {
  mode: 'open' | 'close' | 'scrub' | 'none';
  moved: number;
  /** How many wheel events it took: one, alone, is a single notch of a mouse wheel. */
  events: number;
};

type Options = {
  /** Whether a scroll works the cards: the deck opens down and has two cards or more. */
  enabled: boolean;
  /** Whether the list is open, and not on its way there. */
  open: boolean;
  /** Whether the cards sit on their stack, and the stack's height can be measured. */
  stacked: boolean;
  count: number;
  reducedMotion: boolean;
  /** The group, whose height and `--str-agents__fan-t` a scrub sets. */
  root: RefObject<HTMLDivElement | null>;
  /** Called as a scrub comes to rest, and, under reduced motion, as a scroll goes far enough. */
  onLand: (landing: FlyOutLanding) => void;
};

// The group's height eases in and out, so the greeting above sets off and comes to rest gently.
const easeInOut = (x: number) => x * x * (3 - 2 * x);

const scrollerOf = (element: HTMLElement) =>
  element.closest<HTMLElement>('.str-agents__message-list__scroller') ??
  element;

/**
 * Opening down, a scroll works the cards as Figma has it: scrolling on flies them out of the stack
 * into the list, and scrolling back up at the top of the conversation flies them back, the cards
 * following the scroll as it goes. Let go, a scroll on plays on into the list, however short; one
 * back plays on to the stack past a third of the way, and short of it back into the list. A single
 * notch of a mouse wheel, a few pixels in one event, goes all the way either way. It is the fly-out of a press on the stack, held still at
 * the moment the scroll has reached (`--str-agents__fan-t`), while the group's height goes from the
 * stack's to the list's, so the greeting above glides rather than jumps. Under reduced motion a
 * scroll on opens the list at once, and one back a third of the way, or a notch, closes it.
 */
export const useScrollFlyOut = ({
  enabled,
  open,
  stacked,
  count,
  reducedMotion,
  root,
  onLand,
}: Options) => {
  const [scrub, setScrub] = useState<FlyOutScrub>();
  const run = useRef<Run | undefined>(undefined);
  const gesture = useRef<Gesture | undefined>(undefined);
  const stackHeight = useRef<number | undefined>(undefined);
  const live = useRef({ open, count, reducedMotion });
  live.current = { open, count, reducedMotion };
  const land = useStableCallback(onLand);

  // The stack's height, for a scrub back to it, whenever the cards sit on it.
  useLayoutEffect(() => {
    if (stacked && !scrub && root.current) {
      stackHeight.current = root.current.offsetHeight;
    }
  });

  const draw = useStableCallback((current: Run) => {
    const element = root.current;
    if (!element) {
      return;
    }
    element.style.setProperty('--str-agents__fan-t', `${current.shown}ms`);
    if (current.to !== undefined) {
      const share = easeInOut(current.shown / current.total);
      element.style.height = `${current.from + (current.to - current.from) * share}px`;
    }
  });

  // As a scrub starts the list is laid out, opening or not: the group's height with every card in
  // it is measured then, before it is drawn where the scroll is. As it ends, the group is let be.
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) {
      return;
    }
    const current = run.current;
    if (scrub && current && current.to === undefined) {
      current.to = element.offsetHeight;
      draw(current);
    }
    if (!scrub) {
      element.style.removeProperty('--str-agents__fan-t');
      element.style.height = '';
    }
  }, [draw, root, scrub]);

  const finish = (landing: FlyOutLanding) => {
    const current = run.current;
    if (current?.frame !== undefined) {
      cancelAnimationFrame(current.frame);
    }
    run.current = undefined;
    // What is left of the scroll goes to the conversation.
    if (gesture.current) {
      gesture.current.mode = 'none';
    }
    setScrub(undefined);
    land(landing);
  };

  const step = useStableCallback((now: number) => {
    const current = run.current;
    if (!current) {
      return;
    }
    current.frame = undefined;
    const elapsed =
      current.last === undefined ? 16 : Math.min(64, now - current.last);
    current.last = now;
    const gap = current.target - current.shown;
    if (current.held) {
      // Under the scroll: the cards catch up with it, a notch of the wheel as smoothly as a swipe.
      current.shown += gap * (1 - Math.exp(-elapsed / SCROLL_FOLLOW_MS));
    } else {
      // Let go: the fly-out plays on, or back, at the pace of a press on the stack.
      current.shown += Math.sign(gap) * Math.min(Math.abs(gap), elapsed);
    }
    if (Math.abs(current.target - current.shown) < 0.5) {
      current.shown = current.target;
    }
    draw(current);
    const end = current.mode === 'opening' ? current.total : 0;
    if (current.shown === end) {
      finish(current.mode === 'opening' ? 'open' : 'close');
      return;
    }
    if (!current.held && current.shown === current.target) {
      finish(current.mode === 'opening' ? 'stack' : 'list');
      return;
    }
    current.frame = requestAnimationFrame(step);
  });

  const play = (current: Run) => {
    if (current.frame === undefined) {
      current.last = undefined;
      current.frame = requestAnimationFrame(step);
    }
  };

  const letGo = useStableCallback(() => {
    const was = gesture.current;
    gesture.current = undefined;
    // A notch of a mouse wheel goes only a few pixels, in a single event: it is the whole of the
    // scroll, not the start of one, so it goes all the way. A trackpad's scroll is a stream of them.
    const notch = was?.events === 1;
    const current = run.current;
    if (!current) {
      if (notch && was.mode === 'close') {
        land('close');
      }
      return;
    }
    current.held = false;
    // Flying out, any way on goes all the way, as Figma has scrolling fly the cards out; back
    // where it started, it stays on the stack. Flying back, a notch or a scroll past a third of
    // the way lands on the stack, and otherwise it goes back into the list.
    current.target =
      current.mode === 'opening'
        ? current.target > 0
          ? current.total
          : 0
        : notch || current.target <= current.total * (1 - SCROLL_COMMIT)
          ? 0
          : current.total;
    play(current);
  });

  /** Stops a scrub where it is, as when the list opens or closes some other way. */
  const stop = useStableCallback(() => {
    const current = run.current;
    if (!current) {
      return;
    }
    if (current.frame !== undefined) {
      cancelAnimationFrame(current.frame);
    }
    run.current = undefined;
    if (gesture.current) {
      gesture.current.mode = 'none';
    }
    setScrub(undefined);
  });

  const scroll = useStableCallback(
    (event: WheelEvent, scroller: HTMLElement) => {
      // A pinch to zoom comes as a wheel with Control held; a sideways scroll is neither way.
      if (event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
        return false;
      }
      const delta =
        event.deltaY *
        (event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? scroller.clientHeight
            : 1);
      if (!delta) {
        return false;
      }
      const state = live.current;
      if (!gesture.current) {
        // What a scroll does is settled as it starts, however far its momentum then carries it.
        const atTop = scroller.scrollTop <= 0;
        const atEnd =
          scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <=
          1;
        gesture.current = {
          moved: 0,
          events: 0,
          mode: run.current
            ? 'scrub'
            : !state.open && delta > 0 && atEnd
              ? 'open'
              : state.open && delta < 0 && atTop
                ? 'close'
                : 'none',
        };
      }
      const current = gesture.current;
      current.events += 1;
      if (current.mode === 'none') {
        return false;
      }
      if (state.reducedMotion) {
        // No fly-out to follow: far enough, the list opens or closes at once.
        current.moved += delta;
        if (
          current.mode === 'open'
            ? current.moved > 0
            : current.moved <= -SCROLL_FLY_DISTANCE * SCROLL_COMMIT
        ) {
          land(current.mode === 'open' ? 'open' : 'close');
          current.mode = 'none';
        }
        return true;
      }
      let ongoing = run.current;
      if (!ongoing) {
        const total = FAN_MS + (Math.max(state.count, 1) - 1) * FAN_STAGGER_MS;
        const mode: FlyOutScrub =
          current.mode === 'open' ? 'opening' : 'closing';
        const height = root.current?.offsetHeight ?? 0;
        ongoing = {
          mode,
          total,
          shown: mode === 'opening' ? 0 : total,
          target: mode === 'opening' ? 0 : total,
          held: true,
          from: stackHeight.current ?? height,
          to: undefined,
          frame: undefined,
          last: undefined,
        };
        run.current = ongoing;
        setScrub(mode);
      }
      ongoing.held = true;
      ongoing.target = Math.min(
        ongoing.total,
        Math.max(
          0,
          ongoing.target + (delta * ongoing.total) / SCROLL_FLY_DISTANCE,
        ),
      );
      play(ongoing);
      return true;
    },
  );

  useEffect(() => {
    const element = root.current;
    if (!enabled || !element) {
      return undefined;
    }
    const scroller = scrollerOf(element);
    let idle: ReturnType<typeof setTimeout> | undefined;
    const onWheel = (event: WheelEvent) => {
      clearTimeout(idle);
      if (scroll(event, scroller)) {
        event.preventDefault();
      }
      // A trackpad's next event follows within a frame or two: after a single one, or flying out,
      // a pause is soon taken as let go, so a notch of a mouse wheel plays on without a wait.
      idle = setTimeout(
        letGo,
        gesture.current?.events === 1 || run.current?.mode === 'opening'
          ? SCROLL_NOTCH_IDLE_MS
          : SCROLL_IDLE_MS,
      );
    };
    scroller.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      scroller.removeEventListener('wheel', onWheel);
      clearTimeout(idle);
      gesture.current = undefined;
    };
  }, [enabled, letGo, root, scroll]);

  // Gone mid-scrub: nothing is left to draw.
  useEffect(
    () => () => {
      const current = run.current;
      if (current?.frame !== undefined) {
        cancelAnimationFrame(current.frame);
      }
      run.current = undefined;
    },
    [],
  );

  return { scrub, stop };
};
