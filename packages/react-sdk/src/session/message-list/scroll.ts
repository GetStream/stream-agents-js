import { prefersReducedMotion } from '../../internal/utils.js';

// How far from the end still counts as at the end, in pixels.
export const END_SLACK = 32;

export const scrollScroller = (
  scroller: HTMLElement,
  top: number,
  smooth: boolean,
) => {
  if (typeof scroller.scrollTo !== 'function') {
    scroller.scrollTop = top;
    return;
  }
  scroller.scrollTo({
    behavior: smooth && !prefersReducedMotion() ? 'smooth' : 'auto',
    top,
  });
};

/** How far down `scroller`'s content `element` is, also inside an app's view with a position of its own. */
export const topIn = (scroller: HTMLElement, element: HTMLElement) => {
  let top = 0;
  let at: HTMLElement | null = element;
  while (at && at !== scroller) {
    top += at.offsetTop;
    at = at.offsetParent as HTMLElement | null;
  }
  return top;
};
