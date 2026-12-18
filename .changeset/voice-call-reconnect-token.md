---
'@stream-io/stream-agents': patch
'@stream-io/stream-agents-react-native': patch
---

Voice calls no longer get stuck:

- A token the coordinator says has expired is refreshed at most 3 times per request, and not at all when the token provider hands back the same token, so the join fails instead of retrying forever.
- `VoiceSession` leaves a call that could not reconnect, letting go of the microphone and the audio session, and shows why in `state.failure`; the next `join()` dials again.
- React Native: dictation is available again after a voice call whose audio session could not start, and a call started while the last one is still stopping keeps dictation off.
