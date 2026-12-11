---
'@stream-io/stream-agents-react': patch
---

- `VoiceView` takes `questions`, the `UserQuestions` the agent asks with: the question it waits on shows on a card over the call, through a new `Question` slot of its view factory (`NeedsInputCard` by default), and goes away once answered.
- `AgentSessionView` puts its starter cards away while a photo is attached in the composer, and brings them back when it is removed.
