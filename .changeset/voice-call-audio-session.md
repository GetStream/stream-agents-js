---
'@stream-io/stream-agents': patch
---

The audio-only call client waits for the platform's audio session to start when it joins: if it can't start (no audio focus during a phone call, no microphone foreground service, no WebRTC package), the join leaves the call and fails with that error instead of carrying on without audio.
