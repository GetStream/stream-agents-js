---
'@stream-io/stream-agents-react-native': patch
---

The photos in a person's message show as in the design: one alone at its own shape above the text, several as a stack of cards to swipe through. A tap opens them over the whole screen, where they can be swiped between, zoomed, shared and saved to the device.

- Breaking: a person's photos go to the new `MessageMedia` slot, all of a message's together, rather than one by one to `Attachment`, which keeps the other files. Their styles are `message.media` and `message.mediaViewer`.
- `MessageMediaView` and `MediaViewer` are exported.
- Saving a photo needs `expo-media-library` or `@react-native-camera-roll/camera-roll` in the app; without either, the viewer offers no download. The app needs a new native build to share and save.
