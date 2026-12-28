// Ported from stream-chat-react's VoiceVisualization tests.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  VoiceGlow,
  VoiceIndicator,
  type VoiceIndicatorProps,
  VoiceWave,
} from '../src/voice.js';
import { click, render } from './render.js';

// The test DOM has no WebGL: a fake renderer stands in, recording the bounce it draws each frame,
// and tests can make it fail to start or lose its context.
const webgl = vi.hoisted(() => ({
  create: vi.fn(),
  drawnScales: [] as number[],
  lose: () => undefined as void,
}));
vi.mock('../src/voice/renderers/glowWebGLRenderer.js', () => ({
  createGlowWebGLRenderer: (canvas: HTMLCanvasElement, onLost: () => void) =>
    webgl.create(canvas, onLost),
}));

type Recorded = { args: unknown[]; name: string };

/** A 2D context that records every call and every property it is given. */
const createFakeContext = (calls: Recorded[]) =>
  new Proxy({} as Record<string | symbol, unknown>, {
    get(target, name) {
      if (name in target) return target[name];
      const fn = (...args: unknown[]) => {
        calls.push({ args, name: String(name) });
        if (
          name === 'createLinearGradient' ||
          name === 'createRadialGradient'
        ) {
          return {
            addColorStop: (offset: number, color: string) =>
              calls.push({ args: [offset, color], name: 'addColorStop' }),
          };
        }
        return undefined;
      };
      target[name] = fn;
      return fn;
    },
    set(target, name, value) {
      calls.push({ args: [value], name: `set ${String(name)}` });
      target[name] = value;
      return true;
    },
  });

const visualsOf = (container: ParentNode) => [
  ...container.querySelectorAll<HTMLElement>('[role="img"]'),
];

const visualOf = (container: ParentNode) => {
  const visuals = visualsOf(container);
  expect(visuals).toHaveLength(1);
  return visuals[0]!;
};

const canvasOf = (root: HTMLElement) =>
  root.querySelector('canvas') as HTMLCanvasElement;

const pointerUp = (element: Element, clientX: number, clientY: number) =>
  act(() => {
    element.dispatchEvent(
      new PointerEvent('pointerup', { bubbles: true, clientX, clientY }),
    );
  });

const placeAt200 = (element: HTMLElement) =>
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({
    bottom: 200,
    height: 200,
    left: 0,
    right: 200,
    top: 0,
    width: 200,
    x: 0,
    y: 0,
  } as DOMRect);

