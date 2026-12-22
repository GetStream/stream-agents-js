import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { AgentSessionState } from '../src/agent-session/state.js';
import {
  type ChatOption,
  chatOptionWords,
  fitWithin,
  LONGEST_PHOTO_SIDE,
  MessageComposerState,
  thinkHarderChatOptionWith,
  toggledChatOption,
  useComposerSend,
  DictationFlow,
  suggestionCard,
  useDictationDraft,
  useDictationFlow,
  useMessageComposerState,
} from '../src/react.js';
import type {
  FileSource,
  ImageSource,
} from '../src/session/responses/types.js';
import { afterDraft } from '../src/react/composer/dictation.js';
import { sameChatOptions } from '../src/react/composer/state.js';
import { hooked } from './hooked.js';
import { english, translator } from './translate.js';

/** A photo as a view holds it: a name in place of the platform's file. */
type Photo = { readonly id: string; readonly name: string };

const think: ChatOption = {
  id: 'think-harder',
  title: 'Think harder',
  reasoningEffort: 'high',
};
const quick: ChatOption = {
  id: 'quick',
  title: 'Quick',
  reasoningEffort: 'low',
};

const asked = (state: AgentSessionState) =>
  state.state
    .getLatestValue()
    .messages.filter(({ role }) => role === 'user')
    .map(({ text }) => text);

const lastImages = (state: AgentSessionState) =>
  (state.state.getLatestValue().messages.at(-1)?.attachments ?? []).map(
    ({ url }) => url,
  );

/** A promise and the function that settles it, as photos being read are. */
const deferred = <T,>() => {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((settle) => (resolve = settle));
  return { promise, resolve };
};

const tick = () => new Promise((resolve) => setImmediate(resolve));

