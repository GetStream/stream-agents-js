import type { MessageAttachment } from '@stream-io/stream-agents/chat';
import { act } from 'react';
import { describe, expect, it } from 'vitest';

import { AIMessageAttachmentView, MediaViewer } from '../src/index.js';
import { byLabel, click, render, waitFor } from './render.js';

const attachment = (
  fields: Partial<MessageAttachment> & Pick<MessageAttachment, 'kind'>,
): MessageAttachment => ({
  url: undefined,
  name: undefined,
  size: undefined,
  mimeType: undefined,
  extraData: {},
  ...fields,
});

describe('AIMessageAttachmentView', () => {
  it('shows a picture as a thumbnail, named by its file, that opens it', () => {
    const { container } = render(
      <AIMessageAttachmentView
        attachment={attachment({
          kind: 'image',
          url: 'https://cdn.example.com/boarding.png',
          name: 'boarding.png',
        })}
      />,
    );

    const link = container.querySelector('a');
    expect(link?.getAttribute('href')).toBe(
      'https://cdn.example.com/boarding.png',
    );
    expect(link?.rel).toBe('noopener noreferrer');
    expect(link?.querySelector('img')?.getAttribute('alt')).toBe(
      'boarding.png',
    );
  });

  it('shows a picture sent as a data URL', () => {
    const url = 'data:image/png;base64,iVBORw0KGgo=';
    const { container } = render(
      <AIMessageAttachmentView
        attachment={attachment({ kind: 'image', url })}
      />,
    );

    expect(container.querySelector('img')?.getAttribute('src')).toBe(url);
    expect(container.querySelector('img')?.getAttribute('alt')).toBe('Image');
  });

  it('puts no javascript: or data:text/html URL in a link or an image', () => {
    const { container } = render(
      <>
        <AIMessageAttachmentView
          attachment={attachment({
            kind: 'image',
            url: 'javascript:alert(1)',
            name: 'cat.png',
          })}
        />
        <AIMessageAttachmentView
          attachment={attachment({
            kind: 'file',
            url: 'data:text/html,<script>alert(1)</script>',
            name: 'invoice.html',
          })}
        />
        <AIMessageAttachmentView
          attachment={attachment({
            kind: 'video',
            url: 'JAVASCRIPT:alert(1)',
            name: 'clip.mp4',
          })}
        />
      </>,
    );

    expect(container.querySelectorAll('a, img, video, audio')).toHaveLength(0);
    expect(container.innerHTML).not.toMatch(/javascript:|data:text/i);
    expect(
      [
        ...container.querySelectorAll(
          '.str-agents__message-attachment__file-name',
        ),
      ].map((name) => name.textContent),
    ).toEqual(['cat.png', 'invoice.html', 'clip.mp4']);
  });

  it('links a file on the web with its name, type and size, to download', () => {
    const { container } = render(
      <AIMessageAttachmentView
        attachment={attachment({
          kind: 'file',
          url: 'https://cdn.example.com/files/itinerary.pdf?sig=1',
          name: 'itinerary.pdf',
          size: 2_340_000,
        })}
      />,
    );

    const link = container.querySelector('a');
    expect(link?.getAttribute('href')).toBe(
      'https://cdn.example.com/files/itinerary.pdf?sig=1',
    );
    expect(link?.getAttribute('download')).toBe('itinerary.pdf');
    expect(
      container.querySelector('.str-agents__message-attachment__file-name')
        ?.textContent,
    ).toBe('itinerary.pdf');
    expect(
      container.querySelector('.str-agents__message-attachment__file-details')
        ?.textContent,
    ).toBe('PDF · 2.23 MB');
  });

  it('names a file without a name by its URL, and its type by its media type when the URL has no extension', () => {
    const { container } = render(
      <>
        <AIMessageAttachmentView
          attachment={attachment({
            kind: 'file',
            url: 'https://cdn.example.com/a/report.csv#top',
          })}
        />
        <AIMessageAttachmentView
          attachment={attachment({
            kind: 'file',
            url: 'https://cdn.example.com/blob',
            mimeType: 'application/pdf',
          })}
        />
      </>,
    );

    const names = [
      ...container.querySelectorAll(
        '.str-agents__message-attachment__file-name',
      ),
    ].map((name) => name.textContent);
    const details = [
      ...container.querySelectorAll(
        '.str-agents__message-attachment__file-details',
      ),
    ].map((detail) => detail.textContent);
    expect(names).toEqual(['report.csv', 'blob']);
    expect(details).toEqual(['CSV', 'PDF']);
  });

  it('plays a sound or a video, named for assistive technology', () => {
    const { container } = render(
      <>
        <AIMessageAttachmentView
          attachment={attachment({
            kind: 'audio',
            url: 'https://cdn.example.com/note.mp3',
            name: 'note.mp3',
          })}
        />
        <AIMessageAttachmentView
          attachment={attachment({
            kind: 'video',
            url: 'blob:https://app.example.com/1',
            name: 'clip.mp4',
          })}
        />
      </>,
    );

    expect(container.querySelector('audio')?.getAttribute('aria-label')).toBe(
      'note.mp3',
    );
    expect(container.querySelector('audio')?.hasAttribute('controls')).toBe(
      true,
    );
    expect(container.querySelector('video')?.getAttribute('src')).toBe(
      'blob:https://app.example.com/1',
    );
  });

  it('leans to the side of who sent it', () => {
    const { container } = render(
      <AIMessageAttachmentView
        attachment={attachment({ kind: 'file', name: 'a.txt' })}
        role="user"
      />,
    );

    expect(
      container.firstElementChild?.classList.contains(
        'str-agents__message-attachment--user',
      ),
    ).toBe(true);
  });
});

