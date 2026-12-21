import { AgentSessionState } from '@stream-io/stream-agents/chat';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';

import { thinkHarderChatOption } from '../src/composer/chat-options/thinkHarder';
import {
  MessageComposer,
  type MessageComposerProps,
} from '../src/composer/MessageComposer';
import { MessageComposerState } from '../src/composer/MessageComposerState';
import { photoReadFailure } from '../src/composer/photoLoading';
import { englishT } from './fixtures';
import { givePhotoFiles, pendingPhotoFile, type PhotoFile } from './photoFiles';

type FakeAsset = { fileName: string; mimeType: string; uri: string };

// `expo-image-picker` as the app would have it: what the person picks next is `library`, and the
// picker can't return more than the `selectionLimit` it is opened with.
jest.mock(
  'expo-image-picker',
  () => {
    const picker = {
      library: [] as FakeAsset[],
      launchImageLibraryAsync: jest.fn(
        (options: {
          selectionLimit: number;
        }): Promise<{ assets: FakeAsset[]; canceled: boolean }> =>
          Promise.resolve({
            assets: picker.library.slice(0, options.selectionLimit),
            canceled: false,
          }),
      ),
      launchCameraAsync: () => Promise.resolve({ assets: [], canceled: true }),
      getCameraPermissionsAsync: () =>
        Promise.resolve({ canAskAgain: true, granted: true }),
      requestCameraPermissionsAsync: () =>
        Promise.resolve({ canAskAgain: true, granted: true }),
    };
    return picker;
  },
  { virtual: true },
);

const fakePicker = (): {
  library: FakeAsset[];
  launchImageLibraryAsync: jest.Mock;
} => require('expo-image-picker');

const photo = (name: string): FakeAsset => ({
  fileName: name,
  mimeType: 'image/jpeg',
  uri: `file:///${name}`,
});

let takeFiles = () => {};
const files = (on: Record<string, PhotoFile>) => {
  takeFiles = givePhotoFiles(on);
};
afterEach(() => {
  takeFiles();
  fakePicker().launchImageLibraryAsync.mockClear();
});

const setUp = (props: Partial<MessageComposerProps> = {}) => {
  const state = AgentSessionState.preview({ messages: [], reply: null });
  const composer = new MessageComposerState();
  render(<MessageComposer {...props} composerState={composer} state={state} />);
  return { composer, state };
};

const lastAsked = (state: AgentSessionState) =>
  state.state.getLatestValue().messages.at(-1);

const pickPhotos = async () => {
  fireEvent.press(screen.getByRole('button', { name: 'Add attachments' }));
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name: 'Photos' }));
  });
};

const statuses = (composer: MessageComposerState) =>
  composer.getSnapshot().attachments.map(({ status }) => status ?? 'ready');

