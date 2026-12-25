import { AgentSessionState } from '@stream-io/stream-agents/chat';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';

import {
  MessageComposer,
  type MessageComposerProps,
} from '../src/composer/MessageComposer';
import { MessageComposerState } from '../src/composer/MessageComposerState';
import { givePhotoFiles, pendingPhotoFile, type PhotoFile } from './photoFiles';

type FakeFile = {
  mimeType?: string;
  name: string;
  size?: number | undefined;
  uri: string;
};

// `expo-document-picker` as the app would have it: what the person picks next is `picked`, and
// nothing when they cancel.
jest.mock(
  'expo-document-picker',
  () => {
    const picker: {
      getDocumentAsync: jest.Mock;
      picked: FakeFile | undefined;
    } = {
      picked: undefined,
      getDocumentAsync: jest.fn(() =>
        Promise.resolve(
          picker.picked
            ? { assets: [picker.picked], canceled: false }
            : { assets: null, canceled: true },
        ),
      ),
    };
    return picker;
  },
  { virtual: true },
);

const fakePicker = (): {
  picked: FakeFile | undefined;
  getDocumentAsync: jest.Mock;
} => require('expo-document-picker');

const PDF: FakeFile = {
  mimeType: 'application/pdf',
  name: 'Quarterly report.pdf',
  size: 2.4 * 1024 * 1024,
  uri: 'file:///report.pdf',
};

let takeFiles = () => {};
const files = (on: Record<string, PhotoFile>) => {
  takeFiles = givePhotoFiles(on);
};
afterEach(() => {
  takeFiles();
  fakePicker().getDocumentAsync.mockClear();
});

const setUp = (props: Partial<MessageComposerProps> = {}) => {
  const state = AgentSessionState.preview({ messages: [], reply: null });
  const createResponse = jest.spyOn(state, 'createResponse');
  const composer = new MessageComposerState();
  render(<MessageComposer {...props} composerState={composer} state={state} />);
  return { composer, createResponse, state };
};

const openMenu = () =>
  fireEvent.press(screen.getByRole('button', { name: 'Add files' }));

const pick = async (file: FakeFile | undefined) => {
  fakePicker().picked = file;
  openMenu();
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name: 'Files' }));
  });
};

const send = () =>
  fireEvent.press(screen.getByRole('button', { name: 'Send' }));

