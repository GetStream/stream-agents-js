import { useEffect, useRef, useState } from 'react';

import { cx, useReducedMotion } from '../internal/utils.js';

/** How wide a bar is and the space after it, in pixels, which decide how many fit. */
const BAR_PITCH = 4;
/** How many bars there are before the view knows its width, such as on the server. */
const DEFAULT_BARS = 48;
/** How often a new bar comes in on the right, in milliseconds. */
const SAMPLE_EVERY = 70;
/** The smallest a bar is drawn, as a share of its full height: silence still shows a line. */
const SILENT = 0.1;

// The shape of the bars that move in place under reduced motion: tallest in the middle.
const profile = (index: number, count: number) => {
  const middle = (count - 1) / 2;
  const distance = middle ? Math.abs(index - middle) / middle : 0;
  return 1 - distance * 0.6;
};

export type VoiceWaveformProps = {
  /**
   * The live level of the voice, from 0 to 1, read once a frame, such as the microphone's while
   * the person dictates. `null`, or none given, draws silence.
   */
  readonly level?: (() => number | null) | undefined;
  readonly className?: string | undefined;
};

/**
 * Bars that follow a voice as it is heard: the newest comes in on the right and the older ones
 * move left, or, for someone who asked for less motion, the bars grow and shrink in place.
 * Decorative: what it shows is said in words beside it.
 */
export const VoiceWaveform = ({
  className,
  level: readLevel,
}: VoiceWaveformProps) => {
  const root = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(DEFAULT_BARS);
  const reducedMotion = useReducedMotion();

  // As many bars as fit across.
  useEffect(() => {
    const element = root.current;
    if (!element || typeof ResizeObserver === 'undefined') {
      return;
    }
    const fit = () => {
      const width = element.clientWidth;
      if (width > 0) {
        setCount(Math.max(1, Math.floor((width + 1) / BAR_PITCH)));
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Drawn straight onto the bars once a frame, so the level re-renders nothing.
  useEffect(() => {
    const element = root.current;
    if (
      !element ||
      !readLevel ||
      typeof requestAnimationFrame === 'undefined'
    ) {
      return;
    }
    const bars = Array.from(element.children) as HTMLElement[];
    const history = new Array<number>(bars.length).fill(0);
    let last = 0;
    let frame = requestAnimationFrame(function draw(now) {
      const level = Math.min(1, Math.max(0, readLevel() ?? 0));
      if (reducedMotion) {
        bars.forEach((bar, index) => {
          const height = Math.max(SILENT, level * profile(index, bars.length));
          bar.style.transform = `scaleY(${height})`;
        });
      } else if (now - last >= SAMPLE_EVERY) {
        last = now;
        history.shift();
        history.push(level);
        bars.forEach((bar, index) => {
          bar.style.transform = `scaleY(${Math.max(SILENT, history[index] ?? 0)})`;
        });
      }
      frame = requestAnimationFrame(draw);
    });
    return () => cancelAnimationFrame(frame);
  }, [count, readLevel, reducedMotion]);

  return (
    <div
      aria-hidden
      className={cx('str-agents__voice-waveform', className)}
      ref={root}
    >
      {Array.from({ length: count }, (_, index) => (
        <span className="str-agents__voice-waveform__bar" key={index} />
      ))}
    </div>
  );
};
