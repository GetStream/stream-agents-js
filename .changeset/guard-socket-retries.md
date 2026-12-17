---
'@stream-io/stream-agents': patch
---

Opening a session now stops if the user signs out or switches accounts during a router retry. If Stream Chat refuses a reconnect while the session stays live, AgentChat reports the failure and reconnects the channel on the next read or send.
