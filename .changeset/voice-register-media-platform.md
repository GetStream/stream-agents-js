---
'@stream-io/stream-agents': patch
---

`@stream-io/stream-agents/voice` now plugs in its audio-only call client when it is imported, and adds `registerMediaPlatform`. The React Native SDK will use it to hand over the platform its calls run on.
