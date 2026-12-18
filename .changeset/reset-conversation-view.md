---
'@stream-io/stream-agents': patch
'@stream-io/stream-agents-react': patch
'@stream-io/stream-agents-react-native': patch
---

Reset conversation hooks on client or account changes and hide the previous state immediately when switching sessions. Switching conversations in AgentSessionView now resets the local draft and picked photos on web and native.
