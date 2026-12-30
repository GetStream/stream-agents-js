---
'@stream-io/stream-agents': patch
'@stream-io/stream-agents-react': patch
'@stream-io/stream-agents-react-native': patch
---

Four more views of the message list can be replaced with `componentFactory`, without replacing the list:

- `OlderMessagesLoadingView` shows above the messages while there are older ones to load.
- `ScrollToLatestButton` is the button back to the latest message. The list still places it, and shows it only when the end is out of view.
- `ThinkingView` is the agent thinking, before its reply shows and between its steps.
- `MessageEntry` goes around each message, such as to add an avatar or a time, and renders `children` for the message itself.

The defaults look as before. On the web, `.str-agents__message-list__to-latest` now places the button and fades it in and out, around `.str-agents__message-list__scroll-to-latest`, which keeps its looks: move CSS of yours that sets its position or reads its `data-shown` there.
