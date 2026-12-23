---
'@stream-io/stream-agents': patch
---

Add `client.phone`: list, search, buy, release, attach and detach your numbers, set or remove the agent of a number, and place calls with `client.phone.calls.create`. A placed call can `transfer` and `pressDigits`. `agent.startCall` takes `voicemail`, `ringTimeout`, `initialDigits`, `headers` and `custom`, and refuses a voicemail action that the router would refuse before the phone rings.
