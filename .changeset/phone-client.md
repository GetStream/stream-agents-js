---
'@stream-io/stream-agents': patch
---

Add `client.phone`: list, search, buy, release, attach and detach your numbers, set or remove the agent of a number, and place calls with `client.phone.calls.create`. A placed call can `transfer` and `pressDigits`. `agent.startCall` takes `voicemail`, `ringTimeout`, `initialDigits` and `custom`, and refuses a voicemail message that the router would refuse, and `leave_message` with a speech-to-speech `pipeline.sts`, before the phone rings.

Breaking: `agent.startCall` now returns the call (`OutboundCall`), not the session. The session is `call.session`: change `const session = await agent.startCall(...)` to `const { session } = await agent.startCall(...)`.
