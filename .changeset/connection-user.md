---
'@stream-io/stream-agents': patch
---

`connection: user` on a connector in agent.yaml is now a user connection, where each user signs in with their own account. `Agent.sync()` sends it as the same session binding as a connector with no `connection`, and lists no app connections for it. Before, `user` was read as the label of an app connection. An app connection labelled `user` is now named by its id. An empty `connection` is refused with `connection must be user, or an app connection's id or label`.
