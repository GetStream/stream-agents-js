---
'@stream-io/stream-agents-react': patch
---

Breaking: the voice views run on `@stream-io/stream-agents/voice` and no longer need `@stream-io/video-client`, which is no longer a peer dependency. Import `VoiceState` from `@stream-io/stream-agents/voice`. `CallAudio` is removed: the call plays the agent itself, and `VoiceView` shows a "Tap to hear the agent" button while the browser blocks its audio. `VoiceView` has a `camera` prop that adds a camera button and a preview, `VoiceControls` has `isCameraEnabled` and `onToggleCamera`, and `VoiceCameraPreview` shows what the camera sees. For a call screen that holds the session, `useSessionCamera(session)` and `SessionCameraPreview` do the same over `session.camera`. Calls made from the React SDK say so, with its version.