describe('MessageComposerState', () => {
  it('starts empty, or with the text and options it is given', () => {
    assert.deepEqual(new MessageComposerState<Photo>().getSnapshot(), {
      text: '',
      attachments: [],
      chatOptions: [],
      selectedChatOption: undefined,
      pickerShown: false,
      editing: undefined,
    });
    const composer = new MessageComposerState<Photo>({
      text: 'Hi',
      chatOptions: [think],
      selectedChatOption: think,
    });
    assert.equal(composer.getSnapshot().text, 'Hi');
    assert.deepEqual(composer.getSnapshot().chatOptions, [think]);
    assert.equal(composer.getSnapshot().selectedChatOption, think);
  });

  it('gives each photo an id of its own, and takes one out by it', () => {
    const composer = new MessageComposerState<Photo>();
    composer.addAttachments([{ name: 'pass.png' }, { name: 'seat.png' }]);
    const [pass, seat] = composer.getSnapshot().attachments;
    assert.ok(pass && seat);
    assert.notEqual(pass.id, seat.id);
    assert.ok(Object.isFrozen(pass));

    composer.removeAttachment(pass.id);
    assert.deepEqual(
      composer.getSnapshot().attachments.map(({ name }) => name),
      ['seat.png'],
    );
  });

  it('tells its listeners of each change and of nothing that changes nothing, until they stop listening', () => {
    const composer = new MessageComposerState<Photo>();
    let calls = 0;
    const stop = composer.subscribe(() => calls++);
    const before = composer.getSnapshot();

    composer.setText('');
    composer.addAttachments([]);
    composer.setPickerShown(false);
    assert.equal(calls, 0);
    assert.equal(composer.getSnapshot(), before);

    composer.setText('Hi');
    assert.equal(calls, 1);
    assert.ok(Object.isFrozen(composer.getSnapshot()));
    stop();
    composer.setText('Hello');
    assert.equal(calls, 1);
  });

  it('closes its menu on picking a way to ask, and offers options anew only when more than their icons change', () => {
    const composer = new MessageComposerState<Photo>();
    composer.setChatOptions([think]);
    composer.setPickerShown(true);
    composer.selectChatOption(think);
    assert.equal(composer.getSnapshot().selectedChatOption, think);
    assert.equal(composer.getSnapshot().pickerShown, false);

    const offered = composer.getSnapshot().chatOptions;
    composer.setChatOptions([{ ...think, icon: 'a new icon' }]);
    assert.equal(composer.getSnapshot().chatOptions, offered);
    composer.setChatOptions([think, quick]);
    assert.deepEqual(composer.getSnapshot().chatOptions, [think, quick]);
  });

  it('tells chat options apart by all but their icons', () => {
    assert.equal(sameChatOptions([think], [{ ...think, icon: 'icon' }]), true);
    assert.equal(
      sameChatOptions([think], [{ ...think, reasoningEffort: 'medium' }]),
      false,
    );
    assert.equal(sameChatOptions([think], [think, quick]), false);
    assert.equal(sameChatOptions([], []), true);
  });

  it('takes a way to ask back when it is picked again', () => {
    assert.equal(toggledChatOption(undefined, think), think);
    assert.equal(toggledChatOption(quick, think), think);
    assert.equal(toggledChatOption(think, { ...think }), undefined);
  });

  it('edits a question in place, and empties itself when the edit is cancelled', () => {
    const composer = new MessageComposerState<Photo>();
    const saved: string[] = [];
    composer.startEditing('Plan Lisbon', (text) => saved.push(text));
    assert.equal(composer.getSnapshot().text, 'Plan Lisbon');
    composer.getSnapshot().editing?.onSave('Plan Porto');
    assert.deepEqual(saved, ['Plan Porto']);

    composer.cancelEditing();
    assert.equal(composer.getSnapshot().editing, undefined);
    assert.equal(composer.getSnapshot().text, '');
    // Not editing: the draft stays.
    composer.setText('Unrelated');
    composer.cancelEditing();
    assert.equal(composer.getSnapshot().text, 'Unrelated');
  });

  it('restores the original draft even when switching edits and forgets it on reset', () => {
    const composer = new MessageComposerState<Photo>({
      text: '  Unsent caption  ',
    });
    composer.startEditing('First', () => {});
    composer.setText('Changed');
    composer.startEditing('Second', () => {});
    composer.cancelEditing();
    assert.equal(composer.getSnapshot().text, '  Unsent caption  ');

    composer.startEditing('Third', () => {});
    composer.clearAfterSending();
    composer.startEditing('Fourth', () => {});
    composer.cancelEditing();
    assert.equal(composer.getSnapshot().text, '');
  });

  it('empties itself once a question is sent, keeping the way to ask picked', () => {
    const composer = new MessageComposerState<Photo>({
      selectedChatOption: think,
    });
    composer.setText('Hi');
    composer.addAttachments([{ name: 'pass.png' }]);
    composer.startEditing('Plan Lisbon', () => {});
    composer.clearAfterSending();
    assert.deepEqual(composer.getSnapshot(), {
      text: '',
      attachments: [],
      chatOptions: [],
      selectedChatOption: think,
      pickerShown: false,
      editing: undefined,
    });
  });

  // Ported from the web view's MessageComposer test.
  it('takes only what was sent out of the composer, keeping what was written and picked meanwhile', () => {
    const composer = new MessageComposerState<Photo>();
    composer.setText('The gate is B4');
    composer.addAttachments([{ name: 'pass.png' }]);
    const sent = composer.getSnapshot();

    // Written and picked while the photo was read.
    composer.setText('The gate is B4 and the seat?');
    composer.addAttachments([{ name: 'seat.png' }]);
    composer.clearSent(sent);

    assert.equal(composer.getSnapshot().text, 'and the seat?');
    assert.deepEqual(
      composer.getSnapshot().attachments.map(({ name }) => name),
      ['seat.png'],
    );

    composer.setText('Unrelated');
    composer.clearSent({ text: 'The gate is B4', attachments: [] });
    assert.equal(composer.getSnapshot().text, 'Unrelated');
    composer.clearSent({
      text: 'Unrelated',
      attachments: composer.getSnapshot().attachments,
    });
    assert.equal(composer.getSnapshot().text, '');
    assert.deepEqual(composer.getSnapshot().attachments, []);
  });

  it('is followed by useMessageComposerState as it changes', async () => {
    const composer = new MessageComposerState<Photo>();
    const view = hooked(useMessageComposerState<Photo>, composer);
    assert.equal(view.current.text, '');
    composer.setText('Hi');
    await view.settle((value) => value.text === 'Hi');
    await view.unmount();
  });
});

