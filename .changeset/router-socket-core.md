---
'@stream-io/stream-agents': patch
---

A session's socket to the router is now kept up by the socket core of `@stream-io/ws`, which the chat socket already runs on. What a session does when its socket drops is the same, with three differences: a first dial the router refuses is tried again with a new token after a short wait, where it was tried at once; a dial after the network comes back starts the waits over; and closing a session closes its socket with code 1000.
