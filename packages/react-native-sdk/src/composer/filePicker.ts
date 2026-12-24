import { DOCUMENT_TYPES, refusalOf } from './files';
import type { PickedAttachment } from './mediaPicker';

/** Opens the system's file picker for a document. None when the person cancels. */
export type FilePicker = () => Promise<PickedAttachment[]>;

// Only the parts of the optional pickers read here.
type ExpoDocumentPicker = {
  getDocumentAsync: (options: Record<string, unknown>) => Promise<{
    assets:
      { mimeType?: string; name: string; size?: number; uri: string }[] | null;
    canceled: boolean;
  }>;
};
type RNDocumentPicker = {
  pick: (options: Record<string, unknown>) => Promise<
    {
      name: string | null;
      size: number | null;
      type: string | null;
      uri: string;
    }[]
  >;
  types: { doc: string; docx: string; pdf: string };
};

let expoDocumentPicker: ExpoDocumentPicker | undefined;
let rnDocumentPicker: RNDocumentPicker | undefined;

try {
  rnDocumentPicker = require('@react-native-documents/picker');
} catch {
  // `@react-native-documents/picker` is not installed.
}
try {
  expoDocumentPicker = require('expo-document-picker');
} catch {
  // `expo-document-picker` is not installed.
}

const fileOf = (file: {
  mimeType: string | undefined;
  name: string | undefined;
  size: number | undefined;
  uri: string;
}): PickedAttachment => {
  // Without a type it would pass for a photo.
  const typed = {
    ...file,
    mimeType: file.mimeType || 'application/octet-stream',
  };
  const refusal = refusalOf(typed);
  return refusal
    ? { ...typed, refusal, status: 'failed' }
    : { ...typed, status: 'loading' };
};

const expoPicker =
  (picker: ExpoDocumentPicker): FilePicker =>
  async () => {
    try {
      const { assets, canceled } = await picker.getDocumentAsync({
        copyToCacheDirectory: true,
        multiple: false,
        type: DOCUMENT_TYPES,
      });
      return canceled || !assets
        ? []
        : assets.map(({ mimeType, name, size, uri }) =>
            fileOf({ mimeType, name, size, uri }),
          );
    } catch (error) {
      console.log('Error while picking a file', error);
      return [];
    }
  };

const rnPicker =
  ({ pick, types }: RNDocumentPicker): FilePicker =>
  async () => {
    try {
      const picked = await pick({
        allowMultiSelection: false,
        mode: 'import',
        type: [types.pdf, types.doc, types.docx],
      });
      return picked.map(({ name, size, type, uri }) =>
        fileOf({
          mimeType: type ?? undefined,
          name: name ?? undefined,
          size: size ?? undefined,
          uri,
        }),
      );
    } catch (error) {
      if ((error as { code?: string }).code !== 'OPERATION_CANCELED') {
        console.log('Error while picking a file', error);
      }
      return [];
    }
  };

/** The app's file picker, or undefined when it has neither, and the composer offers no files. */
export const filePicker: FilePicker | undefined = rnDocumentPicker
  ? rnPicker(rnDocumentPicker)
  : expoDocumentPicker
    ? expoPicker(expoDocumentPicker)
    : undefined;
