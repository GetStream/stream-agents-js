---
'@stream-io/stream-agents-react-native': patch
---

On Android, a link that carries another sign-in's confirmation no longer ends the connector sign-in the person is completing in a Custom Tab. The tab now opens in a task of its own, so it stays open and comes back to the front, and it goes once the sign-in ends. While a sign-in is open, Recents shows it beside your app.
