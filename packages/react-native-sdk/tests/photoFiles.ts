import { Image } from 'react-native';

// The photo files on a device, as `XMLHttpRequest`, `FileReader` and `Image.getSize` see them in
// React Native: each URL's bytes in base64, an error reading them fails with while the photo is
// still there, or a promise of either, to keep it loading. A URL that isn't here is a photo that
// is gone.
export type PhotoFile = string | Error | Promise<string>;

type FakeBlob = { readonly base64: string; readonly size: number };

class FakeFileReader {
  result: string | null = null;
  error: Error | null = null;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;

  readAsDataURL(blob: FakeBlob) {
    queueMicrotask(() => {
      this.result = `data:application/octet-stream;base64,${blob.base64}`;
      this.onload?.();
    });
  }
}

/** Puts `files` on the device until the returned function takes them away again. */
export const givePhotoFiles = (files: Record<string, PhotoFile>) => {
  const XMLHttpRequest = globalThis.XMLHttpRequest;
  const FileReader = globalThis.FileReader;

  class FakeXMLHttpRequest {
    responseType = '';
    response: FakeBlob | null = null;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    private uri = '';

    open(_method: string, uri: string) {
      this.uri = uri;
    }

    send() {
      const file = files[this.uri];
      Promise.resolve(file)
        .then((base64) => {
          if (typeof base64 !== 'string') {
            throw base64;
          }
          this.response = { base64, size: base64.length };
          this.onload?.();
        })
        .catch(() => this.onerror?.());
    }
  }

  globalThis.XMLHttpRequest =
    FakeXMLHttpRequest as unknown as typeof globalThis.XMLHttpRequest;
  globalThis.FileReader =
    FakeFileReader as unknown as typeof globalThis.FileReader;
  const getSize = jest
    .spyOn(Image, 'getSize')
    .mockImplementation((uri, found, gone) => {
      if (uri in files) {
        found(1, 1);
      } else {
        gone?.(new Error(`no photo at ${uri}`));
      }
      return Promise.resolve({ height: 1, width: 1 });
    });
  return () => {
    globalThis.XMLHttpRequest = XMLHttpRequest;
    globalThis.FileReader = FileReader;
    getSize.mockRestore();
  };
};

/** A photo read that stays loading until it is told how it ends. */
export const pendingPhotoFile = () => {
  let settle!: {
    resolve: (base64: string) => void;
    reject: (e: Error) => void;
  };
  const file = new Promise<string>((resolve, reject) => {
    settle = { reject, resolve };
  });
  return { file, ...settle };
};
