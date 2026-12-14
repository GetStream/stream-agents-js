---
'@stream-io/stream-agents': patch
---

A request refused with a 403 `wrong_region` is sent once more to the region the router names. That happens when the hosted router refuses an app kept in one geography whose request came in through another. Every later request and socket of the app then goes straight to that region. Only a client on `DEFAULT_URL` moves; one set to a `region` or a `url` gets the error back.
