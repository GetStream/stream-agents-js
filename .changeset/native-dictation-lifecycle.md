---
'@stream-io/stream-agents-react-native': patch
---

Prevent a late microphone permission response from starting dictation or a voice call after you leave or switch conversations. Rebuild the native app to keep queued speech events from a cancelled recording out of the next recording.

**Breaking.** Only the hook that started dictation can stop or cancel it, and unmounting it releases the microphone.
