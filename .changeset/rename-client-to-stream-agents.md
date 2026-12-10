---
'@stream-io/stream-agents': patch
---

Rename `Client` to `StreamAgents` and `ClientOptions` to `StreamAgentsOptions`, in line with the other Stream Agents SDKs. Replace `new Client(...)` with `new StreamAgents(...)`; nothing else changes.
