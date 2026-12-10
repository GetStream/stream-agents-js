---
'@stream-io/stream-agents-react-native': patch
---

iOS: an app without Stream Video's WebRTC no longer shows "Module provider StreamAgentsCameraFrames cannot be found in the runtime" on launch in a debug build. The camera frames module is left out of such apps, so codegen no longer names it as a module provider; React Native finds it by its registered name when it is compiled in.
