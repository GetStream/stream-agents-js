import { AgentSessionState } from '@stream-io/stream-agents/chat';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';

import { MessageComposer } from '../src/composer/MessageComposer';
import { MessageComposerState } from '../src/composer/MessageComposerState';
import { givePhotoFiles } from './photoFiles';

type FakeAsset = {
  base64?: string;
  fileName?: string | null;
  mimeType: string;
  uri: string;
  width: number;
  height: number;
};

// `expo-image-picker` as the app would have it, with a library of one photo and a camera. Like the
// real one, it reads a photo's bytes only when asked to, which the composer no longer does: it
// reads them from the file once the photo shows.
jest.mock(
  'expo-image-picker',
  () => {
    const withBytes = (assets: FakeAsset[], options: { base64?: boolean }) =>
      assets.map(({ base64, ...asset }) =>
        options.base64 ? { ...asset, base64 } : asset,
      );
    const picker = {
      camera: { canAskAgain: false, granted: false },
      library: [
        {
          base64: 'AAAA',
          fileName: 'ohrid.jpg',
          height: 800,
          mimeType: 'image/jpeg',
          uri: 'file:///ohrid.jpg',
          width: 1200,
        },
      ],
      shot: [
        {
          base64: 'CCCC',
          fileName: null,
          height: 600,
          mimeType: 'image/jpeg',
          uri: 'file:///DCIM/shot.jpg',
          width: 800,
        },
      ],
      getCameraPermissionsAsync: () => Promise.resolve(picker.camera),
      requestCameraPermissionsAsync: () => Promise.resolve(picker.camera),
      getMediaLibraryPermissionsAsync: jest.fn(() =>
        Promise.resolve({ canAskAgain: true, granted: true }),
      ),
      requestMediaLibraryPermissionsAsync: jest.fn(() =>
        Promise.resolve({ canAskAgain: true, granted: true }),
      ),
      launchImageLibraryAsync: (options: { base64?: boolean }) =>
        Promise.resolve({
          assets: withBytes(picker.library, options),
          canceled: false,
        }),
      launchCameraAsync: (options: { base64?: boolean }) =>
        Promise.resolve({
          assets: withBytes(picker.shot, options),
          canceled: false,
        }),
    };
    return picker;
  },
  { virtual: true },
);

const fakePicker = (): {
  camera: { canAskAgain: boolean; granted: boolean };
  getMediaLibraryPermissionsAsync: jest.Mock;
  requestMediaLibraryPermissionsAsync: jest.Mock;
} => require('expo-image-picker');

let takeFiles: () => void;
beforeEach(() => {
  takeFiles = givePhotoFiles({
    'file:///ohrid.jpg': 'AAAA',
    'file:///DCIM/shot.jpg': 'CCCC',
  });
});
afterEach(() => takeFiles());

const setUp = (enableAttachments?: boolean) => {
  const state = AgentSessionState.preview({ messages: [], reply: null });
  const composer = new MessageComposerState();
  render(
    <MessageComposer
      composerState={composer}
      enableAttachments={enableAttachments}
      state={state}
    />,
  );
  return { composer, state };
};

const openMenu = () =>
  fireEvent.press(screen.getByRole('button', { name: 'Add attachments' }));

// The menu closes as the picker opens; what it gives comes once the picker has closed.
const pick = async (item: 'Camera' | 'Photos') => {
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name: item }));
  });
  await waitFor(() =>
    expect(screen.queryByTestId('ai-composer-attach-menu')).toBeNull(),
  );
};

describe('MessageComposer with a photo picker', () => {
  // Defect: picked photos not added to the composer, or read without their bytes, which leaves
  // only a local file URL the router can't reach.
  it('adds the photos picked from the library with their bytes, closes the menu, and asks with them', async () => {
    const { composer, state } = setUp();

    openMenu();
    await pick('Photos');

    await waitFor(() =>
      expect(composer.getSnapshot().attachments).toEqual([
        expect.objectContaining({
          base64: 'AAAA',
          mimeType: 'image/jpeg',
          name: 'ohrid.jpg',
          status: undefined,
          uri: 'file:///ohrid.jpg',
        }),
      ]),
    );
    expect(composer.getSnapshot().pickerShown).toBe(false);
    // The system picker needs no permission to the photo library.
    expect(fakePicker().getMediaLibraryPermissionsAsync).not.toHaveBeenCalled();
    expect(
      fakePicker().requestMediaLibraryPermissionsAsync,
    ).not.toHaveBeenCalled();

    fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() =>
      expect(
        state.state
          .getLatestValue()
          .messages.at(-1)
          ?.attachments.map(({ url }) => url),
      ).toEqual(['data:image/jpeg;base64,AAAA']),
    );
  });

  // Defect: a camera the person may not use leaves the menu open, or adds an empty photo; a photo
  // it takes has no name to show or remove it by.
  it("adds nothing when the camera isn't allowed, and a named photo once it is", async () => {
    const { composer } = setUp();
    fakePicker().camera = { canAskAgain: false, granted: false };

    openMenu();
    await pick('Camera');
    expect(composer.getSnapshot().attachments).toEqual([]);

    fakePicker().camera = { canAskAgain: true, granted: true };
    openMenu();
    await pick('Camera');

    await waitFor(() =>
      expect(composer.getSnapshot().attachments).toEqual([
        expect.objectContaining({
          base64: 'CCCC',
          name: expect.stringMatching(/^image_.+\.jpg$/),
          status: undefined,
          uri: 'file:///DCIM/shot.jpg',
        }),
      ]),
    );
    expect(
      screen.getByRole('button', { name: 'Remove photo 1 of 1' }),
    ).toBeTruthy();
  });

  // Defect: photos offered though the app turned attachments off.
  it('offers no photos with attachments off', () => {
    setUp(false);

    expect(
      screen.queryByRole('button', { name: 'Add attachments' }),
    ).toBeNull();
  });
});
