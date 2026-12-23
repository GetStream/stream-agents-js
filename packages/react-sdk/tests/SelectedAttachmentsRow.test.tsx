import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  type ComposerAttachment,
  SelectedAttachmentsRow,
} from '../src/index.js';
import { byLabel, click, keyDown, render } from './render.js';

const attachment = (id: string, file: File): ComposerAttachment => ({
  id,
  file,
});
const picture = (id: string, name = `${id}.png`) =>
  attachment(id, new File(['x'], name, { type: 'image/png' }));
const notes = (id: string, name = 'notes.txt', size = 2048) =>
  attachment(
    id,
    new File([new Uint8Array(size)], name, { type: 'text/plain' }),
  );

// The browser's object URLs, as a fixture that hands out numbered URLs and records which were let go.
const objectURLs = { made: [] as string[], revoked: [] as string[] };
const { createObjectURL, revokeObjectURL } = URL;

describe('SelectedAttachmentsRow', () => {
  beforeEach(() => {
    objectURLs.made = [];
    objectURLs.revoked = [];
    URL.createObjectURL = () => {
      const url = `blob:test/${objectURLs.made.length + 1}`;
      objectURLs.made.push(url);
      return url;
    };
    URL.revokeObjectURL = (url: string) => {
      objectURLs.revoked.push(url);
    };
  });
  afterEach(() => {
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
  });

  it('fades the edges with more files beyond them, as it scrolls', () => {
    const { container } = render(
      <SelectedAttachmentsRow
        attachments={['a', 'b', 'c', 'd'].map((id) => picture(id))}
        onRemove={() => {}}
      />,
    );
    const row = container.querySelector<HTMLElement>(
      '.str-agents__attachment-preview',
    )!;
    expect(row.hasAttribute('data-more-after')).toBe(false);
    // Four thumbnails in room for two and a bit.
    Object.defineProperties(row, {
      clientWidth: { configurable: true, value: 150 },
      scrollWidth: { configurable: true, value: 260 },
    });
    const scrollTo = (left: number) =>
      act(() => {
        row.scrollLeft = left;
        row.dispatchEvent(new Event('scroll'));
      });
    scrollTo(0);
    expect(row.hasAttribute('data-more-after')).toBe(true);
    expect(row.hasAttribute('data-more-before')).toBe(false);
    scrollTo(50);
    expect(row.hasAttribute('data-more-after')).toBe(true);
    expect(row.hasAttribute('data-more-before')).toBe(true);
    scrollTo(110);
    expect(row.hasAttribute('data-more-after')).toBe(false);
    expect(row.hasAttribute('data-more-before')).toBe(true);
  });

  it('shows a picture as a thumbnail named by its file, without its name below', () => {
    const { container } = render(
      <SelectedAttachmentsRow
        attachments={[picture('p1', 'boarding.png')]}
        onRemove={() => undefined}
      />,
    );

    const image = container.querySelector('img');
    expect(image?.getAttribute('src')).toBe('blob:test/1');
    expect(image?.getAttribute('alt')).toBe('boarding.png');
    expect(
      container.querySelector('.str-agents__attachment-preview__file-name'),
    ).toBeNull();
  });

  // Regression: the size showed in units of 1000 ("2.6MB" for 2.5 MiB), unlike the sent message's.
  it('shows another file as a card with its name and its size as a sent message shows it', () => {
    const { container } = render(
      <SelectedAttachmentsRow
        attachments={[
          notes('f1', 'notes.txt', 2048),
          notes('f2', 'slides.txt', 2.5 * 1024 * 1024),
        ]}
        onRemove={() => undefined}
      />,
    );

    expect(
      container.querySelector('.str-agents__attachment-preview__file-name')
        ?.textContent,
    ).toBe('notes.txt');
    expect(
      [
        ...container.querySelectorAll(
          '.str-agents__attachment-preview__file-size',
        ),
      ].map((size) => size.textContent),
    ).toEqual(['2.00 kB', '2.50 MB']);
    expect(container.querySelector('img')).toBeNull();
    expect(objectURLs.made).toEqual([]);
  });

  it("shows a file's type in its color, with its extension where that fits", () => {
    const { container } = render(
      <SelectedAttachmentsRow
        attachments={[
          'Report.PDF',
          'letter.docx',
          'notes.txt',
          'sums.numbers',
          'README',
        ].map((name) => notes(name, name))}
        onRemove={() => undefined}
      />,
    );

    const icons = [
      ...container.querySelectorAll('.str-agents__file-type-icon'),
    ];
    expect(icons.map((icon) => icon.textContent)).toEqual([
      'pdf',
      'docx',
      'txt',
      '',
      '',
    ]);
    const colors = icons.map((icon) =>
      icon.querySelector('path')?.getAttribute('fill'),
    );
    expect(new Set(colors.slice(0, 3)).size).toBe(3);
    expect(new Set(colors.slice(2)).size).toBe(1);
  });

  it('names a file without a name Unknown file name', () => {
    const { container } = render(
      <SelectedAttachmentsRow
        attachments={[notes('f1', '')]}
        onRemove={() => undefined}
      />,
    );

    expect(
      container.querySelector('.str-agents__attachment-preview__file-name')
        ?.textContent,
    ).toBe('Unknown file name');
    expect(byLabel(container, 'Remove Unknown file name')).toBeDefined();
  });

  it('removes the file whose button is pressed', () => {
    const removed: string[] = [];
    const { container } = render(
      <SelectedAttachmentsRow
        attachments={[picture('p1', 'a.png'), notes('f1', 'b.txt')]}
        onRemove={(id) => removed.push(id)}
      />,
    );

    click(byLabel(container, 'Remove b.txt'));
    expect(removed).toEqual(['f1']);
  });

  it('shows no row while nothing is picked', () => {
    const { container } = render(
      <SelectedAttachmentsRow attachments={[]} onRemove={() => undefined} />,
    );

    expect(
      container.querySelector('.str-agents__attachment-preview'),
    ).toBeNull();
    expect(container.querySelector('[role="status"]')?.textContent).toBe('');
  });

  it('tells a screen reader how many photos are attached, and of one removed, and pops the new ones in', () => {
    const first = picture('p1', 'boarding.png');
    const second = picture('p2');
    const third = picture('p3');
    const { container, rerender } = render(
      <SelectedAttachmentsRow
        attachments={[first]}
        onRemove={() => undefined}
      />,
    );
    const status = () =>
      container.querySelector('[role="status"]')?.textContent;
    // What was there from the start was not added just now.
    expect(status()).toBe('');

    rerender(
      <SelectedAttachmentsRow
        attachments={[first, second, third]}
        onRemove={() => undefined}
      />,
    );
    // How many there are now, as the composer says on React Native too.
    expect(status()).toBe('3 photos attached');
    const items = [
      ...container.querySelectorAll<HTMLElement>(
        '.str-agents__attachment-preview__item',
      ),
    ];
    expect(items.map((item) => item.hasAttribute('data-arriving'))).toEqual([
      false,
      true,
      true,
    ]);
    expect(items[2]!.style.getPropertyValue('--str-agents__index')).toBe('1');

    rerender(
      <SelectedAttachmentsRow
        attachments={[second, third]}
        onRemove={() => undefined}
      />,
    );
    expect(status()).toBe('boarding.png removed');

    // The same words again are a new line, which a screen reader reads again.
    const line = container.querySelector('[role="status"] > span');
    rerender(
      <SelectedAttachmentsRow
        attachments={[second, third, picture('p4')]}
        onRemove={() => undefined}
      />,
    );
    const first4 = container.querySelector('[role="status"] > span');
    rerender(
      <SelectedAttachmentsRow
        attachments={[second, third, picture('p5')]}
        onRemove={() => undefined}
      />,
    );
    expect(status()).toBe('3 photos attached');
    expect(container.querySelector('[role="status"] > span')).not.toBe(first4);
    expect(first4).not.toBe(line);
  });

  it('counts files, not photos, once there is a file among them', () => {
    const { container, rerender } = render(
      <SelectedAttachmentsRow
        attachments={[picture('p1')]}
        onRemove={() => undefined}
      />,
    );
    const file = new File(['%PDF'], 'a.pdf', { type: 'application/pdf' });
    rerender(
      <SelectedAttachmentsRow
        attachments={[picture('p1'), { id: 'f1', file }]}
        onRemove={() => undefined}
      />,
    );
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      '2 files attached',
    );
  });

  it('moves between the remove buttons with the arrow keys', () => {
    const { container } = render(
      <SelectedAttachmentsRow
        attachments={[picture('p1'), picture('p2'), picture('p3')]}
        onRemove={() => undefined}
      />,
    );
    const buttons = [
      ...container.querySelectorAll<HTMLButtonElement>(
        '.str-agents__attachment-preview__delete-button',
      ),
    ];
    act(() => buttons[0]!.focus());
    keyDown(buttons[0]!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(buttons[1]);
    keyDown(buttons[1]!, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(buttons[0]);
    // The first stays where it is.
    keyDown(buttons[0]!, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(buttons[0]);
  });

  it('says a picture that could not be read, by its place among them', () => {
    const { container } = render(
      <SelectedAttachmentsRow
        attachments={[
          { ...picture('p1', 'broken.png'), status: 'failed' },
          picture('p2'),
        ]}
        onRemove={() => undefined}
      />,
    );
    const [broken, fine] = container.querySelectorAll(
      '.str-agents__attachment-preview__item',
    );
    expect(broken!.hasAttribute('data-failed')).toBe(true);
    expect(fine!.hasAttribute('data-failed')).toBe(false);
    expect(
      broken!.querySelector('.str-agents__attachment-preview__file-size')
        ?.textContent,
    ).toBe('Photo 1 of 2 failed to load');
  });

  it("makes one object URL per picture, lets go of a removed one's, and of the rest when it leaves", () => {
    const first = picture('p1');
    const second = picture('p2');
    const { container, rerender, unmount } = render(
      <SelectedAttachmentsRow
        attachments={[first, second]}
        onRemove={() => undefined}
      />,
    );
    rerender(
      <SelectedAttachmentsRow
        attachments={[first, second]}
        onRemove={() => undefined}
      />,
    );
    expect(objectURLs.made).toEqual(['blob:test/1', 'blob:test/2']);

    rerender(
      <SelectedAttachmentsRow
        attachments={[second]}
        onRemove={() => undefined}
      />,
    );
    expect(objectURLs.revoked).toEqual(['blob:test/1']);
    expect(container.querySelector('img')?.getAttribute('src')).toBe(
      'blob:test/2',
    );

    unmount();
    expect(objectURLs.revoked).toEqual(['blob:test/1', 'blob:test/2']);
  });
});
