---
'@stream-io/stream-agents': patch
---

A session's socket to the router is now kept up by the socket core of `@stream-io/ws`, which the chat socket already runs on. What a session does when its socket drops is the same, with three differences: a first dial the router refuses is tried again with a new token after a short wait, where it was tried at once; a dial after the network comes back starts the waits over; and closing a session closes its socket with code 1000.

The socket says that it connected, each failure and that it was closed under a log scope of its own, `agents:router`, tagged with the session's id: `Connected to the router`, `The connection closed with code 1006`. A drop or a dial that failed is logged there at `warn`, and no longer under `agents:session` as `socket dropped` or `reconnect attempt N failed`. `agents:session` keeps what the session decides: the wait before each dial, why it stopped, what a socket that came back missed, and a close the router sent with a reason.
