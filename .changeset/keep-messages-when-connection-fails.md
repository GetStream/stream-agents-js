---
'@stream-io/stream-agents': patch
'@stream-io/stream-agents-react': patch
'@stream-io/stream-agents-react-native': patch
---

`AgentSessionView` keeps the messages and the composer when a session could not open again, such as a past conversation whose connection was refused. A line over the conversation says why, with Retry: the new `ConnectionFailedBanner` slot. `ConnectionFailedView` now shows only when there is no conversation to show. An empty conversation whose session could not open while its first question is written shows the line too. `useAgentSessionView` returns the reason as `failure`.

In React, `AgentSessionView` also shows the composer while a conversation opens, under `ConnectingView`, so the next question can be written before its messages arrive.