describe('thinkHarderChatOptionWith', () => {
  it("makes a view's Think harder, with its icon, high unless told otherwise", () => {
    const thinkHarder = thinkHarderChatOptionWith('bulb');
    // Its own fields: the symbol it words itself again with is left out.
    assert.deepEqual(Object.fromEntries(Object.entries(thinkHarder(english))), {
      id: 'think-harder',
      title: 'Think harder',
      description: 'Takes longer, for a more thorough answer.',
      icon: 'bulb',
      reasoningEffort: 'high',
    });
    assert.equal(thinkHarder(english, 'medium').reasoningEffort, 'medium');
  });

  it('is worded again in the language shown, keeping what the app changed', async () => {
    const german = await translator('de', {
      'composer.chatOptions.thinkHarder.title': 'Gründlicher nachdenken',
      'composer.chatOptions.thinkHarder.description': 'Dauert länger.',
    });
    const option = thinkHarderChatOptionWith('bulb')(english);

    const shown = chatOptionWords(option, german);
    assert.equal(shown.title, 'Gründlicher nachdenken');
    assert.equal(shown.description, 'Dauert länger.');
    assert.equal(shown.id, 'think-harder');

    const renamed = chatOptionWords({ ...option, title: 'Ponder' }, german);
    assert.equal(renamed.title, 'Ponder');
    assert.equal(renamed.description, 'Dauert länger.');

    const own: ChatOption = { id: 'web', title: 'Search the web' };
    assert.equal(chatOptionWords(own, german), own);
  });
});

// Ported from the web view's photos test.
describe('fitWithin', () => {
  it('shrinks a photo so its longest side fits, keeping its shape', () => {
    assert.deepEqual(fitWithin(4032, 3024, LONGEST_PHOTO_SIDE), {
      width: 1280,
      height: 960,
    });
    assert.deepEqual(fitWithin(3024, 4032, LONGEST_PHOTO_SIDE), {
      width: 960,
      height: 1280,
    });
  });

  it('never enlarges a small one', () => {
    assert.deepEqual(fitWithin(640, 480, LONGEST_PHOTO_SIDE), {
      width: 640,
      height: 480,
    });
  });
});

describe('dictation into the draft', () => {
  it('puts what was heard after what was typed, a space between them', () => {
    assert.equal(afterDraft('', 'hello'), 'hello');
    assert.equal(afterDraft('  ', 'hello'), 'hello');
    assert.equal(afterDraft('Say', 'hello'), 'Say hello');
    assert.equal(afterDraft('Say ', 'hello'), 'Say hello');
    assert.equal(afterDraft('Say\n', 'hello'), 'Say\nhello');
  });

  it('replaces only what the last transcript wrote, keeping what was typed before dictation began', async () => {
    const composer = new MessageComposerState<Photo>();
    const view = hooked(useDictationDraft<Photo>, composer);
    composer.setText('Book');
    view.current.onStart();
    view.current.onTranscript('a table');
    view.current.onTranscript('a table for two');
    assert.equal(composer.getSnapshot().text, 'Book a table for two');

    // Dictating again, after what the first dictation wrote.
    view.current.onStart();
    view.current.onTranscript('tonight');
    assert.equal(composer.getSnapshot().text, 'Book a table for two tonight');
    await view.unmount();
  });
});

describe('suggestionCard', () => {
  it('makes a plain starter a card that asks its text, and a card ask its title unless it says otherwise', () => {
    assert.deepEqual(suggestionCard('Plan my day'), {
      title: 'Plan my day',
      prompt: 'Plan my day',
    });
    assert.deepEqual(
      suggestionCard({ title: 'Calendar', description: "Today's meetings" }),
      {
        title: 'Calendar',
        description: "Today's meetings",
        prompt: 'Calendar',
      },
    );
    assert.equal(
      suggestionCard({ title: 'Calendar', prompt: "What's on today?" }).prompt,
      "What's on today?",
    );
  });
});

