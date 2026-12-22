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
  SCROLL_RISE,
  SWIPE_SLOP,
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

/** The scroll under way, from its first wheel event until the wheel stays still, or a swipe. */
type Gesture = {
  mode: 'open' | 'close' | 'scrub' | 'none';
  /** How far it went, on being positive. */
  moved: number;
  /** Its last event, and its largest so far, in pixels. */
  last: number;
  peak: number;
  /** How many events it took: one of the wheel, alone, is a single notch of a mouse wheel. */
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

/**
 * Whether a scroll by `delta` is a new one, though the one before it still runs on. The momentum a
 * trackpad's swipe leaves only ever slows down, for a second or more: the other way, or faster again
 * once it has slowed, is the person's next swipe.
 */
const isNewScroll = ({ last, peak }: Gesture, delta: number) =>
  last * delta < 0 ||
  (Math.abs(last) < peak / 2 && Math.abs(delta) > Math.abs(last) + SCROLL_RISE);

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
 * A scroll, by wheel, trackpad or finger, works the cards as Figma has it: scrolling on flies them out of the stack into the
 * list, and scrolling back up at the top of the conversation flies them back, the cards following
 * the scroll as it goes. Let go, a scroll on plays on into the list, however short; one back plays
 * on to the stack past a third of the way, and short of it back into the list. A single notch of a
 * mouse wheel, a few pixels in one event, goes all the way either way. A scroll the other way turns
 * the cards around as they fly.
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

  /** The scroll is over, a single notch of a mouse wheel or more. */
  const letGo = useStableCallback((notch: boolean) => {
    const was = gesture.current;
    gesture.current = undefined;
    const current = run.current;
    if (!current) {
      // Under reduced motion, a notch back is not far enough on its own.
      if (notch && was?.mode === 'close') {
        onLand(false);
      }
      return;
    }
    current.held = false;
    // On, any way goes all the way, as Figma has scrolling fly the cards out. Back, a notch or a
    // third of the way lands on the stack. It is the scroll's own way that counts, not that of the
    // fly-out it took over.
    const opens =
      was && was.moved > 0
        ? current.target > 0
        : !(notch && was) &&
          current.target > current.total * (1 - SCROLL_COMMIT);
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

  /** What a scroll does, settled as it starts, however far its momentum then carries it. */
  const begin = useStableCallback(
    (delta: number, scroller: HTMLElement): Gesture =>
      (gesture.current ??= {
        mode: modeOf(delta, scroller),
        moved: 0,
        last: 0,
        peak: 0,
        events: 0,
      }),
  );

  /** Takes the cards along with a scroll; says whether it did, rather than leave it to the page. */
  const scroll = useStableCallback(
    (delta: number, scroller: HTMLElement): boolean => {
      let current = begin(delta, scroller);
      if (current.mode === 'none' && isNewScroll(current, delta)) {
        gesture.current = undefined;
        current = begin(delta, scroller);
        // Never a notch: a swipe can end a pixel the other way.
        current.events = 1;
      }
      current.events += 1;
      current.moved += delta;
      current.last = delta;
      current.peak = Math.max(current.peak, Math.abs(delta));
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
      const delta = deltaOf(event, scroller);
      if (delta && scroll(delta, scroller)) {
        event.preventDefault();
      }
      // A notch of a mouse wheel goes only a few pixels, in a single event: it is the whole of the
      // scroll, not the start of one. A trackpad's next event follows within a frame or two: after
      // a single one, or flying out, a pause is soon taken as let go, so a notch plays on at once.
      const notch = gesture.current?.events === 1;
      idle = setTimeout(
        () => letGo(notch),
        notch || run.current?.mode === 'opening'
          ? SCROLL_NOTCH_IDLE_MS
          : SCROLL_IDLE_MS,
      );
    };

    let endSwipe: (() => void) | undefined;
    const onTouchStart = (event: TouchEvent) => {
      endSwipe?.();
      const first = event.touches[0];
      const { target } = event;
      if (!first || !target || event.touches.length > 1) {
        return;
      }
      const from = first;
      let y = from.clientY;
      let swiping = false;
      const onMove = (move: Event) => {
        const { touches } = move as TouchEvent;
        const touch = touches[0];
        if (!touch || touches.length > 1) {
          return;
        }
        const across = Math.abs(touch.clientX - from.clientX);
        const down = from.clientY - touch.clientY;
        // Settled on the first move, or the browser takes the swipe to scroll with; a swipe
        // sideways is neither way.
        const { mode } = begin(across > Math.abs(down) ? 0 : down, scroller);
        if (mode === 'none') {
          return;
        }
        move.preventDefault();
        // A finger moves a little in a tap: the cards stay where they are until it is a swipe.
        swiping ||= Math.abs(down) > SWIPE_SLOP;
        if (swiping && touch.clientY !== y) {
          scroll(y - touch.clientY, scroller);
          y = touch.clientY;
        }
      };
      const end = () => {
        endSwipe = undefined;
        target.removeEventListener('touchmove', onMove);
        target.removeEventListener('touchend', end);
        target.removeEventListener('touchcancel', end);
        letGo(false);
      };
      endSwipe = end;
      // On what the finger went down on, which the touch stays with: a card of the stack goes as
      // the list is laid out, and its events then no longer reach the scroller.
      target.addEventListener('touchmove', onMove, { passive: false });
      target.addEventListener('touchend', end);
      target.addEventListener('touchcancel', end);
    };
    // Safari lets a swipe be taken only where such a listener was there before it began.
    const onTouchMove = () => undefined;

    scroller.addEventListener('wheel', onWheel, { passive: false });
    scroller.addEventListener('touchstart', onTouchStart, { passive: true });
    scroller.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => {
      scroller.removeEventListener('wheel', onWheel);
      scroller.removeEventListener('touchstart', onTouchStart);
      scroller.removeEventListener('touchmove', onTouchMove);
      clearTimeout(idle);
      endSwipe?.();
      gesture.current = undefined;
    };
  }, [begin, enabled, letGo, root, scroll]);

  return { scrub, stop };
};
