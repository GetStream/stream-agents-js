---
'@stream-io/stream-agents': patch
---

`session.close()` stops opening the session's socket before it asks the router to stop. A `start()` or a reconnect under way could reach the router after the stop, which reopens the conversation and could leave it running with nobody watching. A `start()` called while the session is closing now rejects with a `SocketClosedError`, and until the router has answered the stop, a session closed while its socket is away, or before it was started, says it is `detached`. `session.wait()` resolves once a stop under way has been answered, so a process that exits after it does not cut the stop off.
