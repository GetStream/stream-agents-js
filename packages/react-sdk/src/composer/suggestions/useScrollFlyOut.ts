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

/** The fly-out under way. */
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
  /** The next frame to draw; one is always due while the fly-out is under way. */
  frame: number;
  last: number | undefined;
};

/** The scroll under way, from its first wheel event until the wheel stays still. */
type Gesture = {
  mode: 'open' | 'close' | 'scrub' | 'none';
  moved: number;
  /** How many wheel events it took: one, alone, is a single notch of a mouse wheel. */
  events: number;
};

type Options = {
  /** Whether a scroll works the cards: there are two or more, and none is picked. */
  enabled: boolean;
  open: boolean;
  count: number;
  reducedMotion: boolean;
  /** The group, whose height and `--str-agents__fan-t` a scrub sets. */
  root: RefObject<HTMLDivElement | null>;
  /**
   * Called with whether the cards are in the list, as a scrub comes to rest, there or back where
   * it started, and, under reduced motion, as a scroll goes far enough.
   */
  onLand: (open: boolean) => void;
};

// The group's height eases in and out, so the greeting above sets off and comes to rest gently.
const easeInOut = (x: number) => x * x * (3 - 2 * x);

const scrollerOf = (element: HTMLElement) =>
  element.closest<HTMLElement>('.str-agents__message-list__scroller') ??
  element;

/** How far a wheel event scrolls down, in pixels; 0 for a pinch to zoom or a sideways scroll. */
const deltaOf = (event: WheelEvent, scroller: HTMLElement) => {
  // A pinch comes as a wheel with Control held.
  if (event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
    return 0;
  }
  const units = [1, 16, scroller.clientHeight];
  return event.deltaY * (units[event.deltaMode] ?? 1);
};

/**
 * A scroll works the cards as Figma has it: scrolling on flies them out of the stack into the
 * list, and scrolling back up at the top of the conversation flies them back, the cards following
 * the scroll as it goes. Let go, a scroll on plays on into the list, however short; one back plays
 * on to the stack past a third of the way, and short of it back into the list. A single notch of a
 * mouse wheel, a few pixels in one event, goes all the way either way.
 *
 * It is the fly-out of a press on the stack, held still at the moment the scroll has reached
 * (`--str-agents__fan-t`), while the group's height goes from the stack's to the list's, so the
 * greeting above glides rather than jumps. Under reduced motion a scroll on opens the list at once,
 * and one back a third of the way, or a notch, closes it.
 */
