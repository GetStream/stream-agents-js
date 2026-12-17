---
'@stream-io/stream-agents-react-native': patch
---

Voice runs on `@stream-io/stream-agents/voice` without Stream Video. **Breaking:** `VoiceView`, `VoiceCaptions` and `VoiceToolApprovalCard` now take `./voice`'s `VoiceState`, `VoiceCaption` and `VoiceToolApproval` instead of `./video`'s, and `@stream-io/video-react-native-sdk` is no longer a peer dependency. Install `@stream-io/react-native-webrtc-audio-only` (or keep the full `@stream-io/react-native-webrtc` in an app that also uses Stream Video); the package plays the call on the speaker through its own audio session. The agent can no longer look through the call's camera on React Native. The composer's dictation is disabled while a voice call is live. The config plugin adds iOS background audio and the microphone usage text where the app has WebRTC (turn it off with `enableVoice: false`), and takes `microphoneUsageDescription`.
