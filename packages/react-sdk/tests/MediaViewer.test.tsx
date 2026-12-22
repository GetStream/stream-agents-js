import type { MessageAttachment } from '@stream-io/stream-agents/chat';
import { act, StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MediaViewer } from '../src/index.js';
import { byLabel, click, keyDown, render } from './render.js';

const photos = (...names: string[]): MessageAttachment[] =>
  names.map((name) => ({
    kind: 'image',
    url: `https://cdn.example.com/${name}`,
    name,
    size: undefined,
    mimeType: 'image/png',
    extraData: {},
  }));

/** The media queries that match, such as a phone's `(pointer: coarse)`. */
const matching = (...queries: string[]) =>
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) =>
      ({
        matches: queries.includes(query),
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList,
  );

const setUp = (items = photos('a.png', 'b.png', 'c.png'), startIndex = 0) => {
  const onClose = vi.fn();
  const { container, unmount } = render(
    <MediaViewer items={items} onClose={onClose} startIndex={startIndex} />,
  );
  const dialog = container.querySelector('dialog')!;
  const stage = dialog.querySelector<HTMLElement>(
    '.str-agents__media-viewer__stage',
  )!;
  const pointer = (type: string, clientX: number, clientY = 0, init = {}) =>
    act(() => {
      stage.dispatchEvent(
        Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
          button: 0,
          clientX,
          clientY,
          isPrimary: true,
          pointerId: 1,
          ...init,
        }),
      );
    });
  return {
    container,
    dialog,
    onClose,
    pointer,
    shown: () => dialog.getAttribute('aria-label'),
    slide: (name: string) =>
      dialog
        .querySelector(`img[src$="${name}"]`)!
        .closest<HTMLElement>('.str-agents__media-viewer__slide')!.style,
    stage,
    unmount,
  };
};

