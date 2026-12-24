---
'@stream-io/stream-agents': patch
---

`loadFolder` reads the `agents:` key of `agent.yaml`, which it refused before: the app's other text agents this one may hand work to, each offered to its model as a tool. Each item takes the router's keys, `config` and `tool`, and optionally `description`, `timeout_ms` and `max_tool_rounds`, and a sync sends them as written. An empty list is sent and removes the stored agents; a file without the key leaves them as they are. `Declaration` has them as `agents`.
