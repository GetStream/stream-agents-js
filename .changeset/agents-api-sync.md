---
'@stream-io/stream-agents': patch
---

The router's HTTP types match the current Agents API, and three gaps are closed:

- `api.connections.create()` takes `authScheme` and `inputs`, and the new `api.connections.setCredentials(connection, credentials)` stores a connection's credentials and connects it: `new ClientCredentials(id, secret)`, `new BearerToken(token)`, `new ApiKeyCredentials(key, header)`, or `null` for a connector that needs none. A credential never shows its secret when printed, logged or serialized.
- The new `api.conversations.answerToolApproval(cid, answer)` allows or declines a held connector call without a live session.
- Folder sync reads `limits:` in `agent.yaml` (`max-concurrent`, `max-duration`, `max-idle-timeout`) in the format Go reads, as a block or on one line.

New in the types: `thinking: 'max'`, the `alone`, `max_duration` and `idle` session end reasons, `Connector.owners`, agent `limits` and a session's `max_duration_seconds`. Breaking for TypeScript: `TtsOptions.chunk_schedule` is gone, since the router no longer reads it, and a `switch` over `SessionEndReason` that covers every case needs the three new ones.
