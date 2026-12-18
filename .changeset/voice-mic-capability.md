---
'@stream-io/stream-agents': patch
---

The microphone of a voice call is never left capturing unheard:

- A participant without the `send-audio` capability is refused when unmuting, before the microphone is opened; `VoiceSession` shows why in `state.failure`.
- A microphone unmuted while joining or reconnecting that can't be published, because the call may not send audio or the publish failed, is turned off and shown as muted.
