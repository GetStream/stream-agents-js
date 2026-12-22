import type { MessageAttachment } from '@stream-io/stream-agents/chat';
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  type AgentSessionComponentFactory,
  MessageMediaView,
  UserMessageItem,
} from '../src/index.js';
import { previewMessage } from '@stream-io/stream-agents/chat';

import { ComponentFactoryProvider } from '../src/session/component-factory/context.js';
import { byLabel, click, keyDown, queryByLabel, render } from './render.js';

const photo = (
  name: string,
  extra: Partial<MessageAttachment> = {},
): MessageAttachment => ({
  kind: 'image',
  url: `https://cdn.example.com/${name}`,
  name,
  size: undefined,
  mimeType: 'image/png',
  extraData: {},
  ...extra,
});

const video = (name: string, extra: Partial<MessageAttachment> = {}) =>
  photo(name, { kind: 'video', mimeType: 'video/mp4', ...extra });

const tiles = (container: HTMLElement) => [
  ...container.querySelectorAll<HTMLButtonElement>(
    '.str-agents__message-media__tile',
  ),
];

const fire = (element: Element, type: string) =>
  act(() => {
    element.dispatchEvent(new Event(type));
  });

describe('MessageMediaView', () => {
  it('shows a photo alone at its own aspect ratio, cropping one wider than 3:1', () => {
    const { container } = render(
      <MessageMediaView
        attachments={[photo('wide.png', { width: 1200, height: 900 })]}
        role="user"
      />,
    );
    expect(byLabel(container, 'wide.png').style.width).toBe('400px');
    expect(byLabel(container, 'wide.png').style.aspectRatio).toBe('400 / 300');

    const { container: banner } = render(
      <MessageMediaView
        attachments={[photo('banner.png', { width: 4000, height: 1000 })]}
        role="user"
      />,
    );
    expect(byLabel(banner, 'banner.png').style.aspectRatio).toBe('400 / 133');
  });

  it('opens a photo alone in the viewer, with no position, and closes it', () => {
    const { container } = render(
      <MessageMediaView attachments={[photo('a.png')]} role="user" />,
    );
    click(byLabel(container, 'a.png'));
    const dialog = container.querySelector('dialog')!;
    expect(dialog.getAttribute('aria-label')).toBe('a.png');
    expect(
      dialog.querySelector('.str-agents__media-viewer__position'),
    ).toBeNull();
    expect(dialog.querySelector('.str-agents__media-viewer__nav')).toBeNull();
    expect(byLabel(dialog, 'Download').getAttribute('href')).toBe(
      'https://cdn.example.com/a.png',
    );
    click(byLabel(dialog, 'Close'));
    expect(container.querySelector('dialog')).toBeNull();
  });

  it('shows at most three tiles, the third with how many more, which opens the viewer there', () => {
    const { container } = render(
      <MessageMediaView
        attachments={['a', 'b', 'c', 'd'].map((name) => photo(`${name}.png`))}
        role="user"
      />,
    );
    expect(
      tiles(container).map((tile) => tile.getAttribute('aria-label')),
    ).toEqual(['Image 1 of 4', 'Image 2 of 4', 'Show 1 more']);
    expect(tiles(container)[2]!.textContent).toBe('+1');

    click(tiles(container)[2]!);
    const dialog = container.querySelector('dialog')!;
    expect(dialog.getAttribute('aria-label')).toBe('c.png');
    expect(
      dialog.querySelector('.str-agents__media-viewer__position')?.textContent,
    ).toBe('3 of 4');
  });

  it('moves through the images with the chevrons and the arrow keys, keeping the focus at the last one', () => {
    const { container } = render(
      <MessageMediaView
        attachments={['a', 'b', 'c'].map((name) => photo(`${name}.png`))}
        role="user"
      />,
    );
    click(tiles(container)[0]!);
    const dialog = container.querySelector('dialog')!;
    const position = () =>
      dialog.querySelector('.str-agents__media-viewer__position')?.textContent;
    expect(byLabel(dialog, 'Previous').getAttribute('aria-disabled')).toBe(
      'true',
    );

    const next = byLabel(dialog, 'Next');
    act(() => next.focus());
    click(next);
    expect(position()).toBe('2 of 3');
    keyDown(dialog, { key: 'ArrowRight' });
    expect(position()).toBe('3 of 3');
    expect(dialog.getAttribute('aria-label')).toBe('c.png');
    // Not `disabled`, which would drop the focus, and with it the arrow keys.
    expect(next.getAttribute('aria-disabled')).toBe('true');
    expect(next.hasAttribute('disabled')).toBe(false);
    expect(document.activeElement).toBe(next);
    click(next);
    expect(position()).toBe('3 of 3');
    keyDown(dialog, { key: 'ArrowRight' });
    expect(position()).toBe('3 of 3');
    keyDown(dialog, { key: 'ArrowLeft' });
    expect(position()).toBe('2 of 3');
  });

  it('is one stop for Tab, its arrow keys moving between the tiles', () => {
    const { container } = render(
      <MessageMediaView
        attachments={['a', 'b', 'c'].map((name) => photo(`${name}.png`))}
        role="user"
      />,
    );
    expect(tiles(container).map((tile) => tile.tabIndex)).toEqual([0, -1, -1]);
    act(() => tiles(container)[0]!.focus());
    keyDown(tiles(container)[0]!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tiles(container)[1]);
    expect(tiles(container).map((tile) => tile.tabIndex)).toEqual([-1, 0, -1]);
    keyDown(tiles(container)[1]!, { key: 'End' });
    expect(document.activeElement).toBe(tiles(container)[2]);
    keyDown(tiles(container)[2]!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tiles(container)[2]);
    keyDown(tiles(container)[2]!, { key: 'Home' });
    expect(document.activeElement).toBe(tiles(container)[0]);
  });

  it('names a video tile by its place, with its length on it, in a mixed row', () => {
    const { container } = render(
      <MessageMediaView
        attachments={[video('flow.mp4', { duration: 15 }), photo('a.png')]}
        role="user"
      />,
    );
    expect(
      tiles(container).map((tile) => tile.getAttribute('aria-label')),
    ).toEqual(['Video 1 of 2', 'Image 2 of 2']);
    expect(tiles(container).map((tile) => tile.textContent)).toEqual([
      '0:15',
      '',
    ]);
  });

  it('plays a video alone in place, never on its own, with its length, and offers to retry one that failed', () => {
    const play = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockImplementation(function (this: HTMLMediaElement) {
        this.dispatchEvent(new Event('play'));
        return Promise.resolve();
      });
    const load = vi
      .spyOn(HTMLMediaElement.prototype, 'load')
      .mockImplementation(() => undefined);
    try {
      const { container } = render(
        <MessageMediaView
          attachments={[
            video('flow.mp4', { duration: 15, width: 720, height: 1280 }),
          ]}
          role="user"
        />,
      );
      const element = container.querySelector('video')!;
      expect(element.autoplay).toBe(false);
      expect(element.getAttribute('src')).toBe(
        'https://cdn.example.com/flow.mp4#t=0.001',
      );
      expect(element.parentElement!.style.width).toBe('225px');
      expect(queryByLabel(container, 'Loading video')).toBeDefined();
      expect(queryByLabel(container, 'Play video')).toBeUndefined();

      fire(element, 'loadedmetadata');
      expect(
        container.querySelector('.str-agents__message-media__badge')
          ?.textContent,
      ).toBe('0:15');
      click(byLabel(container, 'Play video'));
      expect(play).toHaveBeenCalledTimes(1);
      expect(queryByLabel(container, 'Pause video')).toBeDefined();
      expect(
        container.querySelector('.str-agents__message-media__badge')
          ?.textContent,
      ).toBe('0:00');
      fire(element, 'ended');
      expect(
        container.querySelector('.str-agents__message-media__badge')
          ?.textContent,
      ).toBe('0:15');

      fire(element, 'error');
      click(byLabel(container, 'Retry loading video'));
      expect(load).toHaveBeenCalledTimes(1);
      expect(queryByLabel(container, 'Loading video')).toBeDefined();
    } finally {
      play.mockRestore();
      load.mockRestore();
    }
  });

  it('says how far a playing video is, and stops it out of view or as another plays', () => {
    const pause = vi
      .spyOn(HTMLMediaElement.prototype, 'pause')
      .mockImplementation(function (this: HTMLMediaElement) {
        this.dispatchEvent(new Event('pause'));
      });
    let leave = () => {};
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(seen: (entries: { isIntersecting: boolean }[]) => void) {
          leave = () => act(() => seen([{ isIntersecting: false }]));
        }
        observe() {}
        disconnect() {}
      },
    );
    try {
      const { container } = render(
        <>
          {['a.mp4', 'b.mp4'].map((name) => (
            <MessageMediaView
              attachments={[video(name, { duration: 15 })]}
              key={name}
              role="user"
            />
          ))}
        </>,
      );
      const [first, second] = container.querySelectorAll('video');
      const badge = () =>
        container.querySelector('.str-agents__message-media__badge')
          ?.textContent;
      // Its first frame is no progress.
      fire(first!, 'loadedmetadata');
      fire(first!, 'timeupdate');
      expect(badge()).toBe('0:15');

      Object.defineProperty(first, 'paused', { value: false });
      fire(first!, 'play');
      Object.defineProperty(first, 'currentTime', { value: 4.2 });
      fire(first!, 'timeupdate');
      expect(badge()).toBe('0:04');

      fire(second!, 'play');
      expect(pause.mock.contexts).toEqual([first]);
      expect(queryByLabel(container, 'Pause video')).toBeUndefined();
      leave();
      expect(pause.mock.contexts).toEqual([first, second]);
    } finally {
      pause.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('moves between the pictures of the viewer with a swipe', () => {
    const { container } = render(
      <MessageMediaView
        attachments={['a', 'b'].map((name) => photo(`${name}.png`))}
        role="user"
      />,
    );
    click(tiles(container)[0]!);
    const dialog = container.querySelector('dialog')!;
    const stage = dialog.querySelector('.str-agents__media-viewer__stage')!;
    const swipe = (toX: number, toY = 0) => {
      const at = (type: string, touches: object) =>
        act(() => {
          stage.dispatchEvent(
            Object.assign(new Event(type, { bubbles: true }), touches),
          );
        });
      at('touchstart', { touches: [{ clientX: 200, clientY: 0 }] });
      at('touchend', { changedTouches: [{ clientX: toX, clientY: toY }] });
      return dialog.getAttribute('aria-label');
    };
    // Too short, or more down than across.
    expect(swipe(170)).toBe('a.png');
    expect(swipe(120, 200)).toBe('a.png');
    expect(swipe(120)).toBe('b.png');
    expect(swipe(280)).toBe('a.png');
  });

  it('shows nothing of a URL it refuses', () => {
    const { container } = render(
      <MessageMediaView
        attachments={[photo('x.png', { url: 'javascript:alert(1)' })]}
        role="user"
      />,
    );
    expect(container.innerHTML).toBe('');
  });

  it('is replaced through the MessageMedia slot', () => {
    const Mine = ({
      attachments,
    }: {
      attachments: readonly MessageAttachment[];
    }) => <p className="mine">{attachments.length} media</p>;
    const overrides: Partial<AgentSessionComponentFactory> = {
      MessageMedia: Mine,
    };
    const { container } = render(
      <ComponentFactoryProvider componentFactory={overrides}>
        <UserMessageItem
          attachments={[photo('a.png'), photo('b.png')]}
          message={previewMessage({ id: 'q', role: 'user', text: 'Look' })}
          text="Look"
        />
      </ComponentFactoryProvider>,
    );
    expect(container.querySelector('.mine')?.textContent).toBe('2 media');
  });
});
