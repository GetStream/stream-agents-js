---
'@stream-io/stream-agents': patch
---

On a watched session, use `response.text()` for the full answer, `response.wait()` for the result including reasoning and interruptions, or `response.textStream()` and `response.events()` to follow a reply across tool calls without consuming `session.events()`.
