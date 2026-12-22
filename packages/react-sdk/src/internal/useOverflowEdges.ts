import { useIsomorphicLayoutEffect } from '@stream-io/stream-agents/react';
import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

/** Whether a scroller has more to show before and after what is in view. */
export type OverflowEdges = { readonly start: boolean; readonly end: boolean };

const NONE: OverflowEdges = { end: false, start: false };

/**
 * Whether there is more to scroll to before and after what is in view, along `axis`: for fading
 * the edges that hide it. Measured after each render, as the scroller resizes, and on the
 * `onScroll` it returns, which the scroller calls. Right-to-left rows count from their start.
 */
export const useOverflowEdges = (
  scroller: RefObject<HTMLElement | null>,
  axis: 'x' | 'y' = 'x',
): OverflowEdges & { readonly onScroll: () => void } => {
  const [edges, setEdges] = useState(NONE);
  const onScroll = useCallback(() => {
    const element = scroller.current;
    if (!element) {
      return;
    }
    const at = Math.abs(axis === 'x' ? element.scrollLeft : element.scrollTop);
    const seen = axis === 'x' ? element.clientWidth : element.clientHeight;
    const whole = axis === 'x' ? element.scrollWidth : element.scrollHeight;
    const start = at > 1;
    const end = at + seen < whole - 1;
    setEdges((was) =>
      was.start === start && was.end === end ? was : { end, start },
    );
  }, [axis, scroller]);
  // What it holds may change with any render, and the scroller itself may come and go.
  const observed = useRef<{ element: HTMLElement; observer: ResizeObserver }>(
    undefined,
  );
  useIsomorphicLayoutEffect(() => {
    onScroll();
    const element = scroller.current;
    if (observed.current?.element === element) {
      return;
    }
    observed.current?.observer.disconnect();
    observed.current = undefined;
    if (element && typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(onScroll);
      observer.observe(element);
      observed.current = { element, observer };
    }
  });
  useEffect(
    () => () => {
      observed.current?.observer.disconnect();
      observed.current = undefined;
    },
    [],
  );
  return { ...edges, onScroll };
};