describe('MessageComposer photos that cannot be sent yet', () => {
  // Defect: a photo shows nothing while its bytes are read, or is sent before they are in.
  it('shows a photo at once while it loads, and holds the send until it has', async () => {
    const read = pendingPhotoFile();
    files({ 'file:///ohrid.jpg': read.file });
    fakePicker().library = [photo('ohrid.jpg')];
    const { composer, state } = setUp();

    await pickPhotos();
    fireEvent.changeText(
      screen.getByPlaceholderText('Ask anything'),
      'Where is this?',
    );

    expect(statuses(composer)).toEqual(['loading']);
    expect(
      screen.getByText('Sending is paused until photos finish loading.'),
    ).toBeTruthy();
    expect(screen.getByLabelText('Loading photo 1 of 1')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    expect(lastAsked(state)).toBeUndefined();

    await act(async () => read.resolve('AAAA'));

    expect(statuses(composer)).toEqual(['ready']);
    expect(
      screen.queryByText('Sending is paused until photos finish loading.'),
    ).toBeNull();
    expect(screen.getByLabelText('Photo 1 of 1')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() =>
      expect(lastAsked(state)?.attachments.map(({ url }) => url)).toEqual([
        'data:image/jpeg;base64,AAAA',
      ]),
    );
  });

  // Defect: a photo that couldn't be read is dropped from the question without a word.
  it('says a photo could not be added, and Retry reads it again', async () => {
    const reads: Record<string, PhotoFile> = {
      'file:///pass.jpg': 'BBBB',
      'file:///gate.jpg': new Error('the photo could not be decoded'),
    };
    files(reads);
    fakePicker().library = [photo('pass.jpg'), photo('gate.jpg')];
    const { composer, state } = setUp();

    await pickPhotos();

    await waitFor(() =>
      expect(statuses(composer)).toEqual(['ready', 'failed']),
    );
    expect(screen.getByText('One photo could not be added.')).toBeTruthy();
    expect(screen.getByLabelText('Photo 2 of 2 failed to load')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    expect(lastAsked(state)).toBeUndefined();

    reads['file:///gate.jpg'] = 'GGGG';
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    });

    expect(statuses(composer)).toEqual(['ready', 'ready']);
    fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(lastAsked(state)?.attachments).toHaveLength(2));
  });

  // Defect: a photo that failed keeps the question from being sent even once it is removed.
  it('sends the rest once a photo that failed is removed', async () => {
    files({
      'file:///pass.jpg': 'BBBB',
      'file:///gate.jpg': new Error('the photo could not be decoded'),
    });
    fakePicker().library = [photo('pass.jpg'), photo('gate.jpg')];
    const { composer, state } = setUp();

    await pickPhotos();
    await waitFor(() =>
      expect(statuses(composer)).toEqual(['ready', 'failed']),
    );

    fireEvent.press(
      screen.getByRole('button', { name: 'Remove photo 2 of 2' }),
    );
    expect(screen.queryByText('One photo could not be added.')).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() =>
      expect(lastAsked(state)?.attachments.map(({ url }) => url)).toEqual([
        'data:image/jpeg;base64,BBBB',
      ]),
    );
  });

  // Defect: a photo no longer on the device offers a retry that can never work.
  it('says photo access expired, and Choose again picks a photo in its place', async () => {
    files({ 'file:///pass.jpg': 'BBBB', 'file:///new.jpg': 'NNNN' });
    fakePicker().library = [photo('pass.jpg'), photo('gone.jpg')];
    const { composer } = setUp({ maxAttachments: 2 });

    await pickPhotos();
    await waitFor(() =>
      expect(statuses(composer)).toEqual(['ready', 'expired']),
    );
    expect(screen.getByText('Photo access expired.')).toBeTruthy();

    fakePicker().library = [photo('new.jpg')];
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Choose again' }));
    });

    expect(fakePicker().launchImageLibraryAsync).toHaveBeenLastCalledWith(
      expect.objectContaining({ selectionLimit: 1 }),
    );
    await waitFor(() =>
      expect(
        composer
          .getSnapshot()
          .attachments.map(({ name, status }) => [name, status ?? 'ready']),
      ).toEqual([
        ['pass.jpg', 'ready'],
        ['new.jpg', 'ready'],
      ]),
    );
  });

  // Defect: no limit on the photos picked, or a picker that offers more than there is room for.
  it('offers only the room left, and no photos once full', async () => {
    files({
      'file:///a.jpg': 'AAAA',
      'file:///b.jpg': 'BBBB',
      'file:///c.jpg': 'CCCC',
    });
    fakePicker().library = [photo('a.jpg')];
    const { composer } = setUp({
      chatOptions: [thinkHarderChatOption(englishT)],
      maxAttachments: 2,
    });

    await pickPhotos();
    expect(fakePicker().launchImageLibraryAsync).toHaveBeenLastCalledWith(
      expect.objectContaining({ selectionLimit: 2 }),
    );
    expect(
      screen.queryByText('Remove an attachment to add another.'),
    ).toBeNull();

    fakePicker().library = [photo('b.jpg'), photo('c.jpg')];
    await pickPhotos();
    expect(fakePicker().launchImageLibraryAsync).toHaveBeenLastCalledWith(
      expect.objectContaining({ selectionLimit: 1 }),
    );
    await waitFor(() => expect(statuses(composer)).toEqual(['ready', 'ready']));
    expect(
      screen.getByText('Remove an attachment to add another.'),
    ).toBeTruthy();

    fireEvent.press(screen.getByRole('button', { name: 'Add attachments' }));
    expect(screen.queryByRole('button', { name: 'Photos' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Camera' })).toBeNull();
    expect(screen.getByRole('radio')).toBeTruthy();
  });

  // Defect: a "+" that opens an empty menu once no more photos fit and there is nothing else in it.
  it("can't open the menu once full when photos are all it offers", () => {
    const { composer } = setUp({ maxAttachments: 1 });
    act(() => {
      composer.addAttachments([
        { base64: 'AAAA', name: 'a.jpg', uri: 'file:///a.jpg' },
      ]);
    });

    expect(
      screen.getByRole('button', { name: 'Add attachments' }),
    ).toBeDisabled();
  });
});

describe('photoReadFailure', () => {
  // Defect: a photo that is gone offered a retry, or one that failed to read offered a new pick.
  it('tells a photo that is gone from one that failed to read', async () => {
    files({ 'file:///here.jpg': new Error('the photo could not be decoded') });

    await expect(photoReadFailure('file:///here.jpg')).resolves.toBe('failed');
    await expect(photoReadFailure('file:///gone.jpg')).resolves.toBe('expired');
  });
});
