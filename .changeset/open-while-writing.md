---
'@stream-io/stream-agents': patch
'@stream-io/stream-agents-react-native': patch
---

`AgentSessionView` keeps the greeting and the composer of an empty conversation while its session opens, so an app can call `state.open()` as the person starts writing. React Native also keeps them when the session could not open. "Connecting…" no longer covers the first question of a new conversation, and over a later one is centered above the composer and the keyboard, and lets touches through to the messages.