describe('useDictationFlow', () => {
  it('writes into the composer it is given now, not the first one', async () => {
    const first = new MessageComposerState<Photo>({ text: 'First' });
    const second = new MessageComposerState<Photo>({ text: 'Second' });
    const view = hooked(
      (composer: MessageComposerState<Photo>) =>
        useDictationFlow(composer, () => undefined),
      first,
    );
    view.rerender(second);
    const { flow } = view.current;
    flow.started();
    flow.heard('draft');
    flow.stop();
    flow.ended();
    assert.equal(first.getSnapshot().text, 'First');
    assert.equal(second.getSnapshot().text, 'Second draft');
    await view.unmount();
  });
});

describe('DictationFlow', () => {
  const flowFor = (text = '') => {
    const composer = new MessageComposerState<Photo>({ text });
    const sent: string[] = [];
    const flow = new DictationFlow(composer, () =>
      sent.push(composer.getSnapshot().text),
    );
    return { composer, flow, sent };
  };

  it('keeps what was said out of the text until dictation ends, then puts it after what was typed', () => {
    const { composer, flow } = flowFor('Remind me');
    flow.started();
    flow.heard('to call');
    flow.heard('to call mum');
    assert.equal(composer.getSnapshot().text, 'Remind me');
    assert.equal(flow.getSnapshot().phase, 'dictating');
    flow.stop();
    assert.equal(flow.getSnapshot().phase, 'transcribing');
    flow.ended();
    assert.equal(composer.getSnapshot().text, 'Remind me to call mum');
    assert.deepEqual(flow.getSnapshot(), {
      phase: 'idle',
      heard: '',
      error: undefined,
    });
  });

  it('keeps what was said when the recognizer stops on its own after a pause', () => {
    const { composer, flow } = flowFor();
    flow.started();
    flow.heard('hello');
    flow.ended();
    assert.equal(composer.getSnapshot().text, 'hello');
  });

  it('drops what was said on cancel, keeping what was typed', () => {
    const { composer, flow } = flowFor('Draft');
    flow.started();
    flow.heard('never mind');
    flow.cancel();
    flow.ended();
    assert.equal(composer.getSnapshot().text, 'Draft');
    assert.equal(flow.getSnapshot().phase, 'idle');
  });

  it('asks once the last words are in when sent', () => {
    const { flow, sent } = flowFor();
    flow.started();
    flow.heard('what is the weather');
    flow.send();
    assert.deepEqual(sent, []);
    flow.ended();
    assert.deepEqual(sent, ['what is the weather']);
  });

  it('keeps the error, writes and sends nothing when the recognizer is refused', () => {
    const { composer, flow, sent } = flowFor('typed');
    flow.started();
    flow.send();
    flow.failed('not-allowed');
    flow.ended();
    assert.equal(composer.getSnapshot().text, 'typed');
    assert.deepEqual(sent, []);
    assert.equal(flow.getSnapshot().error, 'not-allowed');
    flow.started();
    assert.equal(flow.getSnapshot().error, undefined);
  });

  it('keeps the words heard before an error cut dictation short, and sends nothing', () => {
    const { composer, flow, sent } = flowFor('typed');
    flow.started();
    flow.heard('two whole sentences');
    flow.send();
    flow.failed('network');
    flow.ended();
    assert.equal(composer.getSnapshot().text, 'typed two whole sentences');
    assert.deepEqual(sent, []);
  });
});

