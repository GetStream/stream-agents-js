---
'@stream-io/stream-agents-react-native': patch
---

iOS: add the native audio session for voice without Stream Video. Apps see no change yet. Once voice uses it, dictation can't start during a voice call (it reports the error code `voice-active`), and dictation that is still running stops when a call starts.