describe('VoiceWave and VoiceGlow', () => {
  let frames: FrameRequestCallback[];
  let now: number;
  let calls: Recorded[];

  const step = (count = 1) => {
    for (let i = 0; i < count; i++) {
      const pending = frames;
      frames = [];
      now += 1000 / 60;
      act(() => pending.forEach((callback) => callback(now)));
    }
  };

  beforeEach(() => {
    frames = [];
    now = 1000;
    calls = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.push(callback);
      return frames.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(
      () => undefined,
    );
    // The test DOM lays nothing out; the renderers draw nothing in a box with no size.
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(200);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200);
    webgl.drawnScales = [];
    webgl.create.mockReset();
    webgl.create.mockImplementation(
      (_canvas: HTMLCanvasElement, onLost: () => void) => {
        webgl.lose = onLost;
        return {
          dispose: vi.fn(),
          draw: ({ driver }: { driver: { scale: number } }) =>
            webgl.drawnScales.push(driver.scale),
        };
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement, type: string) {
        return type === '2d' ? (createFakeContext(calls) as never) : null;
      } as never,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('names the visualization and its state, and follows a state change', () => {
    const { container, rerender } = render(<VoiceWave state="idle" />);
    expect(visualOf(container).getAttribute('aria-label')).toBe(
      'Voice agent: Ready',
    );

    rerender(<VoiceWave state="speaking" />);
    const wave = visualOf(container);
    expect(wave.getAttribute('aria-label')).toBe('Voice agent: Speaking');
    expect(wave.getAttribute('data-state')).toBe('speaking');
  });

  it('renders a hidden canvas inside its root classes and passes div props through', () => {
    const { container } = render(
      <>
        <VoiceWave className="custom" data-testid="wave" state="listening" />
        <VoiceGlow state="thinking" style={{ width: 100 }} />
      </>,
    );
    const wave = container.querySelector('[data-testid="wave"]') as HTMLElement;
    for (const name of [
      'str-agents__voice-visualization',
      'str-agents__voice-wave',
      'custom',
    ]) {
      expect(wave.classList.contains(name)).toBe(true);
    }
    expect(wave.querySelector('canvas')?.getAttribute('aria-hidden')).toBe(
      'true',
    );
    const glow = container.querySelector(
      '.str-agents__voice-glow',
    ) as HTMLElement;
    expect(glow.style.width).toBe('100px');
  });

  it('reads the audio level once a frame', () => {
    const audioLevel = vi.fn(() => 0.5);
    render(<VoiceWave audioLevel={audioLevel} state="speaking" />);
    step();
    audioLevel.mockClear();

    step(3);

    expect(audioLevel).toHaveBeenCalledTimes(3);
  });

  it('keeps animating with an audio level that is not a number', () => {
    render(<VoiceWave audioLevel={() => Number.NaN} state="speaking" />);
    step(3);
    expect(calls.filter((call) => call.name === 'clearRect').length).toBe(3);
  });

  it('draws the theme color when no colors are given, and the colors when they are', () => {
    const { rerender } = render(
      <VoiceWave
        state="idle"
        style={{ color: 'rgb(255, 0, 0)', height: 50, width: 100 }}
      />,
    );
    step();
    const stops = () =>
      calls
        .filter((call) => call.name === 'addColorStop')
        .map((call) => call.args[1]);
    expect(
      stops().some((color) => String(color).startsWith('rgba(255, 0, 0,')),
    ).toBe(true);

    calls.length = 0;
    rerender(
      <VoiceWave
        colors={['#00ff00']}
        state="idle"
        style={{ color: 'rgb(255, 0, 0)', height: 50, width: 100 }}
      />,
    );
    // The palette eases toward the new color.
    step(120);
    calls.length = 0;
    step();
    expect(
      stops().some((color) => String(color).startsWith('rgba(0, 255, 0,')),
    ).toBe(true);
  });

  it('keeps its colors while the person talks, unless it is given others for that', () => {
    /** The colors it settles on, without how strong each is drawn. */
    const drawn = (props: Partial<VoiceIndicatorProps>) => {
      const { unmount } = render(
        <VoiceIndicator label="" state="speaking" visual="wave" {...props} />,
      );
      step(240);
      calls.length = 0;
      step();
      unmount();
      return new Set(
        calls
          .filter((call) => call.name === 'addColorStop')
          .map((call) => String(call.args[1]).replace(/,[^,]*\)$/, '')),
      );
    };

    expect(drawn({ state: 'listening' })).toEqual(drawn({}));
    const colors = ['#00ff00'];
    expect(drawn({ colors, state: 'listening' })).toEqual(drawn({ colors }));
    expect(
      drawn({
        colors,
        listeningColors: ['#0000ff'],
        state: 'listening',
      }),
    ).toEqual(drawn({ colors: ['#0000ff'] }));
  });

  it('bounces on a tap inside the globe and still lets a parent handle the click', () => {
    const onClick = vi.fn();
    const onPointerUp = vi.fn();
    const { container } = render(
      <div onClick={onClick}>
        <VoiceGlow onPointerUp={onPointerUp} state="idle" />
      </div>,
    );
    const glow = visualOf(container);
    placeAt200(glow);
    step();

    pointerUp(glow, 100, 100);
    click(glow);
    webgl.drawnScales = [];
    step(3);

    expect(onPointerUp).toHaveBeenCalledTimes(1);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(Math.min(...webgl.drawnScales)).toBeLessThan(1);
  });

  it('ignores a tap outside the globe', () => {
    const { container } = render(<VoiceGlow state="idle" />);
    const glow = visualOf(container);
    placeAt200(glow);
    step();

    pointerUp(glow, 2, 2);
    webgl.drawnScales = [];
    step(3);

    expect(webgl.drawnScales.every((scale) => scale === 1)).toBe(true);
  });

  it('draws the glow with WebGL by default', () => {
    const { container } = render(<VoiceGlow state="speaking" />);
    step();

    expect(webgl.create).toHaveBeenCalledTimes(1);
    expect(visualOf(container).getAttribute('data-rendering')).toBe('webgl');
    expect(webgl.drawnScales.length).toBeGreaterThan(0);
  });

  it('falls back to CSS when WebGL is unavailable', () => {
    webgl.create.mockReturnValue(null);
    const { container } = render(<VoiceGlow state="speaking" />);

    expect(visualOf(container).getAttribute('data-rendering')).toBe('css');
    expect(container.querySelector('canvas')).toBeNull();
  });

  it('falls back to CSS when the WebGL context is lost', () => {
    const { container } = render(<VoiceGlow state="speaking" />);
    step();
    expect(visualOf(container).getAttribute('data-rendering')).toBe('webgl');

    act(() => webgl.lose());

    expect(visualOf(container).getAttribute('data-rendering')).toBe('css');
  });

  it('never starts WebGL when told to draw with CSS', () => {
    render(<VoiceGlow rendering="css" state="speaking" />);

    expect(webgl.create).not.toHaveBeenCalled();
  });

  it('renders its labelled root even where no canvas context exists', () => {
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
    webgl.create.mockReturnValue(null);

    const glow = render(<VoiceGlow state="connecting" />).container;
    const wave = render(<VoiceWave state="connecting" />).container;

    expect([...visualsOf(glow), ...visualsOf(wave)]).toHaveLength(2);
    expect(frames).toHaveLength(0);
  });

  it('draws the soft glow at 1x and the sharp wave at up to 3x', () => {
    vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(4);
    const { container } = render(
      <>
        <VoiceGlow state="idle" />
        <VoiceWave state="idle" />
      </>,
    );
    const [glow, wave] = visualsOf(container).map(canvasOf);

    expect([glow!.width, glow!.height]).toEqual([200, 200]);
    expect([wave!.width, wave!.height]).toEqual([600, 600]);
  });

  it.each([
    // 0.6% of the shorter side: 600 device pixels at 3x.
    [3, 3.6],
    // Never under 1.5 device pixels: 0.6% of 200 is 1.2.
    [1, 1.5],
  ])(
    'strokes the wave as thick as on Android and iOS at %sx',
    (ratio, lineWidth) => {
      vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(ratio);
      render(<VoiceWave state="idle" />);
      step();

      const widths = calls
        .filter((call) => call.name === 'set lineWidth')
        .map((call) => call.args[0]);
      expect(widths.at(-1)).toBeCloseTo(lineWidth, 5);
    },
  );

  it('follows a change of pixel ratio alone, as on a move to another monitor', () => {
    const ratio = vi
      .spyOn(window, 'devicePixelRatio', 'get')
      .mockReturnValue(1);
    const queries = new Map<string, () => void>();
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          addEventListener: (_: string, listener: () => void) =>
            queries.set(query, listener),
          matches: false,
          media: query,
          removeEventListener: () => queries.delete(query),
        }) as unknown as MediaQueryList,
    );
    const { container } = render(<VoiceWave state="idle" />);
    const canvas = canvasOf(visualOf(container));
    expect(canvas.width).toBe(200);

    ratio.mockReturnValue(2);
    act(() => queries.get('(resolution: 1dppx)')?.());

    expect(canvas.width).toBe(400);
    // It now watches for the next change, from the new ratio.
    expect(queries.has('(resolution: 2dppx)')).toBe(true);
    expect(queries.has('(resolution: 1dppx)')).toBe(false);
  });

  it('fades the canvas in once its first frame is drawn', () => {
    const { container } = render(<VoiceGlow state="idle" />);
    const canvas = canvasOf(visualOf(container));
    expect(canvas.hasAttribute('data-ready')).toBe(false);

    step();

    expect(canvas.getAttribute('data-ready')).toBe('true');
  });

  it('never marks a canvas ready that cannot be drawn on', () => {
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
    const { container } = render(<VoiceWave state="idle" />);
    step();

    expect(canvasOf(visualOf(container)).hasAttribute('data-ready')).toBe(
      false,
    );
  });

  it('takes the pointer only on the shape and hands it to the root', () => {
    const onClick = vi.fn();
    const { container } = render(
      <>
        <VoiceWave onClick={onClick} state="idle" />
        <VoiceGlow state="idle" />
      </>,
    );
    const hits = container.querySelectorAll(
      '.str-agents__voice-visualization__hit',
    );
    expect(hits).toHaveLength(2);
    hits.forEach((hit) => expect(hit.getAttribute('aria-hidden')).toBe('true'));

    const glow = visualsOf(container)[1]!;
    placeAt200(glow);
    step();
    pointerUp(hits[1]!, 100, 100);
    webgl.drawnScales = [];
    step(3);
    expect(Math.min(...webgl.drawnScales)).toBeLessThan(1);

    click(hits[0]!);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('stops the loop on unmount', () => {
    const { unmount } = render(<VoiceWave state="idle" />);
    step();

    unmount();

    expect(window.cancelAnimationFrame).toHaveBeenCalled();
  });
});