beforeEach(() => {
  vi.useFakeTimers();
  // Each picture takes 300 pixels across.
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(300);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('MediaViewer', () => {
  it('moves to the next picture as a drag across lets go, and stays for a short one or one down', () => {
    const { pointer, shown } = setUp(photos('a.png', 'b.png'));
    const drag = (toX: number, toY = 0) => {
      pointer('pointerdown', 200);
      pointer('pointermove', toX, toY);
      pointer('pointerup', toX, toY);
      return shown();
    };
    expect(drag(170)).toBe('a.png');
    expect(drag(120, 200)).toBe('a.png');
    expect(drag(120)).toBe('b.png');
    expect(drag(280)).toBe('a.png');
  });

  it('takes the picture along with the finger, the next one beside it, and a third as far past the last', () => {
    const { pointer, slide } = setUp(photos('a.png', 'b.png'));
    expect(slide('b.png').opacity).toBe('0');
    pointer('pointerdown', 200);
    pointer('pointermove', 160);
    expect(slide('a.png').translate).toBe('-40px');
    // 24 pixels between them.
    expect(slide('b.png').translate).toBe('284px');
    expect(slide('b.png').opacity).toBe('0.5');
    pointer('pointermove', 100);
    expect(slide('b.png').opacity).toBe('1');

    pointer('pointermove', 260);
    expect(slide('a.png').translate).toBe('20px');
    pointer('pointercancel', 260);
    expect(slide('a.png').translate).toBe('0px');
  });

  it('puts the pictures 16 pixels apart on a phone', () => {
    matching('(pointer: coarse)');
    const { pointer, slide } = setUp();
    pointer('pointerdown', 200);
    pointer('pointermove', 160);
    expect(slide('b.png').translate).toBe('276px');
  });

  it('slides the next picture in from beside the one shown', () => {
    const { dialog, slide } = setUp();
    const animate = vi.fn(() => ({ cancel: vi.fn() }) as unknown as Animation);
    for (const element of dialog.querySelectorAll<HTMLElement>(
      '.str-agents__media-viewer__slide',
    )) {
      element.animate = animate;
    }
    click(byLabel(dialog, 'Next'));
    const moves = (
      animate.mock.calls as unknown as [Keyframe[], KeyframeAnimationOptions][]
    ).map(([frames, options]) => [
      frames[0]!.translate,
      frames.at(-1)!.translate,
      options.duration,
    ]);
    expect(moves).toEqual([
      ['0px', '-324px', 240],
      ['324px', '0px', 240],
    ]);
    expect(slide('b.png').translate).toBe('0px');
  });

  it('leaves two fingers, which zoom, and a press that did not move to the page', () => {
    const { onClose, pointer, shown, stage } = setUp();
    pointer('pointerdown', 200);
    pointer('pointerdown', 250, 0, { isPrimary: false, pointerId: 2 });
    pointer('pointermove', 100);
    pointer('pointerup', 100);
    expect(shown()).toBe('a.png');

    // The click that ends a drag beside the picture is no press beside it.
    pointer('pointerdown', 200);
    pointer('pointermove', 100);
    pointer('pointerup', 100);
    click(stage);
    act(() => vi.runAllTimers());
    expect(onClose).not.toHaveBeenCalled();
    pointer('pointerdown', 200);
    pointer('pointerup', 200);
    click(stage);
    act(() => vi.runAllTimers());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('moves one picture for each sideways scroll, however long it runs on', () => {
    const { shown, slide, stage } = setUp();
    const wheel = (deltaX: number, deltaY = 0) => {
      const event = Object.assign(
        new Event('wheel', { bubbles: true, cancelable: true }),
        { ctrlKey: false, deltaMode: 0, deltaX, deltaY },
      );
      act(() => {
        stage.dispatchEvent(event);
      });
      return event.defaultPrevented;
    };
    expect(wheel(2, 40)).toBe(false);
    expect(wheel(30)).toBe(true);
    expect(slide('a.png').translate).toBe('-30px');
    // Too short: it goes back.
    act(() => vi.advanceTimersByTime(200));
    expect(slide('a.png').translate).toBe('0px');
    expect(shown()).toBe('a.png');

    for (const delta of [30, 60, 50, 40, 30, 20, 10, 5]) {
      wheel(delta);
    }
    expect(shown()).toBe('b.png');
    act(() => vi.advanceTimersByTime(200));
    wheel(90);
    expect(shown()).toBe('c.png');
  });

  it('shrinks away as it closes, and says so once it has', () => {
    const { dialog, onClose } = setUp();
    keyDown(dialog, { key: 'Escape' });
    click(byLabel(dialog, 'Close'));
    expect(dialog.hasAttribute('data-closing')).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(200));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('says it closed when the browser closes it by itself', () => {
    const { dialog, onClose } = setUp();
    dialog.removeAttribute('open');
    act(() => {
      dialog.dispatchEvent(new Event('close'));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on a phone's back gesture, rather than leaving the page", () => {
    matching('(pointer: coarse)');
    history.replaceState({ app: 1 }, '');
    const push = vi.spyOn(history, 'pushState');
    const back = vi.spyOn(history, 'back').mockImplementation(() => undefined);
    const { onClose, unmount } = setUp();
    // An entry of its own, with what the app's router keeps in its state.
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0]![0]).toMatchObject({ app: 1 });
    history.replaceState({ app: 1 }, '');
    act(() => {
      window.dispatchEvent(new Event('popstate'));
    });
    act(() => vi.advanceTimersByTime(200));
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();
    act(() => vi.runAllTimers());
    expect(back).not.toHaveBeenCalled();
  });

  it('takes its history entry back when closed another way, unless the app went on from it', () => {
    matching('(pointer: coarse)');
    const back = vi.spyOn(history, 'back').mockImplementation(() => undefined);
    const closed = setUp();
    closed.unmount();
    act(() => vi.runAllTimers());
    expect(back).toHaveBeenCalledTimes(1);

    const left = setUp();
    history.pushState({ app: 2 }, '');
    left.unmount();
    act(() => vi.runAllTimers());
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('adds one history entry in strict mode, and none with a mouse', () => {
    const push = vi.spyOn(history, 'pushState');
    const back = vi.spyOn(history, 'back').mockImplementation(() => undefined);
    setUp();
    expect(push).not.toHaveBeenCalled();

    matching('(pointer: coarse)');
    render(
      <StrictMode>
        <MediaViewer items={photos('a.png')} onClose={() => undefined} />
      </StrictMode>,
    );
    act(() => vi.runAllTimers());
    expect(push).toHaveBeenCalledTimes(1);
    expect(back).not.toHaveBeenCalled();
  });
});