describe('MessageComposer files', () => {
  // Defect: a file sent as a photo, which the router refuses, or without its name.
  it('sends a PDF as a file the agent reads, with its name', async () => {
    files({ 'file:///report.pdf': 'JVBE' });
    const { composer, createResponse } = setUp();

    await pick(PDF);

    expect(screen.getByText('Quarterly report.pdf')).toBeTruthy();
    expect(screen.getByText('2.40 MB')).toBeTruthy();
    fireEvent.changeText(
      screen.getByPlaceholderText('Ask anything'),
      'Sum this up',
    );
    send();

    await waitFor(() =>
      expect(createResponse).toHaveBeenCalledWith(
        'Sum this up',
        expect.objectContaining({
          files: [
            {
              name: 'Quarterly report.pdf',
              url: 'data:application/pdf;base64,JVBE',
            },
          ],
          images: [],
        }),
      ),
    );
    expect(composer.getSnapshot().attachments).toEqual([]);
  });

  // Defect: a question sent while its file is still being read goes without it.
  it('holds the send while the file is read', async () => {
    const read = pendingPhotoFile();
    files({ 'file:///report.pdf': read.file });
    const { createResponse } = setUp();

    await pick(PDF);
    expect(screen.getByTestId('ai-composer-file-loading')).toBeTruthy();
    send();
    expect(createResponse).not.toHaveBeenCalled();

    await act(async () => read.resolve('JVBE'));
    expect(screen.getByTestId('ai-composer-file-ready')).toBeTruthy();
    send();
    await waitFor(() => expect(createResponse).toHaveBeenCalledTimes(1));
  });

  // Defect: a second file the router refuses the whole question for.
  it('offers one file per question, and another once it is removed', async () => {
    files({ 'file:///report.pdf': 'JVBE' });
    setUp({ enableAttachments: true });

    await pick(PDF);
    expect(screen.getByRole('button', { name: 'Add files' })).toBeDisabled();

    fireEvent.press(
      screen.getByRole('button', { name: 'Remove Quarterly report.pdf' }),
    );
    openMenu();
    expect(screen.getByRole('button', { name: 'Files' })).toBeTruthy();
  });

  // Defect: a file over the router's limit is read into memory and refused only once it is sent.
  it('says a file is too large, reads none of it, and sends once it is removed', async () => {
    files({});
    const { composer, createResponse } = setUp();

    await pick({ ...PDF, size: 9 * 1024 * 1024 });

    expect(screen.getByText('File too large')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(composer.getSnapshot().attachments[0]?.base64).toBeUndefined();
    fireEvent.changeText(screen.getByPlaceholderText('Ask anything'), 'Hi');
    send();
    expect(createResponse).not.toHaveBeenCalled();

    fireEvent.press(
      screen.getByRole('button', { name: 'Remove Quarterly report.pdf' }),
    );
    send();
    expect(createResponse).toHaveBeenCalledTimes(1);
  });

  // Defect: a file provider that doesn't say a file's size lets one of any size through.
  it('finds a file too large once it is read when its size was unknown', async () => {
    files({ 'file:///report.pdf': 'A'.repeat(12 * 1024 * 1024) });
    setUp();

    await pick({ ...PDF, size: undefined });

    await waitFor(() =>
      expect(screen.getByText('File too large')).toBeTruthy(),
    );
  });

  // Defect: a file provider that ignores the types asked for sends the agent what it can't read.
  it('says a file of another kind is unsupported', async () => {
    files({});
    setUp();

    await pick({
      mimeType: 'application/zip',
      name: 'trip.zip',
      size: 10,
      uri: 'file:///trip.zip',
    });

    expect(screen.getByText('Unsupported attachment')).toBeTruthy();
  });

  // Defect: a Word file whose provider doesn't know its type is refused, or passes for a photo.
  it('takes a Word file by its name when it comes without a type', async () => {
    files({ 'file:///plan.docx': 'UEsD' });
    const { createResponse } = setUp();

    await pick({ name: 'plan.docx', size: 10, uri: 'file:///plan.docx' });
    send();

    await waitFor(() =>
      expect(createResponse).toHaveBeenCalledWith(
        '',
        expect.objectContaining({
          files: [
            {
              name: 'plan.docx',
              url: 'data:application/octet-stream;base64,UEsD',
            },
          ],
        }),
      ),
    );
  });

  // Defect: a file that couldn't be read has to be found and picked again.
  it('reads a file that failed again on Retry', async () => {
    const on: Record<string, PhotoFile> = {
      'file:///report.pdf': new Error('the file could not be read'),
    };
    files(on);
    setUp();

    await pick(PDF);
    await waitFor(() =>
      expect(screen.getByText("Couldn't be added")).toBeTruthy(),
    );

    on['file:///report.pdf'] = 'JVBE';
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    });
    expect(screen.getByTestId('ai-composer-file-ready')).toBeTruthy();
  });

  // Defect: the only photo read out as "photo 2 of 2" once a file is next to it.
  it('counts photos apart from files when it names them', async () => {
    files({ 'file:///report.pdf': 'JVBE', 'file:///cat.jpg': 'Y2F0' });
    const { composer } = setUp();

    await pick(PDF);
    act(() => {
      composer.addAttachments([{ name: 'cat.jpg', uri: 'file:///cat.jpg' }]);
    });

    expect(screen.getByLabelText('Photo 1 of 1')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Remove photo 1 of 1' }),
    ).toBeTruthy();
  });

  it('adds nothing when the person cancels', async () => {
    const { composer } = setUp();
    await pick(undefined);
    expect(composer.getSnapshot().attachments).toEqual([]);
  });

  // Defect: files offered to a guest, whose token may not send them.
  it('offers no files with `enableFiles` or `enableAttachments` off', () => {
    const { unmount } = render(
      <MessageComposer
        enableFiles={false}
        state={AgentSessionState.preview({ messages: [], reply: null })}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Add files' })).toBeNull();
    unmount();
    setUp({ enableAttachments: false });
    expect(screen.queryByRole('button', { name: 'Add files' })).toBeNull();
  });
});
