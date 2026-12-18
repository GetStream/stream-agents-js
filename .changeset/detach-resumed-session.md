---
'@stream-io/stream-agents': patch
---

Breaking change: closing an AgentSessionState opened with a sessionId now detaches from the existing conversation by default, so unmounting a React screen leaves other participants connected. Set closeOnDispose to true to end the session for everyone.
