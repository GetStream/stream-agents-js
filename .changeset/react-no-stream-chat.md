---
'@stream-io/stream-agents-react': patch
---

`stream-chat` is no longer a peer dependency: the conversation is read through `@stream-io/stream-agents`'s own chat client. An app that shows Stream Chat itself can still hand its `StreamChat` (stream-chat 10) to `client.use({ chat })`.
