import { AgentSessionState } from '@stream-io/stream-agents/chat';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type ComposerInputParams,
  DictationView,
  MessageComposer,
  MessageComposerInputView,
  MessageComposerState,
  thinkHarderChatOption,
  useMessageComposerState,
} from '../src/index.js';
import {
  installFakeSpeechRecognition,
  latestRecognition,
  uninstallFakeSpeechRecognition,
} from './fakeSpeechRecognition.js';
import { question, reply } from './fixtures.js';
import {
  buttonsNamed,
  byLabel,
  click,
  keyDown,
  queryByLabel,
  render,
  typeInto,
} from './render.js';
import { english } from './translate.js';

const asked = (state: AgentSessionState) =>
  state.state
    .getLatestValue()
    .messages.filter(({ role }) => role === 'user')
    .map(({ text }) => text);

const setUp = (
  state = AgentSessionState.preview({ messages: [], reply: null }),
  composerState?: MessageComposerState,
) => {
  const { container } = render(
    <MessageComposer composerState={composerState} state={state} />,
  );
  const input = container.querySelector('textarea');
  if (!input) {
    throw new Error('The composer has no text input');
  }
  return { container, input, state };
};

describe('MessageComposer', () => {
  it('sends the text trimmed, and empties itself', () => {
    const { container, input, state } = setUp();

    typeInto(input, '  Where is my order?\n ');
    click(byLabel(container, 'Send'));

    expect(asked(state)).toEqual(['Where is my order?']);
    expect(input.value).toBe('');
  });

  it('sends nothing while the text is empty or only spaces', () => {
    const { container, input, state } = setUp();

    expect(byLabel(container, 'Send')).toHaveProperty('disabled', true);
    keyDown(input, { key: 'Enter' });
    typeInto(input, '   \n  ');
    expect(byLabel(container, 'Send')).toHaveProperty('disabled', true);
    keyDown(input, { key: 'Enter' });

    expect(asked(state)).toEqual([]);
  });

  it('sends on Enter, and starts a new line on Shift+Enter or while an input method composes', () => {
    const { input, state } = setUp();

    typeInto(input, 'Hello');
    keyDown(input, { key: 'Enter', shiftKey: true });
    keyDown(input, { key: 'Enter', isComposing: true });
    expect(asked(state)).toEqual([]);
    expect(input.value).toBe('Hello');

    keyDown(input, { key: 'Enter' });
    expect(asked(state)).toEqual(['Hello']);
  });

  it('stops the agent while it answers, and does not send meanwhile', () => {
    const state = AgentSessionState.preview({
      messages: [question('q1', 'Plan my trip'), reply('r1', 'First, Ohrid')],
      status: { kind: 'streaming' },
      reply: null,
    });
    const { container, input } = setUp(state);

    typeInto(input, 'And then?');
    keyDown(input, { key: 'Enter' });
    expect(asked(state)).toEqual(['Plan my trip']);
    expect(queryByLabel(container, 'Send')).toBeUndefined();

    click(byLabel(container, 'Stop'));

    expect(state.state.getLatestValue().status.kind).toBe('idle');
    expect(byLabel(container, 'Send')).toHaveProperty('disabled', false);
    expect(input.value).toBe('And then?');
  });

  it('keeps the way to ask picked across questions, closes its menu on picking, and its chip takes it back', () => {
    const composer = new MessageComposerState({
      chatOptions: [thinkHarderChatOption(english)],
    });
    const { container, input, state } = setUp(undefined, composer);

    click(byLabel(container, 'Add files'));
    const option = [
      ...container.querySelectorAll<HTMLElement>('[role="menuitemradio"]'),
    ].find((item) => item.textContent?.includes('Think harder'));
    click(option!);
    expect(container.querySelector('[role="menu"]')).toBeNull();
    expect(
      container.querySelector('.str-agents__chat-options__chip-title')
        ?.textContent,
    ).toBe('Think harder');

    typeInto(input, 'Compare the two fares');
    click(byLabel(container, 'Send'));
    typeInto(input, 'And the cheaper one?');
    click(byLabel(container, 'Send'));

    expect(asked(state)).toEqual([
      'Compare the two fares',
      'And the cheaper one?',
    ]);
    expect(
      container.querySelector('.str-agents__chat-options__chip-title')
        ?.textContent,
    ).toBe('Think harder');

    click(byLabel(container, 'Remove Think harder'));
    expect(composer.getSnapshot().selectedChatOption).toBeUndefined();
    expect(
      container.querySelector('.str-agents__chat-options__chip'),
    ).toBeNull();
  });

  it('gives the input slot the plus as leading, as React Native does', () => {
    const state = AgentSessionState.preview({ messages: [], reply: null });
    const seen: ComposerInputParams[] = [];
    const Wrapped = (props: ComposerInputParams) => {
      seen.push(props);
      return <MessageComposerInputView {...props} />;
    };
    const { container, rerender } = render(
      <MessageComposer
        composerFactory={{ ComposerInputView: Wrapped }}
        state={state}
      />,
    );
    expect(seen.at(-1)?.leading).toBeTruthy();
    expect(queryByLabel(container, 'Add files')).toBeDefined();

    // An input view that leaves `leading` out has no plus.
    const Bare = ({ leading: _leading, ...props }: ComposerInputParams) => (
      <MessageComposerInputView {...props} leading={null} />
    );
    rerender(
      <MessageComposer
        composerFactory={{ ComposerInputView: Bare }}
        state={state}
      />,
    );
    expect(queryByLabel(container, 'Add files')).toBeUndefined();
  });

  it("can't take the picked way to ask back while the composer is disabled", () => {
    const composer = new MessageComposerState({
      chatOptions: [thinkHarderChatOption(english)],
    });
    composer.selectChatOption(composer.getSnapshot().chatOptions[0]);
    const { container } = render(
      <MessageComposer
        composerState={composer}
        disabled
        state={AgentSessionState.preview({ messages: [], reply: null })}
      />,
    );
    expect(byLabel(container, 'Remove Think harder')).toHaveProperty(
      'disabled',
      true,
    );
  });

  it("draws the microphone's level it is given while dictating", async () => {
    const level = vi.fn(() => 0.5);
    render(
      <DictationView
        level={level}
        onCancel={() => undefined}
        onSend={() => undefined}
        onStop={() => undefined}
        phase="dictating"
      />,
    );
    await act(() => new Promise((done) => requestAnimationFrame(done)));
    await act(() => new Promise((done) => requestAnimationFrame(done)));
    expect(level).toHaveBeenCalled();
  });

  it('settles when an app writes its chat options anew on each render of a parent that follows the composer', () => {
    const composer = new MessageComposerState();
    let renders = 0;
    const Parent = () => {
      renders += 1;
      const { text } = useMessageComposerState(composer);
      return (
        <>
          <output>{text.length}</output>
          <MessageComposer
            chatOptions={[thinkHarderChatOption(english)]}
            composerState={composer}
            state={AgentSessionState.preview({ messages: [], reply: null })}
          />
        </>
      );
    };
    const { container } = render(<Parent />);
    const input = container.querySelector('textarea')!;

    typeInto(input, 'Hi');
    expect(container.querySelector('output')?.textContent).toBe('2');
    const settled = renders;
    typeInto(input, 'Hi!');
    expect(renders - settled).toBeLessThanOrEqual(2);

    click(byLabel(container, 'Add files'));
    const options = [
      ...container.querySelectorAll('[role="menuitemradio"]'),
    ].map((item) => item.textContent);
    expect(options).toHaveLength(1);
    expect(options[0]).toContain('Think harder');
  });

  it('shows the photos picked, each with a button that removes it', () => {
    const composer = new MessageComposerState();
    const { container } = setUp(undefined, composer);

    click(byLabel(container, 'Add files')); // no menu without chat options: the file picker
    expect(container.querySelector('[role="menu"]')).toBeNull();
    const picker =
      container.querySelector<HTMLInputElement>('input[type="file"]');
    expect(picker?.accept).toContain('image/*');
    expect(picker?.multiple).toBe(true);

    const photo = new File(['x'], 'boarding.png', { type: 'image/png' });
    const pass = new File(['y'], 'pass.png', { type: 'image/png' });
    act(() => composer.addFiles([photo, pass]));

    const items = container.querySelectorAll(
      '.str-agents__attachment-preview__item',
    );
    expect(items).toHaveLength(2);
    expect(items[0]?.querySelector('img')?.alt).toBe('boarding.png');
    expect(byLabel(container, 'Send')).toHaveProperty('disabled', false);

    click(byLabel(container, 'Remove boarding.png'));

    expect(
      composer.getSnapshot().attachments.map(({ file }) => file.name),
    ).toEqual(['pass.png']);
    expect(
      [
        ...container.querySelectorAll(
          '.str-agents__attachment-preview__item img',
        ),
      ].map((image) => image.getAttribute('alt')),
    ).toEqual(['pass.png']);
  });
  it('keeps the draft of each composer its own', () => {
    const { container } = render(
      <>
        <MessageComposer
          state={AgentSessionState.preview({ messages: [], reply: null })}
        />
        <MessageComposer
          state={AgentSessionState.preview({ messages: [], reply: null })}
        />
      </>,
    );
    const [first, second] = [...container.querySelectorAll('textarea')];

    typeInto(first!, 'first');
    expect([first!.value, second!.value]).toEqual(['first', '']);
  });

  it('keeps its own class next to one it is given, and shows the placeholder it is given', () => {
    const { container } = render(
      <MessageComposer
        className="floating"
        placeholder="Ask about your trip"
        state={AgentSessionState.preview({ messages: [], reply: null })}
      />,
    );

    expect(container.querySelector('form')?.className).toBe(
      'str-agents__message-composer__form floating',
    );
    expect(container.querySelector('textarea')?.placeholder).toBe(
      'Ask about your trip',
    );
  });

  it('takes nothing while disabled, but still stops an answer under way', () => {
    const state = AgentSessionState.preview({
      messages: [question('q1', 'Plan my trip')],
      status: { kind: 'streaming' },
      reply: null,
    });
    const { container, rerender } = render(
      <MessageComposer
        disabled
        state={AgentSessionState.preview({ messages: [], reply: null })}
      />,
    );
    const input = container.querySelector('textarea')!;

    expect(input.disabled).toBe(true);
    expect(byLabel(container, 'Add files')).toHaveProperty('disabled', true);
    expect(
      container.querySelector<HTMLInputElement>('input[type="file"]')?.disabled,
    ).toBe(true);
    expect(byLabel(container, 'Send')).toHaveProperty('disabled', true);

    rerender(<MessageComposer disabled state={state} />);
    expect(byLabel(container, 'Stop')).toHaveProperty('disabled', false);
    click(byLabel(container, 'Stop'));
    expect(state.state.getLatestValue().status.kind).toBe('idle');
  });

  it('closes its menu on Escape, on a press outside, and on its button, which a press there does not count as outside', () => {
    const { container } = render(
      <MessageComposer
        chatOptions={[thinkHarderChatOption(english)]}
        state={AgentSessionState.preview({ messages: [], reply: null })}
      />,
    );
    const button = byLabel(container, 'Add files');
    const menu = () => container.querySelector('[role="menu"]');
    const press = (target: Element) =>
      act(() => {
        target.dispatchEvent(
          new PointerEvent('pointerdown', { bubbles: true }),
        );
      });

    click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    keyDown(document.body, { key: 'Escape' });
    expect(menu()).toBeNull();

    click(button);
    press(document.body);
    expect(menu()).toBeNull();

    click(button);
    press(button);
    expect(menu()).not.toBeNull();
    click(button);
    expect(menu()).toBeNull();
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  it("opens the file picker from the menu's Photos, closing the menu, and offers no photos where attachments are off", () => {
    const { container } = render(
      <MessageComposer
        chatOptions={[thinkHarderChatOption(english)]}
        state={AgentSessionState.preview({ messages: [], reply: null })}
      />,
    );
    const picked: string[] = [];
    container
      .querySelector('input[type="file"]')!
      .addEventListener('click', (event) => {
        event.preventDefault();
        picked.push('file picker');
      });
    click(byLabel(container, 'Add files'));
    click(buttonsNamed(container, 'Photos')[0]!);

    expect(picked).toEqual(['file picker']);
    expect(container.querySelector('[role="menu"]')).toBeNull();

    const { container: noPhotos } = render(
      <MessageComposer
        chatOptions={[thinkHarderChatOption(english)]}
        enableAttachments={false}
        state={AgentSessionState.preview({ messages: [], reply: null })}
      />,
    );
    click(byLabel(noPhotos, 'Add files'));
    expect(buttonsNamed(noPhotos, 'Photos')).toEqual([]);
    expect(noPhotos.querySelector('input[type="file"]')).toBeNull();
    const { container: nothing } = render(
      <MessageComposer
        enableAttachments={false}
        state={AgentSessionState.preview({ messages: [], reply: null })}
      />,
    );
    expect(queryByLabel(nothing, 'Add files')).toBeUndefined();
  });

  it('takes a way to ask back when it is picked again', () => {
    const composer = new MessageComposerState({
      chatOptions: [thinkHarderChatOption(english)],
    });
    const { container } = setUp(undefined, composer);
    const pick = () => {
      click(byLabel(container, 'Add files'));
      click(container.querySelector('[role="menuitemradio"]')!);
    };

    pick();
    expect(composer.getSnapshot().selectedChatOption?.id).toBe('think-harder');
    click(byLabel(container, 'Add files'));
    expect(
      container
        .querySelector('[role="menuitemradio"]')
        ?.getAttribute('aria-checked'),
    ).toBe('true');
    click(container.querySelector('[role="menuitemradio"]')!);
    expect(composer.getSnapshot().selectedChatOption).toBeUndefined();
  });

  it('keeps the entire draft when conversion fails until the person removes the photo', async () => {
    const composer = new MessageComposerState();
    const { container, input, state } = setUp(undefined, composer);
    // A file that says it is a picture but holds none.
    act(() =>
      composer.addFiles([
        new File(['not a picture'], 'broken.png', { type: 'image/png' }),
      ]),
    );

    typeInto(input, 'Never mind');
    await act(async () => {
      click(byLabel(container, 'Send'));
    });
    expect(asked(state)).toEqual([]);
    expect(input.value).toBe('Never mind');
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      'One photo could not be added.',
    );
    click(byLabel(container, 'Remove broken.png'));
    click(byLabel(container, 'Send'));
    expect(asked(state)).toEqual(['Never mind']);
    expect(
      state.state.getLatestValue().messages.at(-1)?.attachments ?? [],
    ).toEqual([]);
    expect(composer.getSnapshot()).toMatchObject({ text: '', attachments: [] });
  });
});

describe('MessageComposer files', () => {
  const png = (name: string) => new File(['x'], name, { type: 'image/png' });
  const pdf = (name: string, size?: number) => {
    const file = new File(['%PDF'], name, { type: 'application/pdf' });
    if (size !== undefined) {
      Object.defineProperty(file, 'size', { value: size });
    }
    return file;
  };
  const drop = (container: HTMLElement, files: File[]) =>
    act(() => {
      container.querySelector('form')!.dispatchEvent(
        withData('drop', 'dataTransfer', {
          types: ['Files'],
          files,
          dropEffect: 'none',
        }),
      );
    });
  const noticeOf = (container: HTMLElement) =>
    container.querySelector('.str-agents__message-composer__notice > span')
      ?.textContent;
  const withData = (type: string, key: string, data: object) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, key, { value: data });
    return event;
  };
  const names = (composer: MessageComposerState) =>
    composer.getSnapshot().attachments.map(({ file }) => file.name);

  it('adds the pictures pasted into the text, and leaves pasted text to the text', () => {
    const composer = new MessageComposerState();
    const { input } = setUp(undefined, composer);
    const paste = (files: File[], types: string[], text = '') => {
      const event = withData('paste', 'clipboardData', {
        files,
        types,
        getData: (type: string) => (type === 'text/plain' ? text : ''),
      });
      act(() => {
        input.dispatchEvent(event);
      });
      return event;
    };

    expect(paste([png('shot.png')], ['Files']).defaultPrevented).toBe(true);
    expect(names(composer)).toEqual(['shot.png']);
    expect(paste([], ['text/plain'], 'Hello').defaultPrevented).toBe(false);
    // A file copied in a file manager brings its name as text, which stays out of the draft.
    expect(
      paste([png('IMG_0042.png')], ['Files', 'text/plain'], 'IMG_0042.png')
        .defaultPrevented,
    ).toBe(true);
    // Text of its own beside a picture goes in as text.
    expect(
      paste([png('chart.png')], ['Files', 'text/plain'], 'Q3 revenue')
        .defaultPrevented,
    ).toBe(false);
    expect(names(composer)).toEqual(['shot.png', 'IMG_0042.png', 'chart.png']);
    paste([new File(['x'], 'notes.txt', { type: 'text/plain' })], ['Files']);
    expect(names(composer)).toEqual(['shot.png', 'IMG_0042.png', 'chart.png']);
  });

  it('takes the pictures dropped on it, showing it will while they are dragged over', () => {
    const composer = new MessageComposerState();
    const { container } = setUp(undefined, composer);
    const form = container.querySelector('form')!;
    const transfer = (files: File[]) => ({
      types: ['Files'],
      files,
      dropEffect: 'none',
    });

    const over = withData('dragover', 'dataTransfer', transfer([]));
    act(() => {
      form.dispatchEvent(over);
    });
    expect(over.defaultPrevented).toBe(true);
    expect(form.hasAttribute('data-dragging')).toBe(true);

    act(() => {
      form.dispatchEvent(
        withData(
          'drop',
          'dataTransfer',
          transfer([png('a.png'), pdf('b.pdf')]),
        ),
      );
    });
    expect(form.hasAttribute('data-dragging')).toBe(false);
    expect(names(composer)).toEqual(['a.png', 'b.pdf']);
  });

  it('asks with the PDF or Word file picked, by its name', async () => {
    const composer = new MessageComposerState();
    const { container, state } = setUp(undefined, composer);
    // A system without Word knows the file by its name alone.
    drop(container, [new File(['PK'], 'Plan.DOCX', { type: '' })]);
    expect(names(composer)).toEqual(['Plan.DOCX']);

    click(byLabel(container, 'Send'));
    await vi.waitFor(() => expect(asked(state)).toEqual(['']));

    expect(
      state.state
        .getLatestValue()
        .messages.at(-1)
        ?.attachments.map(({ kind, name, url }) => [kind, name, url]),
    ).toEqual([
      ['file', 'Plan.DOCX', 'data:application/octet-stream;base64,UEs='],
    ]);
    expect(names(composer)).toEqual([]);
  });

  it('takes one file per question, and says so of another', () => {
    const composer = new MessageComposerState();
    const { container } = setUp(undefined, composer);
    drop(container, [pdf('a.pdf'), pdf('b.pdf'), png('c.png')]);
    expect(names(composer)).toEqual(['a.pdf', 'c.png']);
    expect(noticeOf(container)).toBe(
      'Only one PDF or Word file can go with a message.',
    );

    click(byLabel(container, 'Remove a.pdf'));
    expect(noticeOf(container)).toBeUndefined();
    drop(container, [pdf('b.pdf')]);
    expect(names(composer)).toEqual(['c.png', 'b.pdf']);
  });

  it('leaves out a file too large to send, or of a kind the agent cannot read, and says why', () => {
    const composer = new MessageComposerState();
    const { container } = setUp(undefined, composer);
    drop(container, [pdf('atlas.pdf', 8 * 1024 * 1024 + 1)]);
    expect(noticeOf(container)).toBe(
      'atlas.pdf is too large. A file can be up to 8 MB.',
    );
    drop(container, [new File(['x'], 'song.mp3', { type: 'audio/mpeg' })]);
    expect(noticeOf(container)).toBe(
      'Only photos, PDF and Word files can be added.',
    );
    expect(names(composer)).toEqual([]);

    // Gone once it is dismissed, or something that fits is added.
    click(byLabel(container, 'Dismiss'));
    expect(noticeOf(container)).toBeUndefined();
    drop(container, [pdf('atlas.pdf', 8 * 1024 * 1024 + 1)]);
    drop(container, [pdf('plan.pdf', 8 * 1024 * 1024)]);
    expect(noticeOf(container)).toBeUndefined();
    expect(names(composer)).toEqual(['plan.pdf']);
  });

  it('takes photos alone where files are off', () => {
    const composer = new MessageComposerState();
    const { container } = render(
      <MessageComposer
        chatOptions={[thinkHarderChatOption(english)]}
        composerState={composer}
        enableFiles={false}
        state={AgentSessionState.preview({ messages: [], reply: null })}
      />,
    );
    drop(container, [pdf('a.pdf'), png('b.png')]);
    expect(names(composer)).toEqual(['b.png']);
    expect(noticeOf(container)).toBe('Only photos can be added.');
    click(byLabel(container, 'Add files'));
    expect(buttonsNamed(container, 'Photos')).toHaveLength(1);
    expect(buttonsNamed(container, 'Files')).toEqual([]);
  });

  it('opens the file picker straight away for photos and files, and for photos alone once it has a file', () => {
    const composer = new MessageComposerState();
    const { container } = setUp(undefined, composer);
    const opened: string[] = [];
    const picker =
      container.querySelector<HTMLInputElement>('input[type="file"]')!;
    picker.addEventListener('click', (event) => {
      event.preventDefault();
      opened.push(picker.accept);
    });
    click(byLabel(container, 'Add files'));
    act(() => composer.addFiles([pdf('a.pdf')]));
    click(byLabel(container, 'Add files'));
    expect(opened).toHaveLength(2);
    expect(opened[0]).toMatch(/^image\/\*,.*\.pdf,\.doc,\.docx$/);
    expect(opened[1]).toBe('image/*');
  });

  it('takes the pictures dropped anywhere on the page, but where something else takes them', () => {
    const composer = new MessageComposerState();
    const other = new MessageComposerState();
    const { container } = render(
      <>
        <p>The conversation</p>
        <div
          id="own-drop"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => event.preventDefault()}
        />
        <dialog open />
        {[composer, other].map((composerState, index) => (
          <MessageComposer
            composerState={composerState}
            key={index}
            state={AgentSessionState.preview({ messages: [], reply: null })}
          />
        ))}
      </>,
    );
    const [first, second] = container.querySelectorAll('form');
    const send = (type: string, target: Element, file = 'a.png') => {
      const event = withData(type, 'dataTransfer', {
        types: ['Files'],
        files: [png(file)],
        dropEffect: 'none',
      });
      act(() => {
        target.dispatchEvent(event);
      });
      return event;
    };
    const dragging = () =>
      [first!, second!].map((form) => form.hasAttribute('data-dragging'));

    const page = container.querySelector('p')!;
    expect(send('dragover', page).defaultPrevented).toBe(true);
    expect(dragging()).toEqual([true, false]);
    // On to the other composer, which takes what is dropped on it.
    send('dragover', second!);
    expect(dragging()).toEqual([false, true]);
    send('drop', second!, 'b.png');
    expect(names(other)).toEqual(['b.png']);
    expect(dragging()).toEqual([false, false]);

    // Out of the window.
    send('dragover', page);
    send('dragleave', page);
    expect(dragging()).toEqual([false, false]);

    // The app's own place for files, and a dialog over the page, keep theirs.
    send('drop', container.querySelector('#own-drop')!);
    expect(
      send('drop', container.querySelector('dialog')!).defaultPrevented,
    ).toBe(false);
    expect(names(composer)).toEqual([]);

    expect(send('drop', page, 'c.png').defaultPrevented).toBe(true);
    expect(names(composer)).toEqual(['c.png']);
    expect(names(other)).toEqual(['b.png']);
  });

  it('takes no dropped or pasted files where attachments are off', () => {
    const composer = new MessageComposerState();
    const { container } = render(
      <MessageComposer
        composerState={composer}
        enableAttachments={false}
        state={AgentSessionState.preview({ messages: [], reply: null })}
      />,
    );
    const form = container.querySelector('form')!;
    const over = withData('dragover', 'dataTransfer', {
      types: ['Files'],
      files: [],
    });
    act(() => {
      form.dispatchEvent(over);
      form.dispatchEvent(
        withData('paste', 'clipboardData', {
          files: [png('a.png')],
          types: ['Files'],
          getData: () => '',
        }),
      );
    });
    expect(over.defaultPrevented).toBe(false);
    expect(names(composer)).toEqual([]);
  });

  it('takes no more photos than maxAttachments', () => {
    const composer = new MessageComposerState();
    const { container } = render(
      <MessageComposer
        composerState={composer}
        maxAttachments={2}
        state={AgentSessionState.preview({ messages: [], reply: null })}
      />,
    );
    const paste = (files: File[]) =>
      act(() => {
        container.querySelector('textarea')!.dispatchEvent(
          withData('paste', 'clipboardData', {
            files,
            types: ['Files'],
            getData: () => '',
          }),
        );
      });
    paste([png('a.png')]);
    paste([png('b.png'), png('c.png')]);
    paste([png('d.png')]);
    expect(names(composer)).toEqual(['a.png', 'b.png']);
    // It says the rest were left out, until there is room again.
    const notice = () =>
      container.querySelector('.str-agents__message-composer__notice');
    expect(notice()?.textContent).toBe(
      'Only 2 attachments can go with a message. The rest were left out.',
    );
    click(byLabel(container, 'Remove b.png'));
    expect(notice()).toBeNull();
  });

  it('offers no more photos from its menu once no more fit', () => {
    const composer = new MessageComposerState();
    const { container } = render(
      <MessageComposer
        chatOptions={[thinkHarderChatOption(english)]}
        composerState={composer}
        maxAttachments={1}
        state={AgentSessionState.preview({ messages: [], reply: null })}
      />,
    );
    const photos = () =>
      [...container.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        ({ textContent }) => textContent?.startsWith('Photos'),
      )!;
    const notice = () =>
      container.querySelector('.str-agents__message-composer__notice');
    click(byLabel(container, 'Add files'));
    expect(photos()).toBeDefined();
    expect(notice()).toBeNull();

    // Full, it offers the ways to ask alone, and says how to add another.
    act(() => composer.addFiles([png('a.png')]));
    expect(photos()).toBeUndefined();
    expect(notice()?.textContent).toBe('Remove an attachment to add another.');
  });

  it('turns off its plus once no more photos fit, when photos are all it offers', () => {
    const composer = new MessageComposerState();
    const { container } = render(
      <MessageComposer
        composerState={composer}
        maxAttachments={1}
        state={AgentSessionState.preview({ messages: [], reply: null })}
      />,
    );
    expect(byLabel(container, 'Add files')).toHaveProperty('disabled', false);
    act(() => composer.addFiles([png('a.png')]));
    expect(byLabel(container, 'Add files')).toHaveProperty('disabled', true);
  });

  it("holds the question while a picture can't be read, until it is removed", () => {
    const composer = new MessageComposerState();
    const { container, input, state } = setUp(undefined, composer);
    typeInto(input, 'What is this?');
    act(() => composer.addFiles([png('broken.png')]));
    const { id } = composer.getSnapshot().attachments[0]!;
    act(() => composer.updateAttachment(id, { status: 'failed' }));
    expect(
      container.querySelector('.str-agents__message-composer__notice')
        ?.textContent,
    ).toBe('One photo could not be added.');

    expect(byLabel(container, 'Send')).toHaveProperty('disabled', true);
    keyDown(input, { key: 'Enter' });
    expect(asked(state)).toEqual([]);

    click(byLabel(container, 'Remove broken.png'));
    expect(byLabel(container, 'Send')).toHaveProperty('disabled', false);
  });

  it("marks a picture it can't read as failed", async () => {
    const loads: { onerror: (() => void) | null }[] = [];
    vi.stubGlobal(
      'Image',
      class {
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        set src(_: string) {
          loads.push(this);
        }
      },
    );
    try {
      const composer = new MessageComposerState();
      setUp(undefined, composer);
      act(() => composer.addFiles([png('broken.png'), png('fine.png')]));
      expect(loads).toHaveLength(2);
      act(() => loads[0]!.onerror?.());
      expect(
        composer.getSnapshot().attachments.map(({ status }) => status),
      ).toEqual(['failed', undefined]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('puts the caret after the text when the composer is focused from outside', () => {
    const composer = new MessageComposerState();
    const { input } = setUp(undefined, composer);
    act(() => {
      composer.setText('Plan my day');
      composer.focus();
    });
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe('Plan my day'.length);
  });

  it('lets go of focus on Escape while the text is empty, and keeps it while there is text', () => {
    const { input } = setUp();
    act(() => input.focus());
    typeInto(input, 'Draft');
    keyDown(input, { key: 'Escape' });
    expect(document.activeElement).toBe(input);

    typeInto(input, '');
    keyDown(input, { key: 'Escape' });
    expect(document.activeElement).not.toBe(input);
  });

  it('moves through its menu with the arrow keys, Home and End', () => {
    const { container } = render(
      <MessageComposer
        chatOptions={[thinkHarderChatOption(english)]}
        state={AgentSessionState.preview({ messages: [], reply: null })}
      />,
    );
    click(byLabel(container, 'Add files'));
    const items = [
      ...container.querySelectorAll<HTMLElement>(
        '[role="menuitem"], [role="menuitemradio"]',
      ),
    ];
    expect(items).toHaveLength(3);
    expect(document.activeElement).toBe(items[0]);
    keyDown(items[0]!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[1]);
    keyDown(items[1]!, { key: 'End' });
    expect(document.activeElement).toBe(items[2]);
    keyDown(items[2]!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[0]);
    keyDown(items[0]!, { key: 'End' });
    keyDown(items[2]!, { key: 'Home' });
    expect(document.activeElement).toBe(items[0]);
    // From the menu itself, up goes to the last item.
    const menu = container.querySelector<HTMLElement>('[role="menu"]')!;
    act(() => {
      menu.tabIndex = -1;
      menu.focus();
    });
    keyDown(menu, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(items[2]);
  });

  it('keeps its menu a moment as it closes, out of reach, to shrink away', () => {
    vi.useFakeTimers();
    try {
      const { container } = render(
        <MessageComposer
          chatOptions={[thinkHarderChatOption(english)]}
          state={AgentSessionState.preview({ messages: [], reply: null })}
        />,
      );
      const list = () =>
        container.querySelector<HTMLElement>('.str-agents__chat-options__list');
      click(byLabel(container, 'Add files'));
      const open = list();
      keyDown(document.body, { key: 'Escape' });
      expect(container.querySelector('[role="menu"]')).toBeNull();
      // The same menu, never gone in between, now out of reach.
      expect(list()).toBe(open);
      expect(list()?.hasAttribute('data-closing')).toBe(true);
      expect(list()?.getAttribute('aria-hidden')).toBe('true');
      expect(list()?.hasAttribute('inert')).toBe(true);

      act(() => vi.advanceTimersByTime(160));
      expect(list()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('MessageComposer main button and layout', () => {
  it('offers voice mode while there is nothing to send, send once there is, and stop while the agent answers', () => {
    const voice: string[] = [];
    const state = AgentSessionState.preview({ messages: [], reply: null });
    const { container } = render(
      <MessageComposer
        onStartVoice={() => voice.push('voice')}
        state={state}
      />,
    );
    const input = container.querySelector('textarea')!;

    click(byLabel(container, 'Start voice mode'));
    expect(voice).toEqual(['voice']);
    expect(queryByLabel(container, 'Send')).toBeUndefined();

    typeInto(input, 'Hi');
    expect(queryByLabel(container, 'Start voice mode')).toBeUndefined();
    expect(byLabel(container, 'Send')).toHaveProperty('disabled', false);
  });

  it('offers neither voice mode nor dictation while a call is up, and still sends', () => {
    installFakeSpeechRecognition();
    try {
      const voice: string[] = [];
      const state = AgentSessionState.preview({ messages: [], reply: null });
      const { container } = render(
        <MessageComposer
          enableVoiceDictation
          onStartVoice={() => voice.push('voice')}
          state={state}
        />,
      );
      act(() => state.voiceCallActive(true));
      expect(byLabel(container, 'Start voice mode')).toHaveProperty(
        'disabled',
        true,
      );
      expect(byLabel(container, 'Start dictation')).toHaveProperty(
        'disabled',
        true,
      );

      const input = container.querySelector('textarea')!;
      typeInto(input, 'Hi');
      expect(byLabel(container, 'Send')).toHaveProperty('disabled', false);
      typeInto(input, '');

      act(() => state.voiceCallActive(false));
      click(byLabel(container, 'Start voice mode'));
      expect(voice).toEqual(['voice']);
      expect(byLabel(container, 'Start dictation')).toHaveProperty(
        'disabled',
        false,
      );
    } finally {
      uninstallFakeSpeechRecognition();
    }
  });

  it('keeps a send button that cannot be pressed while empty without voice mode', () => {
    const { container } = setUp();
    expect(queryByLabel(container, 'Start voice mode')).toBeUndefined();
    expect(byLabel(container, 'Send')).toHaveProperty('disabled', true);
  });

  it('sits on one line, and puts the text across the composer with files or a second line', () => {
    const composer = new MessageComposerState();
    const { container, input } = setUp(undefined, composer);
    const form = container.querySelector('form')!;
    expect(form.dataset.layout).toBe('inline');

    typeInto(input, 'One');
    expect(form.dataset.layout).toBe('inline');
    typeInto(input, 'One\nTwo');
    expect(form.dataset.layout).toBe('stacked');
    typeInto(input, '');
    expect(form.dataset.layout).toBe('inline');

    act(() =>
      composer.addFiles([new File(['x'], 'a.png', { type: 'image/png' })]),
    );
    expect(form.dataset.layout).toBe('stacked');
  });

  it('counts a line of text that wraps, not the padding around it', () => {
    const { container, input } = setUp();
    const form = container.querySelector('form')!;
    let height = 32;
    Object.defineProperty(input, 'scrollHeight', { get: () => height });
    Object.assign(input.style, {
      lineHeight: '20px',
      paddingTop: '6px',
      paddingBottom: '6px',
    });

    typeInto(input, 'One line, padded');
    expect(form.dataset.layout).toBe('inline');
    height = 52;
    typeInto(input, 'One line, padded, that runs on to a second');
    expect(form.dataset.layout).toBe('stacked');
  });

  it('grows line by line, and takes fewer lines at once', () => {
    const { input } = setUp();
    const heights: Record<string, number> = { auto: 32 };
    vi.spyOn(input, 'scrollHeight', 'get').mockImplementation(
      () => 12 + 20 * input.value.split('\n').length,
    );
    vi.spyOn(input, 'offsetHeight', 'get').mockImplementation(
      () => heights[input.style.height] ?? parseFloat(input.style.height),
    );
    const cancel = vi.fn();
    const animate = vi.fn(() => ({ cancel }) as unknown as Animation);
    input.animate = animate;

    typeInto(input, 'One');
    animate.mockClear();
    typeInto(input, 'One\nTwo');
    expect(input.style.height).toBe('52px');
    expect(animate.mock.calls).toEqual([
      [
        [{ height: '32px' }, { height: '52px' }],
        { duration: 160, easing: 'cubic-bezier(0, 0, 0.58, 1)' },
      ],
    ]);

    typeInto(input, '');
    expect(input.style.height).toBe('32px');
    expect(animate).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalled();
  });

  it('shows its plus as a close button while its menu is open', () => {
    const composer = new MessageComposerState({
      chatOptions: [thinkHarderChatOption(english)],
    });
    const { container } = setUp(undefined, composer);
    const plus = byLabel(container, 'Add files');
    // Its own tooltip names it, hidden from assistive technology, which reads the label.
    const tooltip = plus.querySelector(
      '.str-agents__message-composer__tooltip',
    );
    expect(tooltip?.textContent).toBe('Add files');
    expect(tooltip?.getAttribute('aria-hidden')).toBe('true');
    expect(plus.title).toBe('');

    click(plus);
    expect(plus.title).toBe('Close');
    expect(
      plus.querySelector('.str-agents__message-composer__tooltip'),
    ).toBeNull();
    expect(
      plus.classList.contains('str-agents__message-composer__add--close'),
    ).toBe(true);
    expect(
      container
        .querySelector('.str-agents__chat-options__group')
        ?.getAttribute('aria-label'),
    ).toBe('Agent actions');
  });
});

describe('MessageComposer on a phone', () => {
  const realMatchMedia = window.matchMedia;
  afterEach(() => {
    window.matchMedia = realMatchMedia;
  });

  beforeEach(() => {
    window.matchMedia = ((query: string) => ({
      matches: query === '(pointer: coarse)',
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
  });

  it('leaves the return key to start a new line, sending from the button alone', () => {
    const { container, input, state } = setUp();
    typeInto(input, 'Hello');
    const enter = new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      key: 'Enter',
    });
    act(() => {
      input.dispatchEvent(enter);
    });
    expect(enter.defaultPrevented).toBe(false);
    expect(asked(state)).toEqual([]);

    click(byLabel(container, 'Send'));
    expect(asked(state)).toEqual(['Hello']);
  });

  it('offers the camera before the photos, in a menu even without chat options', () => {
    const { container } = setUp();
    const camera = container.querySelector<HTMLInputElement>(
      'input[capture="environment"]',
    );
    expect(camera?.accept).toBe('image/*');
    const opened: string[] = [];
    camera!.addEventListener('click', (event) => {
      event.preventDefault();
      opened.push('camera');
    });

    click(byLabel(container, 'Add files'));
    const items = [...container.querySelectorAll('[role="menuitem"]')].map(
      (item) => item.textContent,
    );
    expect(items).toEqual(['Camera', 'Photos', 'Files']);

    click(buttonsNamed(container, 'Camera')[0]!);
    expect(opened).toEqual(['camera']);
    expect(container.querySelector('[role="menu"]')).toBeNull();
  });

  it("opens the phone's files for one PDF or Word file, and its photos for photos", () => {
    const composer = new MessageComposerState();
    const { container } = setUp(undefined, composer);
    const picker = container.querySelector<HTMLInputElement>(
      'input[type="file"]:not([capture])',
    )!;
    const opened: [string, boolean][] = [];
    picker.addEventListener('click', (event) => {
      event.preventDefault();
      opened.push([picker.accept, picker.multiple]);
    });
    for (const name of ['Files', 'Photos']) {
      click(byLabel(container, 'Add files'));
      click(buttonsNamed(container, name)[0]!);
    }
    // Asked for pictures too, a phone offers its photos and camera again.
    expect(opened[0]![0]).not.toContain('image');
    expect(opened[0]![0]).toContain('application/pdf');
    expect(opened.map(([, multiple]) => multiple)).toEqual([false, true]);
    expect(opened[1]![0]).toBe('image/*');

    act(() =>
      composer.addFiles([
        new File(['%PDF'], 'a.pdf', { type: 'application/pdf' }),
      ]),
    );
    click(byLabel(container, 'Add files'));
    expect(buttonsNamed(container, 'Files')).toEqual([]);
    expect(buttonsNamed(container, 'Photos')).toHaveLength(1);
  });
});

describe('MessageComposer dictation', () => {
  beforeEach(() => installFakeSpeechRecognition());
  afterEach(() => uninstallFakeSpeechRecognition());

  const text = (container: HTMLElement) =>
    container.querySelector('textarea')?.value;

  it('turns into dictation, and puts what was said after what was typed once stopped', () => {
    const { container, input } = setUp();
    typeInto(input, 'Book a flight');

    click(byLabel(container, 'Start dictation'));
    expect(latestRecognition().continuous).toBe(true);
    expect(container.querySelector('textarea')).toBeNull();
    expect(
      container.querySelector('.str-agents__voice-waveform'),
    ).not.toBeNull();

    act(() => latestRecognition().hear(['to Ohrid', false]));
    act(() => latestRecognition().hear(['to Ohrid', true]));
    click(byLabel(container, 'Stop dictation'));

    expect(text(container)).toBe('Book a flight to Ohrid');
    expect(latestRecognition().stops).toBe(1);
  });

  it('stops as a call starts, and keeps the words', () => {
    const { container, state } = setUp();
    click(byLabel(container, 'Start dictation'));
    act(() => latestRecognition().hear(['Book a table', true]));

    act(() => state.voiceCallActive(true));

    expect(latestRecognition().stops).toBe(1);
    expect(text(container)).toBe('Book a table');
    expect(byLabel(container, 'Start dictation')).toHaveProperty(
      'disabled',
      true,
    );
  });

  it('says it is writing out what was said until the last of it is in', () => {
    const { container } = setUp();
    click(byLabel(container, 'Start dictation'));
    act(() => latestRecognition().hear(['hello', false]));
    const recognition = latestRecognition();
    recognition.stop = () => {
      recognition.stops += 1; // The browser ends a moment later.
    };

    click(byLabel(container, 'Stop dictation'));
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      'Transcribing…',
    );
    expect(byLabel(container, 'Send')).toHaveProperty('disabled', true);

    act(() => recognition.onend?.());
    expect(text(container)).toBe('hello');
  });

  it('moves focus on to what replaces the button pressed, as dictation starts, stops and ends', () => {
    const { container } = setUp();
    const start = byLabel(container, 'Start dictation');
    start.focus();
    click(start);
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      'Stop dictation',
    );

    const recognition = latestRecognition();
    recognition.stop = () => {
      recognition.stops += 1; // The browser ends a moment later.
    };
    click(byLabel(container, 'Stop dictation'));
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      'Cancel dictation',
    );

    act(() => recognition.onend?.());
    expect(document.activeElement).toBe(container.querySelector('textarea'));
  });

  it('drops what was said on cancel', () => {
    const { container, input } = setUp();
    typeInto(input, 'Draft');
    click(byLabel(container, 'Start dictation'));
    act(() => latestRecognition().hear(['never mind', true]));

    click(byLabel(container, 'Cancel dictation'));

    expect(latestRecognition().aborts).toBe(1);
    expect(text(container)).toBe('Draft');
  });

  it('fades the text back in as dictation ends', () => {
    const { container, input } = setUp();
    typeInto(input, 'Draft');
    click(byLabel(container, 'Start dictation'));
    const form = container.querySelector('form')!;
    expect(form.hasAttribute('data-swap')).toBe(false);
    click(byLabel(container, 'Cancel dictation'));
    expect(form.hasAttribute('data-swap')).toBe(true);
  });

  it('cancels on Escape', () => {
    const { container, input } = setUp();
    typeInto(input, 'Draft');
    click(byLabel(container, 'Start dictation'));
    act(() => latestRecognition().hear(['never mind', true]));

    keyDown(byLabel(container, 'Stop dictation'), { key: 'Escape' });

    expect(latestRecognition().aborts).toBe(1);
    expect(text(container)).toBe('Draft');
  });

  it('asks what was said when sent, once the last of it is in', () => {
    const { container, state } = setUp();
    click(byLabel(container, 'Start dictation'));
    act(() => latestRecognition().hear(['What is on today', true]));

    click(byLabel(container, 'Send'));

    expect(asked(state)).toEqual(['What is on today']);
    expect(text(container)).toBe('');
  });

  it('says so above the composer when the microphone is not allowed, until dismissed', () => {
    const { container } = setUp();
    click(byLabel(container, 'Start dictation'));
    act(() => latestRecognition().fail('not-allowed'));

    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      "Speech recognition isn't allowed. Check the browser's permissions.",
    );
    expect(container.querySelector('textarea')).not.toBeNull();

    click(byLabel(container, 'Dismiss'));
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });
});
