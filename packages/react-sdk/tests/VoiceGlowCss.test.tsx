// Ported from stream-chat-react's VoiceGlowCss tests.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { VoiceGlow } from '../src/voice.js';
import {
  CSS_GLOW_RATES,
  cssGlowPalette,
  cssGlowRateKind,
} from '../src/voice/cssGlow.js';
import { toHsvPalette } from '../src/voice/palette.js';
import { click, render } from './render.js';

type FakeAnimation = {
  animationName: string;
  updatePlaybackRate: ReturnType<typeof vi.fn>;
};

const animation = (animationName: string): FakeAnimation => ({
  animationName,
  updatePlaybackRate: vi.fn(),
});

const visualOf = (container: HTMLElement) =>
  container.querySelector('[role="img"]') as HTMLElement;

const pointerUp = (element: Element, clientX: number, clientY: number) =>
  act(() => {
    element.dispatchEvent(
      new PointerEvent('pointerup', { bubbles: true, clientX, clientY }),
    );
  });

const placeAt200 = (element: HTMLElement) =>
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({
    height: 200,
    left: 0,
    top: 0,
    width: 200,
  } as DOMRect);

describe('VoiceGlow rendering="css"', () => {
  let frames: FrameRequestCallback[];
  let now: number;
  let animations: FakeAnimation[];

  const step = (count = 1) => {
    for (let i = 0; i < count; i++) {
      const pending = frames;
      frames = [];
      now += 1000 / 60;
      act(() => pending.forEach((callback) => callback(now)));
    }
  };

  const lastRate = (name: string) =>
    animations
      .find((a) => a.animationName === name)
      ?.updatePlaybackRate.mock.calls.at(-1)?.[0];

  beforeEach(() => {
    frames = [];
    now = 1000;
    animations = [
      'str-agents__glow-spin',
      'str-agents__glow-unspin',
      'str-agents__glow-flow',
      'str-agents__glow-unflow',
      'str-agents__glow-breath',
      'str-agents__glow-bounce',
    ].map(animation);
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.push(callback);
      return frames.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(
      () => undefined,
    );
    // The DOM here runs no animations; stand in for the stylesheet's running animations.
    Object.defineProperty(HTMLElement.prototype, 'getAnimations', {
      configurable: true,
      value: () => animations,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete (HTMLElement.prototype as { getAnimations?: unknown }).getAnimations;
  });

  it('draws with elements, not a canvas, under the same name and root classes', () => {
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext');
    const { container } = render(
      <VoiceGlow
        className="custom"
        data-testid="glow"
        rendering="css"
        state="speaking"
      />,
    );
    const glow = container.querySelector('[data-testid="glow"]') as HTMLElement;

    for (const name of [
      'str-agents__voice-visualization',
      'str-agents__voice-glow',
      'str-agents__voice-glow--css',
      'custom',
    ]) {
      expect(glow.classList.contains(name)).toBe(true);
    }
    expect(glow.getAttribute('role')).toBe('img');
    expect(glow.getAttribute('data-rendering')).toBe('css');
    expect(glow.getAttribute('data-state')).toBe('speaking');
    expect(container.querySelector('canvas')).toBeNull();
    expect(getContext).not.toHaveBeenCalledWith('webgl', expect.anything());
    // A faint still body and one riding the first orbit, each over the color field; with the
    // theme's one color, the fourth and fifth masses are left out.
    expect(
      container.querySelectorAll('.str-agents__voice-glow__field'),
    ).toHaveLength(2);
    expect(
      container.querySelectorAll('.str-agents__voice-glow__mass'),
    ).toHaveLength(6);
    expect(
      container.querySelectorAll('.str-agents__voice-glow__sway--mask'),
    ).toHaveLength(1);
  });

  it('draws a mass for each color the palette has', () => {
    const { container, rerender } = render(
      <VoiceGlow
        colors={['#f00', '#0f0', '#00f', '#ff0']}
        rendering="css"
        state="idle"
      />,
    );
    expect(
      container.querySelectorAll('.str-agents__voice-glow__mass'),
    ).toHaveLength(8);

    rerender(
      <VoiceGlow
        colors={['#f00', '#0f0', '#00f', '#ff0', '#0ff', '#f0f']}
        rendering="css"
        state="idle"
      />,
    );
    expect(
      container.querySelectorAll('.str-agents__voice-glow__mass'),
    ).toHaveLength(10);
  });

  it('falls back to the same glow when WebGL is unavailable', () => {
    // The test DOM has no WebGL, so `auto` falls back to CSS.
    const colors = ['#f00', '#0f0', '#00f', '#ff0', '#0ff'];
    const { container: fallback } = render(
      <VoiceGlow colors={colors} state="speaking" />,
    );
    const { container: css } = render(
      <VoiceGlow colors={colors} rendering="css" state="speaking" />,
    );

    expect(fallback.firstElementChild?.getAttribute('data-rendering')).toBe(
      'css',
    );
    expect(fallback.innerHTML).toBe(css.innerHTML);
  });

  it('sets the palette from the colors prop', () => {
    // The stylesheet sets this to the backdrop token; the tests load no stylesheet.
    const { container } = render(
      <VoiceGlow
        colors={['#005fff', '#7c3aed']}
        rendering="css"
        state="idle"
        style={{ textDecorationColor: 'rgb(255, 255, 255)' }}
      />,
    );
    const glow = visualOf(container);
    const expected = cssGlowPalette(toHsvPalette(['#005fff', '#7c3aed']), 0);

    expect(glow.style.getPropertyValue('--str-agents__glow-k0')).toBe(
      expected['--str-agents__glow-k0'],
    );
    expect(glow.style.getPropertyValue('--str-agents__glow-col-b')).toBe(
      expected['--str-agents__glow-col-b'],
    );
    expect(glow.style.getPropertyValue('--str-agents__glow-w3')).toBe('0');
    expect(glow.getAttribute('data-dark')).toBe('false');
  });

  it('takes the theme color when no colors are given, and follows a dark backdrop', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const { container } = render(
        <VoiceGlow
          rendering="css"
          state="idle"
          style={{
            color: 'rgb(255, 0, 0)',
            textDecorationColor: 'rgb(255, 255, 255)',
          }}
        />,
      );
      const glow = visualOf(container);
      expect(glow.style.getPropertyValue('--str-agents__glow-k0')).toBe(
        cssGlowPalette(toHsvPalette(['rgb(255, 0, 0)']), 0)[
          '--str-agents__glow-k0'
        ],
      );

      glow.style.textDecorationColor = 'rgb(20, 20, 20)';
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(glow.getAttribute('data-dark')).toBe('true');
    } finally {
      vi.useRealTimers();
    }
  });

  it('plays each state at its rates, a turn and its inverse alike', () => {
    const { rerender } = render(<VoiceGlow rendering="css" state="idle" />);
    expect(lastRate('str-agents__glow-spin')).toBeCloseTo(
      CSS_GLOW_RATES.idle.orbit,
    );
    expect(lastRate('str-agents__glow-flow')).toBe(0);

    rerender(<VoiceGlow rendering="css" state="thinking" />);
    expect(lastRate('str-agents__glow-spin')).toBeCloseTo(
      CSS_GLOW_RATES.thinking.orbit,
    );
    expect(lastRate('str-agents__glow-unspin')).toBe(
      lastRate('str-agents__glow-spin'),
    );
    expect(lastRate('str-agents__glow-flow')).toBeCloseTo(1);
    expect(lastRate('str-agents__glow-unflow')).toBe(
      lastRate('str-agents__glow-flow'),
    );
    expect(lastRate('str-agents__glow-breath')).toBeCloseTo(
      CSS_GLOW_RATES.thinking.tempo,
    );
    // A tap's bounce plays as authored.
    expect(lastRate('str-agents__glow-bounce')).toBeUndefined();
  });

  it('scales speed with expressivity and amplitude through a custom property', () => {
    const { container } = render(
      <VoiceGlow expressivity={2} rendering="css" state="speaking" />,
    );

    expect(lastRate('str-agents__glow-spin')).toBeCloseTo(
      CSS_GLOW_RATES.speaking.orbit * 1.4,
    );
    expect(
      visualOf(container).style.getPropertyValue('--str-agents__glow-amp'),
    ).toBe('1.850');
  });

  it('writes a live audio level once a frame and marks it live', () => {
    const audioLevel = vi.fn(() => 0.8);
    const { container } = render(
      <VoiceGlow audioLevel={audioLevel} rendering="css" state="speaking" />,
    );
    const glow = visualOf(container);

    step(30);

    expect(audioLevel).toHaveBeenCalledTimes(30);
    expect(glow.getAttribute('data-live')).toBe('true');
    expect(
      Number(glow.style.getPropertyValue('--str-agents__glow-level')),
    ).toBeCloseTo(0.8, 1);
  });

  it('fades in once the palette is set, and takes the pointer only on the globe', () => {
    const { container } = render(<VoiceGlow rendering="css" state="idle" />);

    expect(visualOf(container).getAttribute('data-ready')).toBe('true');
    expect(
      container.querySelectorAll('.str-agents__voice-visualization__hit'),
    ).toHaveLength(1);
  });

  it('runs no frame loop without an audio level', () => {
    render(<VoiceGlow rendering="css" state="speaking" />);

    expect(frames).toHaveLength(0);
  });

  it('bounces on a tap inside the globe, rings, and lets a parent handle the click', () => {
    const onClick = vi.fn();
    const onPointerUp = vi.fn();
    const { container } = render(
      <div onClick={onClick}>
        <VoiceGlow onPointerUp={onPointerUp} rendering="css" state="idle" />
      </div>,
    );
    const glow = visualOf(container);
    placeAt200(glow);

    pointerUp(glow, 2, 2);
    expect(
      container.querySelector('.str-agents__voice-glow__bounce--active'),
    ).toBeNull();

    pointerUp(glow, 100, 110);
    click(glow);

    expect(
      container.querySelector('.str-agents__voice-glow__bounce--active'),
    ).not.toBeNull();
    expect(
      container.querySelectorAll('.str-agents__voice-glow__ripple'),
    ).toHaveLength(1);
    expect(onPointerUp).toHaveBeenCalledTimes(2);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('does not bounce under reduced motion, and slows every animation', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          addEventListener: () => undefined,
          matches: query.includes('reduce'),
          media: query,
          removeEventListener: () => undefined,
        }) as unknown as MediaQueryList,
    );
    const { container } = render(
      <VoiceGlow rendering="css" state="speaking" />,
    );
    const glow = visualOf(container);
    placeAt200(glow);

    pointerUp(glow, 100, 100);

    expect(
      container.querySelector('.str-agents__voice-glow__bounce--active'),
    ).toBeNull();
    expect(lastRate('str-agents__glow-spin')).toBeCloseTo(
      CSS_GLOW_RATES.speaking.orbit * 0.07,
    );
  });

  it('clears each ring once it has played', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { container } = render(<VoiceGlow rendering="css" state="idle" />);
      const glow = visualOf(container);
      placeAt200(glow);
      const rings = () =>
        container.querySelectorAll('.str-agents__voice-glow__ripple');

      pointerUp(glow, 100, 100);
      pointerUp(glow, 110, 100);
      expect(rings()).toHaveLength(2);

      act(() => {
        vi.advanceTimersByTime(900);
      });
      expect(rings()).toHaveLength(0);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('rests off screen: animations paused, no theme reads and no audio frames', () => {
    let report: (onScreen: boolean) => void = () => undefined;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: IntersectionObserverCallback) {
          report = (onScreen) =>
            callback(
              [{ isIntersecting: onScreen } as IntersectionObserverEntry],
              this as unknown as IntersectionObserver,
            );
        }
        observe() {}
        disconnect() {}
      },
    );
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const audioLevel = vi.fn(() => 0.5);
      const { container } = render(
        <VoiceGlow audioLevel={audioLevel} rendering="css" state="speaking" />,
      );
      const glow = visualOf(container);
      step();

      act(() => report(false));
      expect(glow.getAttribute('data-offscreen')).toBe('true');
      // The frame it cancelled never runs.
      frames = [];
      audioLevel.mockClear();
      const styles = vi.spyOn(window, 'getComputedStyle');
      step(3);
      act(() => {
        vi.advanceTimersByTime(3000);
      });
      expect(audioLevel).not.toHaveBeenCalled();
      expect(styles).not.toHaveBeenCalled();

      act(() => report(true));
      expect(glow.hasAttribute('data-offscreen')).toBe(false);
      step();
      expect(audioLevel).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});

