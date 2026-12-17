---
'@stream-io/stream-agents': patch
---

`@stream-io/stream-agents/voice` exports `VoiceSession` and `VoiceState`, with the same API and behaviour as those of `/video` less the camera: no `setCameraEnabled`, no `camera` option on `join()`, no `isCameraEnabled` and no `client` in their state, and the call is this package's own audio-only `VoiceCall` rather than Stream Video's `Call`. The entry never loads `@stream-io/video-client`. The audio-only call client itself is not in this release yet, so joining fails with a `ConfigurationError` that says so.
