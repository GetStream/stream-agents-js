---
'@stream-io/stream-agents-react-native': patch
---

Voice no longer picks `@stream-io/react-native-webrtc-audio-only` silently when an app also has the full `@stream-io/react-native-webrtc`: a call fails with a `ConfigurationError` that names both packages and says to keep one. The two are the same native module, and their native builds refuse to be installed together too.
