---
'@stream-io/stream-agents': patch
---

`loadFolder` reads three more keys of `agent.yaml`, which it refused before. `calls:` is what the agent can do on a phone call: `end_call`, `press`, `keypad` and `transfer`, with phone (`destinations`) and SIP (`sip_destinations`) destinations. It is synced whole, so a tool the file leaves out goes back to its default and a destination taken out of the file is taken off the agent. `chat_channels:` is the Stream Chat channel types the agent answers in besides its own, and `role:` its role in the app. `Declaration` has them as `calls`, `chatChannels` and `role`.

`agent.waitForCall` takes `onAttached`, which gets what attaching the number returned, and a call that arrives while it runs is answered once it is done. A number on your own SIP trunk comes with the `sip_username` and `sip_password` your carrier signs in with, and the password is returned only once; without `onAttached`, a warning says it went unread.

The types match the current API, including the app policy's `allowed_return_urls`. The router now refuses a session whose `returnUrl` comes from a device and is not listed there, with a 400 `validation_failed`: list yours from your backend.
