---
'@stream-io/stream-agents-react-native': minor
---

`stream-chat` is no longer a peer dependency: the conversation is read through `@stream-io/stream-agents`'s own chat client. A socket the device dropped while the app was in the background is dialled again as soon as the app comes back to the foreground.
