---
'@stream-io/stream-agents-react-native': patch
---

Android: add the native audio for voice without Stream Video (`StreamAgentsAudio`): audio focus, `MODE_IN_COMMUNICATION`, routing (speaker by default; a headset or Bluetooth wins) and a foreground service of type `microphone` while a call is live. Apps see no change yet. Apps with a WebRTC package (`@stream-io/react-native-webrtc` or `@stream-io/react-native-webrtc-audio-only`) now get that service and the `RECORD_AUDIO`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MICROPHONE`, `MODIFY_AUDIO_SETTINGS` and `WAKE_LOCK` permissions merged into their manifest; chat-only apps get none. Once voice uses it, dictation can't start during a voice call (it reports the error code `voice-active`), and dictation that is still running stops when a call starts. Breaking: the Android `StreamAgentsCameraFrames` module is removed (the agent no longer looks through the call's camera on Android).
