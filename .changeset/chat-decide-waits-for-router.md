---
'@stream-io/stream-agents': patch
---

`AgentChat.decide` now settles only once the router has the answer, and rejects with the new `ToolApprovalIgnoredError` when the router refuses it (`tool_approval_ignored`) or it could not be sent in time. Before, it resolved as soon as the answer was queued, so an answer to a call read from the conversation that the router could not match to a waiting call, as can happen early in a reply, was dropped and nothing reported it.

An answer to a call read from the conversation is now sent with the request and turn the router gave the call on the session's socket when the socket has it, and is sent again with them when the router sends the call after refusing it. The call counts as answered, and an allowed call of the session's tools runs, only once the router took the answer: when it records the answer, or a few seconds after it was sent without being refused. A refused answer runs nothing, and the router asking about the call later asks the person as any other call, so answering again can work. `Session.decide` on such a call follows the same rules and still returns nothing.
