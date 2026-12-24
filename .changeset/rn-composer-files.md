---
'@stream-io/stream-agents-react-native': patch
---

People can send the agent a PDF or Word file. With `expo-document-picker` or `@react-native-documents/picker` in the app, the composer's plus menu has a "Files" item. One file goes with a question, up to 8 MB, and shows in the composer as a card with its type, name and size. The app needs a new native build for the picker.

- Files are on by default where a picker is installed. Set `enableFiles={false}` where the router takes none, such as for guests, whose tokens may not send files. `maxAttachments` counts photos and files together.
- `images` may return `{ images, files }` in place of a list of images.
- What can't be sent says so on itself rather than in a bar above the composer: a photo that failed is tapped to try it again, or to choose another when it is gone from the device, and a file says it is too large, not supported, or couldn't be added, with a Retry. The bar stays only for when your own `images` fails.
- The attach menu follows the new design: it opens over the plus rather than above it, with larger rows and round icons.
- A `ComposerPickerView` of your own gets `onPickFiles`, undefined where no file can be added, and a `ComposerInputView` gets `onRetryAttachment`. A picked file's styles are `composer.attachmentFile`, `attachmentFileName` and `attachmentFileDetails`.
- The composer's texts for what couldn't be added are now `composer.attachments.failed.error` and the `composer.file.*` ones.