describe('cssGlowPalette', () => {
  const blue = toHsvPalette(['#005fff']);

  it('saturates the masses as the shader does', () => {
    // saturate3(c, 1.7), then the field's saturate3(1.15) and x1.12, all clamped.
    expect(cssGlowPalette(blue, 0)['--str-agents__glow-k0']).toBe(
      'rgb(0 117 255)',
    );
  });

  it('fills slots the palette leaves empty from the first color', () => {
    const palette = cssGlowPalette(blue, 0);
    const twoColors = cssGlowPalette(toHsvPalette(['#005fff', '#7c3aed']), 0);

    expect(palette['--str-agents__glow-col-b']).not.toBe(
      twoColors['--str-agents__glow-col-b'],
    );
    expect(palette['--str-agents__glow-col-d']).toBe(
      palette['--str-agents__glow-k0'],
    );
    expect(palette['--str-agents__glow-w3']).toBe('0');
    expect(
      cssGlowPalette(toHsvPalette(['#f00', '#0f0', '#00f', '#ff0', '#0ff']), 0)[
        '--str-agents__glow-w4'
      ],
    ).toBe('1');
  });

  it('tints the halo less on a dark backdrop', () => {
    expect(cssGlowPalette(blue, 1)['--str-agents__glow-halo']).not.toBe(
      cssGlowPalette(blue, 0)['--str-agents__glow-halo'],
    );
  });

  it('returns nothing for an empty palette', () => {
    expect(cssGlowPalette([], 0)).toEqual({});
  });

  it('names which rate each animation plays at', () => {
    expect(cssGlowRateKind('str-agents__glow-spin')).toBe('orbit');
    expect(cssGlowRateKind('str-agents__glow-unspin')).toBe('orbit');
    expect(cssGlowRateKind('str-agents__glow-flow')).toBe('flow');
    expect(cssGlowRateKind('str-agents__glow-unflow')).toBe('flow');
    expect(cssGlowRateKind('str-agents__glow-sway')).toBe('tempo');
    expect(cssGlowRateKind('str-agents__glow-bounce')).toBeNull();
    expect(cssGlowRateKind('str-agents__glow-ripple')).toBeNull();
  });
});
