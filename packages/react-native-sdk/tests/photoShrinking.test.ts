import {
  LONGEST_PHOTO_SIDE,
  PHOTO_QUALITY,
} from '@stream-io/stream-agents/react';

import type { ComposerAttachment } from '../src/composer/MessageComposerState';
import { loadPhotos, readPhoto } from '../src/composer/photoLoading';
import { givePhotoFiles } from './photoFiles';

let mockPhotos: { shrinkPhoto: jest.Mock } | null = null;
jest.mock('../src/native-specs/NativeStreamAgentsPhotos', () => ({
  __esModule: true,
  get default() {
    return mockPhotos;
  },
}));

let takeFiles: () => void;
beforeEach(() => {
  takeFiles = givePhotoFiles({
    'file:///here.png': 'ORIGINAL',
    'ph://asset-1': 'ASSET',
  });
});
afterEach(() => {
  takeFiles();
  mockPhotos = null;
});

const photo = (uri: string): ComposerAttachment => ({
  id: uri,
  mimeType: 'image/png',
  uri,
});

const loaded = async (uri: string) => {
  const changes: Partial<ComposerAttachment>[] = [];
  loadPhotos({ updateAttachment: (_, change) => changes.push(change) }, [
    photo(uri),
  ]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  return changes;
};

describe('readPhoto', () => {
  it('shrinks a photo on the device natively, the same for file and content URLs', async () => {
    mockPhotos = {
      shrinkPhoto: jest.fn((uri: string) => Promise.resolve(`SHRUNK ${uri}`)),
    };

    await expect(readPhoto('file:///here.png')).resolves.toEqual({
      base64: 'SHRUNK file:///here.png',
      mimeType: 'image/jpeg',
    });
    await expect(readPhoto('content://media/picker/1')).resolves.toEqual({
      base64: 'SHRUNK content://media/picker/1',
      mimeType: 'image/jpeg',
    });
    expect(mockPhotos.shrinkPhoto.mock.calls).toEqual([
      ['file:///here.png', LONGEST_PHOTO_SIDE, PHOTO_QUALITY],
      ['content://media/picker/1', LONGEST_PHOTO_SIDE, PHOTO_QUALITY],
    ]);

    await expect(readPhoto('ph://asset-1')).resolves.toEqual({
      base64: 'ASSET',
    });
    expect(mockPhotos.shrinkPhoto).toHaveBeenCalledTimes(2);
  });

  it('reads the bytes as they are in an app built without the native module', async () => {
    await expect(readPhoto('file:///here.png')).resolves.toEqual({
      base64: 'ORIGINAL',
    });
  });
});

describe('loadPhotos', () => {
  it('keeps a shrunk photo as a JPEG, and tells a failed read from an expired photo', async () => {
    mockPhotos = {
      shrinkPhoto: jest.fn((uri: string) =>
        uri === 'file:///here.png'
          ? Promise.resolve('SHRUNK')
          : Promise.reject(new Error('could not be read')),
      ),
    };

    expect(await loaded('file:///here.png')).toEqual([
      { status: 'loading' },
      { base64: 'SHRUNK', mimeType: 'image/jpeg', status: undefined },
    ]);
    expect(await loaded('file:///gone.png')).toEqual([
      { status: 'loading' },
      { status: 'expired' },
    ]);

    mockPhotos.shrinkPhoto.mockImplementation(() =>
      Promise.reject(new Error('could not be read')),
    );
    expect(await loaded('file:///here.png')).toEqual([
      { status: 'loading' },
      { status: 'failed' },
    ]);
  });
});
