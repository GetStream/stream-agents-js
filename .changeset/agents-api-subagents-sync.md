---
'@stream-io/stream-agents': patch
---

`loadFolder` reads subagents written in `agent.yaml` itself, which it refused before. An item of `agents:` has either a `config`, as before, or `instructions`, with an optional `llm` and the `tools` of the agent it may call. Both kinds take `max_cost_micros`. In the types, `config` of a `ChildAgent` is now optional.

- **Why a reply was cut off:** a `responded` event and the result of `response.wait()` have `incompleteReason`, such as `max_output_tokens` or `content_filter`. It is absent when the reply is whole.
- **Calls a subagent made:** a tool call in `session.state` has `parent_tool_call_id`, the call to the subagent it was made inside.
- **`connections.setTakeToolEdits(id, takes, { userId })`** sets whether a connection of a custom connector takes its server's tool edits with no approval. Server side only.
- **Whose session it is:** a session has `owner_user_id`, and its `user_id` is always the user the agent joined the call as. With nobody signed in on the client, an approval or a sign-in now waits for the session's owner rather than for that user, and a session nobody owns shows the UI of the agent's spoken replies.

The types match the current API. `Prices` no longer has `upcoming`, nor `Price` `change`, `withdrawn` and `description`, as the router stopped answering them.
