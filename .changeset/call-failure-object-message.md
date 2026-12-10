---
'@stream-io/stream-agents': patch
---

A call, microphone or camera failure that is rejected with a plain object, as React Native's WebRTC does when the camera can't start, now keeps that object's `message` in `voice.state.failure` instead of showing "[object Object]".
