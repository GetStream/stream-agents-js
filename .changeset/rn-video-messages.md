---
'@stream-io/stream-agents-react-native': patch
---

The videos in a person's message show as in the design, with its photos: one alone at its own shape, several as cards of the stack. A tap on one alone plays it in place, and pauses it again, with its length on a badge that counts up as it plays. It stops as it scrolls out of view or as another one plays, and one that can't load is tapped to try again. Nothing of a video loads before it plays: until then it shows its `thumb_url`, or a plain card without one. A video in the stack opens the viewer and plays there, unless the system asks for less motion, and can be shared and saved like a photo.

- They play with `expo-video` or `react-native-video`; without either, a video stays a file that opens where the device plays it.
- With a player in the app, a person's videos go to the `MessageMedia` slot with the photos, rather than to `Attachment`. `message.media` gains the `playButton`, `badge` and `badgeText` styles.
