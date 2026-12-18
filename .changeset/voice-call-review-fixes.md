---
'@stream-io/stream-agents': patch
---

Voice: a microphone unmuted while the call joins or rejoins is now published once the call is up, rather than shown as on while the agent hears nothing. A microphone that can't be had, such as one whose permission was refused, no longer fails the join: the call stays up and muted so the agent is still heard, and `VoiceSession`'s `state.failure` says why. A call that ends by itself (ended by the server, told to disconnect, or giving up on reconnecting) is now let go of by `VoiceSession`: `state.call` clears, `failure` says why, and the next `join()` dials again; a call that couldn't reconnect shows its failure. A leave that lands as a join completes no longer leaves the platform audio session running.
