---
'@stream-io/stream-agents-react': patch
---

`AgentSessionView` keeps the composer, its focus and what is written in it while a new conversation's session opens, or could not, so an app can call `state.open()` as the person starts writing. The messages are now in a column down the middle of a wide window, as wide as the composer, in `AgentSessionView` and `MessageList`. Set `--str-agents__message-list-max-width` to change its width, or to `none` for messages across the whole list.
