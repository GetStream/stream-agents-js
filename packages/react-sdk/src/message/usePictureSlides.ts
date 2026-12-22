import {
  useIsomorphicLayoutEffect,
  useStableCallback,
} from '@stream-io/stream-agents/react';
import {
  type PointerEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';

import { EASE_OUT } from '../internal/motion.js';
import { isRtl } from '../internal/utils.js';

/** How long the next picture takes to slide into place. */
const SLIDE_MS = 240;

/** How long it takes to fade in instead, where the person asked for less motion. */
const REDUCED_FADE_MS = 150;

/** How far a drag goes across, in pixels, to move to the next picture. */
const DRAG_DISTANCE = 48;

/** How far a pointer moves, in pixels, before it drags rather than presses. */
const DRAG_SLOP = 6;

/** How far the next picture comes in, in pixels, before it shows whole. */
const FADE_DISTANCE = 80;

/** How far a sideways scroll goes, in pixels, to move to the next picture. */
const WHEEL_DISTANCE = 80;

/** How long the wheel stays still before a scroll counts as let go. */
const WHEEL_IDLE_MS = 140;

/** How much faster than the last a wheel event is, in pixels, for a new swipe on a trackpad. */
const WHEEL_RISE = 8;

type Place = { x: number; opacity: number };

type Options = {
  count: number;
  startIndex: number;
  /** The space between two pictures, in pixels. */
  gap: number;
  reducedMotion: boolean;
  /** What holds the pictures, which a drag or a scroll over it moves. */
  stage: RefObject<HTMLElement | null>;
};

/**
 * Which of a row of pictures shows, and the way from one to the next: the picture follows a drag or
 * a sideways scroll, with the next one beside it, and slides on, or back, as it lets go. Past the
 * first and last it follows only a third of the way.
 *
 * The slides are placed from here, by their `translate` and `opacity`, so a drag draws nothing in React.
 */
export const usePictureSlides = ({
  count,
  gap,
  reducedMotion,
  stage,
  startIndex,
}: Options) => {
  const [index, setIndex] = useState(() =>
    Math.min(Math.max(0, startIndex), Math.max(0, count - 1)),
  );
  const slides = useRef(new Map<number, HTMLElement>());
  const running = useRef<Animation[]>([]);
  // How far across the picture shown has been taken, and, as the next one takes over, how far from
  // its place that one starts and how much of it showed.
  const offset = useRef(0);
  const arriving = useRef<{ from: number; opacity: number }>(undefined);

  const sideOf = (at: number, from: number) => {
    const rtl = !!stage.current && isRtl(stage.current);
    return at > from !== rtl ? 1 : -1;
  };
  const spacing = (at: number, other: number) => {
    const width = (slide: number) =>
      (slides.current.get(slide)?.firstElementChild as HTMLElement | null)
        ?.offsetWidth ?? 0;
    return (width(at) + width(other)) / 2 + gap;
  };
  const placeOf = (at: number, across: number): Place => {
    if (at === index) {
      return { opacity: 1, x: across };
    }
    const side = sideOf(at, index);
    return {
      opacity:
        across * side < 0 ? Math.min(1, -(across * side) / FADE_DISTANCE) : 0,
      x: across + side * spacing(at, index),
    };
  };
  const place = (across: number) => {
    offset.current = across;
    for (const animation of running.current) {
      animation.cancel();
    }
    running.current = [];
    for (const [at, slide] of slides.current) {
      const { opacity, x } = placeOf(at, across);
      slide.style.translate = `${x}px`;
      slide.style.opacity = `${opacity}`;
    }
  };

  // From `across` to their places; a picture that takes over fades in from `arrivingOpacity`.
  const glide = (across: number, arrivingOpacity?: number) => {
    place(0);
    if (across === 0) {
      return;
    }
    for (const [at, slide] of slides.current) {
      const from = placeOf(at, across);
      const to = placeOf(at, 0);
      if (typeof slide.animate !== 'function') {
        continue;
      }
      if (reducedMotion) {
        if (at === index && arrivingOpacity !== undefined) {
          running.current.push(
            slide.animate([{ opacity: 0 }, { opacity: 1 }], REDUCED_FADE_MS),
          );
        }
        continue;
      }
      if (from.opacity === 0) {
        continue;
      }
      // One fades in over the first of the way, and the other out over the last of it.
      const fade = Math.min(1, FADE_DISTANCE / Math.abs(across));
      const between =
        at === index
          ? { offset: fade, opacity: 1 }
          : { offset: 1 - fade, opacity: from.opacity };
      running.current.push(
        slide.animate(
          [
            {
              opacity: at === index ? (arrivingOpacity ?? 1) : from.opacity,
              translate: `${from.x}px`,
            },
            ...(fade < 1 ? [between] : []),
            { opacity: to.opacity, translate: `${to.x}px` },
          ],
          { duration: SLIDE_MS, easing: EASE_OUT },
        ),
      );
    }
  };

  useIsomorphicLayoutEffect(() => {
    const arrival = arriving.current;
    arriving.current = undefined;
    glide(arrival?.from ?? 0, arrival?.opacity);
    // Placed anew only as another picture takes over: a drag places them meanwhile.
  }, [index, count]);

  // Which picture a drag or a scroll `across` brings in: the next, or the previous one.
  const towards = (across: number) =>
    across < 0 === sideOf(index + 1, index) > 0 ? 1 : -1;
  const follow = (across: number) => {
    const next = index + towards(across);
    if (next < 0 || next >= count) {
      place(across / 3);
      return;
    }
    const furthest = spacing(next, index);
    place(Math.max(-furthest, Math.min(furthest, across)));
  };

  const move = (by: number) => {
    const next = Math.min(count - 1, Math.max(0, index + by));
    if (next === index) {
      glide(offset.current);
      return;
    }
    arriving.current = {
      from: offset.current + sideOf(next, index) * spacing(next, index),
      opacity: Math.min(1, Math.abs(offset.current) / FADE_DISTANCE),
    };
    setIndex(next);
  };

  const drag = useRef<{ id: number; moving: boolean; x: number; y: number }>(
    undefined,
  );
  // The click that ends a drag is no press on what is under it.
  const dragged = useRef(false);
  const letGo = () => {
    if (drag.current?.moving) {
      glide(offset.current);
    }
    drag.current = undefined;
  };
  const stageProps = {
    onPointerCancel: letGo,
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      const { button, clientX, clientY, isPrimary, pointerId, target } = event;
      dragged.current = false;
      letGo();
      // Two fingers zoom, and a press on a video or a button works that.
      if (
        count > 1 &&
        isPrimary &&
        button === 0 &&
        target instanceof Element &&
        !target.closest('video, button')
      ) {
        drag.current = { id: pointerId, moving: false, x: clientX, y: clientY };
      }
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const from = drag.current;
      if (!from || from.id !== event.pointerId) {
        return;
      }
      const across = event.clientX - from.x;
      const down = Math.abs(event.clientY - from.y);
      if (!from.moving) {
        if (Math.max(Math.abs(across), down) < DRAG_SLOP) {
          return;
        }
        if (down >= Math.abs(across)) {
          drag.current = undefined;
          return;
        }
        from.moving = true;
        dragged.current = true;
        // So it goes on over the rest of the page, and out of the window.
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }
      follow(across);
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      const from = drag.current;
      if (!from || from.id !== event.pointerId) {
        return;
      }
      const across = event.clientX - from.x;
      if (from.moving && Math.abs(across) >= DRAG_DISTANCE) {
        drag.current = undefined;
        move(towards(across));
      } else {
        letGo();
      }
    },
  };

  // A trackpad's swipe runs on after the fingers leave it: it moves one picture, until the wheel
  // stays still or picks up speed again.
  const wheel = useRef<{ across: number; last: number; movedAt?: number }>(
    undefined,
  );
  const wheelIdle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const onWheelIdle = useStableCallback(() => {
    if (wheel.current?.movedAt === undefined) {
      glide(offset.current);
    }
    wheel.current = undefined;
  });
  const onWheel = useStableCallback((event: WheelEvent) => {
    const { ctrlKey, deltaMode, deltaX, deltaY } = event;
    // A pinch comes as a wheel with Control held.
    if (count < 2 || ctrlKey || Math.abs(deltaX) <= Math.abs(deltaY)) {
      return;
    }
    // Kept from the browser, whose back and forward gesture it is too.
    event.preventDefault();
    clearTimeout(wheelIdle.current);
    wheelIdle.current = setTimeout(onWheelIdle, WHEEL_IDLE_MS);
    const by = deltaX * (deltaMode === 0 ? 1 : 16);
    let current = (wheel.current ??= { across: 0, last: 0 });
    if (current.movedAt !== undefined) {
      const again =
        Date.now() - current.movedAt > SLIDE_MS &&
        Math.abs(by) > current.last + WHEEL_RISE;
      if (!again) {
        current.last = Math.abs(by);
        return;
      }
      current = wheel.current = { across: 0, last: 0 };
    }
    current.last = Math.abs(by);
    current.across -= by;
    if (Math.abs(current.across) < WHEEL_DISTANCE) {
      follow(current.across);
      return;
    }
    current.movedAt = Date.now();
    move(towards(current.across));
  });
  useEffect(() => {
    // React's own wheel listener is passive, which can't keep the event from the browser.
    const element = stage.current;
    element?.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      clearTimeout(wheelIdle.current);
      element?.removeEventListener('wheel', onWheel);
    };
  }, [onWheel, stage]);

  return {
    /** Whether the click under way ends a drag. */
    endsDrag: () => dragged.current,
    index,
    move,
    slideRef: (at: number) => (slide: HTMLElement | null) => {
      if (slide) {
        slides.current.set(at, slide);
      } else {
        slides.current.delete(at);
      }
    },
    stageProps,
  };
};
