---
'@stream-io/stream-agents-react-native': patch
---

Calls made from the React Native SDK say so, with its version. The camera's "not allowed" and "turned off" failures now read as the other SDKs' do. `session.camera` turns on the camera the agent looks through on a voice call, once the app imports `@stream-io/stream-agents-react-native/voice`. The README no longer points web apps at `@stream-io/stream-agents/video`, which is gone.
