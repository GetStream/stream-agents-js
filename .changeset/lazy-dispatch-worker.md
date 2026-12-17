---
'@stream-io/stream-agents': patch
---

`client.runDispatch()` loads the worker's code when it is first called, so a page or an app that never runs it no longer carries it. A `Dispatch` that cannot be made now rejects the returned promise instead of throwing.
