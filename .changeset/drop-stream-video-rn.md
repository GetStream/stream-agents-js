---
'@stream-io/stream-agents-react-native': patch
---

Calls made from the React Native SDK say so, with its version. The camera's "not allowed" and "turned off" failures now read as the other SDKs' do. `session.camera` lets the agent look through the camera in a text chat too, once the app imports `@stream-io/stream-agents-react-native/voice`. The README no longer points web apps at `@stream-io/stream-agents/video`, which is gone.