describe('AIMessageAttachmentView viewer', () => {
  it('opens a picture full size on a click, and closes it again, leaving a modified click to the browser', async () => {
    const { container } = render(
      <AIMessageAttachmentView
        attachment={attachment({
          kind: 'image',
          url: 'https://cdn.example.com/boarding.png',
          name: 'boarding.png',
        })}
      />,
    );
    const link = container.querySelector('a')!;

    const modified = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      metaKey: true,
    });
    // The browser would open the link in a new tab: the test page stays put.
    document.addEventListener('click', (event) => event.preventDefault(), {
      once: true,
    });
    act(() => {
      link.dispatchEvent(modified);
    });
    expect(container.querySelector('dialog')).toBeNull();

    click(link);
    const dialog = container.querySelector('dialog')!;
    expect(dialog.getAttribute('aria-label')).toBe('boarding.png');
    expect(dialog.querySelector('img')?.getAttribute('src')).toBe(
      'https://cdn.example.com/boarding.png',
    );
    expect(byLabel(dialog, 'Download').getAttribute('href')).toBe(
      'https://cdn.example.com/boarding.png',
    );

    click(byLabel(container, 'Close'));
    // Once it has faded away.
    await waitFor(() => expect(container.querySelector('dialog')).toBeNull());
  });
});

describe('MediaViewer', () => {
  it('stays open, without moving focus, as its parent renders it again with a new onClose', async () => {
    const shown: string[] = [];
    const items = [
      attachment({
        kind: 'image',
        url: 'https://cdn.example.com/boarding.png',
        name: 'boarding.png',
      }),
    ];
    const { container, rerender } = render(
      <MediaViewer items={items} onClose={() => shown.push('first')} />,
    );
    const dialog = container.querySelector('dialog')!;
    const close = byLabel(container, 'Close');
    expect(document.activeElement).toBe(close);
    let closes = 0;
    const realClose = dialog.close.bind(dialog);
    dialog.close = () => {
      closes += 1;
      realClose();
    };

    rerender(
      <MediaViewer items={items} onClose={() => shown.push('second')} />,
    );
    expect(closes).toBe(0);
    expect(document.activeElement).toBe(close);

    click(close);
    await waitFor(() => expect(shown).toEqual(['second']));
  });
});