describe('useComposerSend', () => {
  type Props = {
    readonly state: AgentSessionState;
    readonly composer: MessageComposerState<Photo>;
    readonly toImages: (
      photos: readonly Photo[],
    ) => Promise<
      ImageSource[] | { images: ImageSource[]; files: FileSource[] }
    >;
    readonly disabled?: boolean;
  };
  const sending = (props: Props) =>
    hooked(
      ({ composer, disabled, state, toImages }: Props) =>
        useComposerSend(state, composer, toImages, disabled),
      props,
    );
  const urls = (photos: readonly Photo[]) =>
    Promise.resolve(
      photos.map(({ name }) => ({ url: `https://cdn.example/${name}` })),
    );

  it("asks the text trimmed, with the picked way to ask's reasoning effort, and empties the composer", async () => {
    const state = AgentSessionState.preview({ messages: [], reply: null });
    const efforts: (string | undefined)[] = [];
    const createResponse = state.createResponse.bind(state);
    state.createResponse = (text, options) => {
      efforts.push(options?.reasoningEffort);
      createResponse(text, options);
    };
    const composer = new MessageComposerState<Photo>({
      selectedChatOption: think,
    });
    const view = sending({ state, composer, toImages: urls });
    composer.setText('  Where is my order?\n ');
    view.current();
    assert.deepEqual(asked(state), ['Where is my order?']);
    assert.deepEqual(efforts, ['high']);
    assert.equal(composer.getSnapshot().text, '');
    assert.equal(composer.getSnapshot().selectedChatOption, think);
    await view.unmount();
  });

  it('sends nothing while blank, disabled or while the agent answers', async () => {
    const idle = AgentSessionState.preview({ messages: [], reply: null });
    const composer = new MessageComposerState<Photo>();
    const view = sending({ state: idle, composer, toImages: urls });
    composer.setText('   ');
    view.current();
    assert.deepEqual(asked(idle), []);

    composer.setText('Hi');
    view.rerender({ state: idle, composer, toImages: urls, disabled: true });
    view.current();
    assert.deepEqual(asked(idle), []);

    const answering = AgentSessionState.preview({
      messages: [],
      status: { kind: 'streaming' },
      reply: null,
    });
    view.rerender({ state: answering, composer, toImages: urls });
    view.current();
    assert.deepEqual(asked(answering), []);
    assert.equal(composer.getSnapshot().text, 'Hi');
    await view.unmount();
  });

  it('saves an edit instead of asking anew, and does not save a blank one', async () => {
    const state = AgentSessionState.preview({ messages: [], reply: null });
    const composer = new MessageComposerState<Photo>();
    const saved: string[] = [];
    const view = sending({ state, composer, toImages: urls });
    composer.startEditing('Plan Lisbon', (text) => saved.push(text));

    composer.setText('  ');
    view.current();
    assert.deepEqual(saved, []);

    composer.setText(' Plan Porto ');
    view.current();
    assert.deepEqual(saved, ['Plan Porto']);
    assert.deepEqual(asked(state), []);
    assert.equal(composer.getSnapshot().editing, undefined);
    assert.equal(composer.getSnapshot().text, '');
    await view.unmount();
  });

  it('blocks only known unsendable attachment statuses and allows custom status values', async () => {
    const state = AgentSessionState.preview({ messages: [], reply: null });
    const composer = new MessageComposerState<
      Photo & { status: string | number }
    >();
    const view = hooked(() => useComposerSend(state, composer, urls), {});
    for (const status of ['loading', 'expired', 'failed']) {
      const [photo] = composer.addAttachments([{ name: 'one', status }]);
      view.current();
      await tick();
      assert.deepEqual(asked(state), []);
      composer.removeAttachment(photo!.id);
    }
    composer.addAttachments([
      { name: 'one', status: 'ready' },
      { name: 'two', status: 200 },
    ]);
    view.current();
    await tick();
    assert.deepEqual(lastImages(state), [
      'https://cdn.example/one',
      'https://cdn.example/two',
    ]);
    await view.unmount();
  });

  it('asks with the pictures made of the photos, starting no second send while they are read', async () => {
    const state = AgentSessionState.preview({ messages: [], reply: null });
    const composer = new MessageComposerState<Photo>();
    const read = deferred<ImageSource[]>();
    let reads = 0;
    const view = sending({
      state,
      composer,
      toImages: () => {
        reads++;
        return read.promise;
      },
    });
    composer.addAttachments([{ name: 'ohrid.jpg' }]);
    view.current();
    view.current();
    assert.equal(reads, 1);

    read.resolve([{ url: 'https://cdn.example/ohrid.jpg' }]);
    await tick();
    assert.deepEqual(asked(state), ['']);
    assert.deepEqual(lastImages(state), ['https://cdn.example/ohrid.jpg']);
    assert.deepEqual(composer.getSnapshot().attachments, []);
    await view.unmount();
  });

  it('asks with the files beside the photos, and counts both as what was read', async () => {
    const state = AgentSessionState.preview({ messages: [], reply: null });
    const composer = new MessageComposerState<Photo>();
    composer.addAttachments([{ name: 'ohrid.jpg' }, { name: 'plan.pdf' }]);
    const images = [{ url: 'https://cdn.example/ohrid.jpg' }];
    const files = [{ url: 'https://cdn.example/plan', name: 'plan.pdf' }];
    const view = sending({
      state,
      composer,
      toImages: () => Promise.resolve({ images, files: [] }),
    });
    view.current();
    await tick();
    assert.deepEqual(asked(state), [], 'the file could not be read');
    assert.equal(composer.getSnapshot().conversionFailureCount, 1);

    view.rerender({
      state,
      composer,
      toImages: () => Promise.resolve({ images, files }),
    });
    view.current();
    await tick();
    assert.deepEqual(
      state.state
        .getLatestValue()
        .messages.at(-1)
        ?.attachments.map(({ kind, name, url }) => [kind, name, url]),
      [
        ['image', undefined, 'https://cdn.example/ohrid.jpg'],
        ['file', 'plan.pdf', 'https://cdn.example/plan'],
      ],
    );
    assert.deepEqual(composer.getSnapshot().attachments, []);
    await view.unmount();
  });

  // Regression: React Native emptied the composer once its photos were read, losing what was
  // written and picked while they were.
  it('keeps the text typed and the photos picked while photos are read', async () => {
    const state = AgentSessionState.preview({ messages: [], reply: null });
    const composer = new MessageComposerState<Photo>();
    const read = deferred<ImageSource[]>();
    const view = sending({ state, composer, toImages: () => read.promise });
    composer.addAttachments([{ name: 'ohrid.jpg' }]);
    composer.setText('Where is this?');
    view.current();

    composer.setText('Where is this? And when was it built?');
    composer.addAttachments([{ name: 'bay.jpg' }]);
    read.resolve([{ url: 'https://cdn.example/ohrid.jpg' }]);
    await tick();

    assert.deepEqual(asked(state), ['Where is this?']);
    assert.equal(composer.getSnapshot().text, 'And when was it built?');
    assert.deepEqual(
      composer.getSnapshot().attachments.map(({ name }) => name),
      ['bay.jpg'],
    );
    await view.unmount();
  });

  it('ignores conversion after unmount, disabling, changing owners or removing an attachment', async () => {
    for (const reason of [
      'unmount',
      'disabled',
      'state',
      'composer',
      'removed',
    ]) {
      const state = AgentSessionState.preview({ messages: [], reply: null });
      const composer = new MessageComposerState<Photo>({
        text: 'Original draft',
      });
      const [photo] = composer.addAttachments([{ name: 'one' }]);
      const read = deferred<ImageSource[]>();
      const props = { state, composer, toImages: () => read.promise };
      const view = sending(props);
      view.current();
      if (reason === 'unmount') await view.unmount();
      if (reason === 'disabled') view.rerender({ ...props, disabled: true });
      if (reason === 'state')
        view.rerender({ ...props, state: AgentSessionState.preview() });
      if (reason === 'composer')
        view.rerender({
          ...props,
          composer: new MessageComposerState<Photo>(),
        });
      if (reason === 'removed') composer.removeAttachment(photo!.id);
      read.resolve([{ url: 'https://cdn.example/one' }]);
      await tick();
      assert.deepEqual(asked(state), [], reason);
      assert.equal(composer.getSnapshot().text, 'Original draft', reason);
      if (reason !== 'unmount') await view.unmount();
    }
  });

  // Regression: the same state and composer carry on over a switch, so what was picked for one
  // conversation went to the next.
  it('never sends what was picked for one conversation to the one moved to meanwhile', async () => {
    const live = () =>
      AgentSessionState.create(() => new Promise<never>(() => {}), {
        startsImmediately: false,
      });
    for (const [moved, state, move] of [
      [
        'a preview reset',
        AgentSessionState.preview({ messages: [], reply: null }),
        (from: AgentSessionState) => from.reset(),
      ],
      ['a reset', live(), (from: AgentSessionState) => from.reset()],
      [
        'a switch',
        live(),
        (from: AgentSessionState) => from.switchTo('sess_2'),
      ],
    ] as const) {
      const composer = new MessageComposerState<Photo>({ text: 'What is it?' });
      composer.addAttachments([{ name: 'plan.pdf' }]);
      const read = deferred<ImageSource[]>();
      const image = [{ url: 'https://cdn.example/plan' }];
      const view = sending({ state, composer, toImages: () => read.promise });
      view.current();
      await move(state);
      read.resolve(image);
      await tick();
      assert.deepEqual(asked(state), [], moved);
      assert.equal(composer.getSnapshot().text, 'What is it?', moved);
      assert.equal(composer.getSnapshot().attachments.length, 1, moved);

      view.current();
      await tick();
      assert.deepEqual(asked(state), ['What is it?'], `${moved}, then sent`);
      await view.unmount();
      // Not waited for: the live ones' session never opens.
      void state.close();
    }
  });

  it('sends to the conversation moved to while the one before is still being read', async () => {
    const state = AgentSessionState.preview({ messages: [], reply: null });
    const composer = new MessageComposerState<Photo>({ text: 'First' });
    composer.addAttachments([{ name: 'plan.pdf' }]);
    const reads = [deferred<ImageSource[]>(), deferred<ImageSource[]>()];
    let started = 0;
    const view = sending({
      state,
      composer,
      toImages: () => reads[started++]!.promise,
    });
    view.current();
    await state.reset();
    composer.setText('Second');
    view.current();
    assert.equal(started, 2, 'the send in the next conversation was ignored');

    // The first is read while the second still is: the second goes out once, on its own.
    reads[0]!.resolve([{ url: 'https://cdn.example/first' }]);
    await tick();
    view.current();
    assert.equal(started, 2, 'the second question was sent twice');
    reads[1]!.resolve([{ url: 'https://cdn.example/second' }]);
    await tick();
    assert.deepEqual(asked(state), ['Second']);
    assert.deepEqual(lastImages(state), ['https://cdn.example/second']);
    await view.unmount();
  });

  it('preserves a partial or failed conversion with text and allows retry', async () => {
    const state = AgentSessionState.preview({ messages: [], reply: null });
    const composer = new MessageComposerState<Photo>({ text: 'Both photos' });
    composer.addAttachments([{ name: 'one' }, { name: 'two' }]);
    const view = sending({ state, composer, toImages: urls });
    for (const toImages of [
      () => {
        throw new Error('sync');
      },
      () => Promise.reject(new Error('async')),
      () => Promise.resolve([{ url: 'https://cdn.example/one' }]),
    ]) {
      view.rerender({ state, composer, toImages });
      view.current();
      await tick();
      assert.deepEqual(asked(state), []);
      assert.equal(composer.getSnapshot().text, 'Both photos');
      assert.equal(composer.getSnapshot().attachments.length, 2);
      assert.ok(composer.getSnapshot().conversionFailureCount);
    }
    view.rerender({ state, composer, toImages: urls });
    view.current();
    await tick();
    assert.deepEqual(asked(state), ['Both photos']);
    assert.equal(lastImages(state).length, 2);
    assert.equal(composer.getSnapshot().conversionFailureCount, undefined);
    await view.unmount();
  });
});
