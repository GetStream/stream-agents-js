---
'@stream-io/stream-agents-react-native': patch
---

On Android, a link that carries another sign-in's confirmation no longer ends the connector sign-in the person is completing in a Custom Tab. The tab now opens in a task of its own, which Recents shows beside your app while the sign-in is open. Coming back to your app brings the tab back until the person closes it, and closing it returns them to your app.
