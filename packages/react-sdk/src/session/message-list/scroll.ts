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
