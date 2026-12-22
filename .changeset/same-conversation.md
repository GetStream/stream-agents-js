---
'@stream-io/stream-agents': patch
---

Photos and files picked for one conversation no longer go to another. When the state moved to another conversation (`reset`, `switchTo`, or a new `sessionId`) while they were still being read, the question was sent to the new one. It now stays in the composer, and nothing is sent.

`switchTo` with the id of the conversation the state is in already, and `useAgentSessionState` given the id of the conversation it started, stay in that conversation. An app that put a new conversation's id in its URL before anything was asked had the conversation deleted, and a call on it hung up. From then on the conversation is detached on `close()`, not ended, as any conversation carried on by its id is.