export const useScrollFlyOut = ({
  enabled,
  open,
  count,
  reducedMotion,
  root,
  onLand,
}: Options) => {
  const [scrub, setScrub] = useState<FlyOutScrub>();
  const run = useRef<Run>(undefined);
  const gesture = useRef<Gesture>(undefined);
  const stackHeight = useRef<number>(undefined);

  // The stack's height, for a scrub back to it, whenever the cards sit on it.
  useLayoutEffect(() => {
    if (!open && !scrub && root.current) {
      stackHeight.current = root.current.offsetHeight;
    }
  });

  const draw = useStableCallback(({ from, shown, to, total }: Run) => {
    const element = root.current;
    if (!element) {
      return;
    }
    element.style.setProperty('--str-agents__fan-t', `${shown}ms`);
    if (to !== undefined) {
      element.style.height = `${from + (to - from) * easeInOut(shown / total)}px`;
    }
  });

  // As a scrub starts the list is laid out, opening or not: the group's height with every card in
  // it is measured then, before it is drawn where the scroll is. As it ends, the group is let be.
  useLayoutEffect(() => {
    const element = root.current;
    const current = run.current;
    if (!element || !scrub) {
      return undefined;
    }
    if (current) {
      current.to = element.offsetHeight;
      draw(current);
    }
    return () => {
      element.style.removeProperty('--str-agents__fan-t');
      element.style.height = '';
    };
  }, [draw, root, scrub]);

  /** Ends a scrub where it is, as when the list opens or closes some other way. */
  const stop = useStableCallback(() => {
    const current = run.current;
    if (!current) {
      return;
    }
    cancelAnimationFrame(current.frame);
    run.current = undefined;
    // What is left of the scroll goes to the conversation.
    if (gesture.current) {
      gesture.current.mode = 'none';
    }
    setScrub(undefined);
  });
  // Gone mid-scrub: nothing is left to draw.
  useEffect(() => stop, [stop]);

  const step = useStableCallback((now: number) => {
    const current = run.current;
    if (!current) {
      return;
    }
    const elapsed =
      current.last === undefined ? 16 : Math.min(64, now - current.last);
    current.last = now;
    const gap = current.target - current.shown;
    // Under the scroll the cards catch up with it, a notch of the wheel as smoothly as a swipe. Let
    // go, the fly-out plays on, or back, at the pace of a press on the stack.
    current.shown += current.held
      ? gap * (1 - Math.exp(-elapsed / SCROLL_FOLLOW_MS))
      : Math.sign(gap) * Math.min(Math.abs(gap), elapsed);
    if (Math.abs(current.target - current.shown) < 0.5) {
      current.shown = current.target;
    }
    draw(current);
    const end = current.mode === 'opening' ? current.total : 0;
    if (
      current.shown === end ||
      (!current.held && current.shown === current.target)
    ) {
      stop();
      onLand(current.shown > 0);
      return;
    }
    current.frame = requestAnimationFrame(step);
  });

  const letGo = useStableCallback(() => {
    const was = gesture.current;
    gesture.current = undefined;
    // A notch of a mouse wheel goes only a few pixels, in a single event: it is the whole of the
    // scroll, not the start of one, so it goes all the way. A trackpad's scroll is a stream of them.
    const notch = was?.events === 1;
    const current = run.current;
    if (!current) {
      // Under reduced motion, a notch back is not far enough on its own.
      if (notch && was.mode === 'close') {
        onLand(false);
      }
      return;
    }
    current.held = false;
    // Flying out, any way on goes all the way, as Figma has scrolling fly the cards out. Flying
    // back, a notch or a third of the way lands on the stack.
    const opens =
      current.mode === 'opening'
        ? current.target > 0
        : !notch && current.target > current.total * (1 - SCROLL_COMMIT);
    current.target = opens ? current.total : 0;
  });

  const modeOf = (delta: number, scroller: HTMLElement): Gesture['mode'] => {
    if (run.current) {
      return 'scrub';
    }
    const { clientHeight, scrollHeight, scrollTop } = scroller;
    if (open) {
      return delta < 0 && scrollTop <= 0 ? 'close' : 'none';
    }
    return delta > 0 && scrollHeight - scrollTop - clientHeight <= 1
      ? 'open'
      : 'none';
  };

  const start = (mode: FlyOutScrub): Run => {
    const total = FAN_MS + (count - 1) * FAN_STAGGER_MS;
    const at = mode === 'opening' ? 0 : total;
    setScrub(mode);
    return {
      mode,
      total,
      shown: at,
      target: at,
      held: true,
      from: stackHeight.current ?? root.current?.offsetHeight ?? 0,
      to: undefined,
      frame: requestAnimationFrame(step),
      last: undefined,
    };
  };

  /** Takes the cards along with a scroll; says whether it did, rather than leave it to the page. */
  const scroll = useStableCallback(
    (event: WheelEvent, scroller: HTMLElement): boolean => {
      const delta = deltaOf(event, scroller);
      if (!delta) {
        return false;
      }
      // What a scroll does is settled as it starts, however far its momentum then carries it.
      const current = (gesture.current ??= {
        mode: modeOf(delta, scroller),
        moved: 0,
        events: 0,
      });
      current.events += 1;
      current.moved += delta;
      if (current.mode === 'none') {
        return false;
      }
      if (reducedMotion) {
        // No fly-out to follow: far enough, the list opens or closes at once.
        const opens = current.mode === 'open';
        if (opens || current.moved <= -SCROLL_FLY_DISTANCE * SCROLL_COMMIT) {
          current.mode = 'none';
          onLand(opens);
        }
        return true;
      }
      const ongoing = (run.current ??= start(
        current.mode === 'open' ? 'opening' : 'closing',
      ));
      ongoing.held = true;
      ongoing.target = Math.min(
        ongoing.total,
        Math.max(
          0,
          ongoing.target + (delta * ongoing.total) / SCROLL_FLY_DISTANCE,
        ),
      );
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

  return { scrub, stop };
};
