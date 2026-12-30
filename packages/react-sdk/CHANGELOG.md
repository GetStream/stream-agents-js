# @stream-io/stream-agents-react

## 0.9.7 ([compare](https://github.com/GetStream/stream-agents-js/compare/%40stream-io%2Fstream-agents-react%400.9.6...%40stream-io%2Fstream-agents-react%400.9.7)) (2026-12-30)

### Features

- Hanging up declines the tool's question the call shows, on a call screen of your own too: `voice.hangUp()` sends the answer before it leaves the call, so nothing runs that nobody allowed. A question the chat asked, before the call or once it was lost, is no longer declined by `VoiceView` and `VoiceCallBar`: it stays in the chat to answer. So does one still asked when the call ends without the person hanging up: when it is lost, when the agent leaves it, and when `voice.close()` leaves it, such as with the screen. ([#104](https://github.com/GetStream/stream-agents-js/pull/104)) ([539034a](https://github.com/GetStream/stream-agents-js/commit/539034ab27c3522f777778a7bd7e0aea16105606))
- Four more views of the message list can be replaced with `componentFactory`, without replacing the list: ([#105](https://github.com/GetStream/stream-agents-js/pull/105)) ([0aec7bf](https://github.com/GetStream/stream-agents-js/commit/0aec7bfa255c62e53ceeef67c4bbab2574f26b4e))

  - `OlderMessagesLoadingView` shows above the messages while there are older ones to load.
  - `ScrollToLatestButton` is the button back to the latest message. The list still places it, and shows it only when the end is out of view.
  - `ThinkingView` is the agent thinking, before its reply shows and between its steps.
  - `MessageEntry` goes around each message, such as to add an avatar or a time, and renders `children` for the message itself.

  The defaults look as before. On the web, `.str-agents__message-list__to-latest` now places the button and fades it in and out, around `.str-agents__message-list__scroll-to-latest`, which keeps its looks: move CSS of yours that sets its position or reads its `data-shown` there.
- React: voice calls follow the new design. ([#100](https://github.com/GetStream/stream-agents-js/pull/100)) ([63586d1](https://github.com/GetStream/stream-agents-js/commit/63586d1c310af00a59604a575198f77c86af604c))

  - `VoiceView` shows who the person talks to (`title`, "Assistant" by default) and how long the call has lasted, captions that also say when it is connecting, thinking or muted, and a tool's question under the glow. Pass `onOpenChat` for a chat button: when the agent puts something in the chat that needs an answer, the call says so and the button counts it. `onClose` is called once the call is over: hung up, left by the agent, or lost. A call that could not be joined stays on the screen, with the reason and a button to retry, on React Native too. Muting works while the call connects, and hanging up declines what a tool still asks.
  - `VoiceCallBar` is the call over the chat, with its time, mute and hang up. Show it as `AgentSessionView`'s `TopBar`.
  - A call leaves a line in the conversation: how long it lasted, or that it failed or was cancelled. The router keeps no record of calls, so the lines go once the conversation closes. `VoiceCallStatus` is their slot, and `state.voiceCalls` has them.
  - `AgentSessionView` and `MessageList` take a `revealTurnId`, to open the conversation at one of the agent's turns, such as what a call has waiting in the chat. A message has its turns as `turnIds`.
  - `useVoicePermission` says what the microphone is for before the browser asks for it, in a dialog over the page.
  - The composer's voice and dictation buttons are disabled while a call is up. Dictation under way as a call starts stops, and its words are kept. `state.voiceCalls` says whether one is up, as `isLive`.
  - `whenCallEnds`, `callTimeOf` and `useCallTime` in `@stream-io/stream-agents/react` are for a call's views of your own, on the web and React Native.

  What changes for an app that has `VoiceView` already:

  - It has a header by default. `viewFactory={{ TopBar: () => null }}` removes it. The `TopBar` slot now gets `title`, `isConnecting` and `joinedAt`.
  - What the call is doing is in the captions, no longer under the glow, which keeps its color while the person talks. `listeningColors={DEFAULT_LISTENING_COLORS}` brings the red back.
  - `VoiceCaptions` takes `status`, the words to show while nobody is captioned, in place of `isMuted`.
  - The camera's preview is in the top corner, where it doesn't cover a tool's question, on React Native too. On the web it is larger, and in the camera's own shape.
  - In a browser, the camera stays on while the page is hidden, such as behind another tab or window. Before, it went off and stayed off.
- The message list counts the thinking from when a reply is written again, not from when its question was asked. ([#105](https://github.com/GetStream/stream-agents-js/pull/105)) ([0aec7bf](https://github.com/GetStream/stream-agents-js/commit/0aec7bfa255c62e53ceeef67c4bbab2574f26b4e))

### Dependencies

- **@stream-io/stream-agents** upgraded to 0.9.9 ([#99](https://github.com/GetStream/stream-agents-js/pull/99)) ([#100](https://github.com/GetStream/stream-agents-js/pull/100)) ([#101](https://github.com/GetStream/stream-agents-js/pull/101)) ([#104](https://github.com/GetStream/stream-agents-js/pull/104)) ([#105](https://github.com/GetStream/stream-agents-js/pull/105)) ([#106](https://github.com/GetStream/stream-agents-js/pull/106))

## 0.9.6 ([compare](https://github.com/GetStream/stream-agents-js/compare/%40stream-io%2Fstream-agents-react%400.9.5...%40stream-io%2Fstream-agents-react%400.9.6)) (2026-12-25)

### ⚠ BREAKING CHANGES

- Breaking: the voice views run on `@stream-io/stream-agents/voice` and no longer need `@stream-io/video-client`, which is no longer a peer dependency. Import `VoiceState` from `@stream-io/stream-agents/voice`. `CallAudio` is removed: the call plays the agent itself, and `VoiceView` shows a "Tap to hear the agent" button while the browser blocks its audio. `VoiceView` has a `camera` prop that adds a camera button and a preview, `VoiceControls` has `isCameraEnabled` and `onToggleCamera`, and `VoiceCameraPreview` shows what the camera sees. For a call screen that holds the session, `useSessionCamera(session)` and `SessionCameraPreview` do the same over `session.camera`. Calls made from the React SDK say so, with its version. ([#63](https://github.com/GetStream/stream-agents-js/pull/63)) ([8ba9bf1](https://github.com/GetStream/stream-agents-js/commit/8ba9bf10272e0da07353e6bc63cd372fb15232ca))

### Features

- The composer's plus button is now labeled "Add files" rather than "Add attachments", as in the designs. The translation key, `composer.addAttachments.accessibilityLabel`, is unchanged. ([#70](https://github.com/GetStream/stream-agents-js/pull/70)) ([40c6c60](https://github.com/GetStream/stream-agents-js/commit/40c6c609b63cb4e9b61800bcc74ce0af7fbedd15))
- The conversation follows the reviewed Agent Chat designs more closely. On web, a question's bubble is tighter, at most 400px wide, with a square corner at its end. A reply's text and lists take a 20px line, its headings are 16px (`h1`, `h2`) and 14px, and there is more room between a question and its answer. The thinking's header is semibold with a sparkle, its thoughts hang off a stronger bar, and the button down to the latest message has a shadow. ([#70](https://github.com/GetStream/stream-agents-js/pull/70)) ([40c6c60](https://github.com/GetStream/stream-agents-js/commit/40c6c609b63cb4e9b61800bcc74ce0af7fbedd15))

  On both platforms that button is now labeled "Scroll to bottom" rather than "Scroll to latest". The translation key, `session.messageList.scrollToLatest.accessibilityLabel`, is unchanged.
- Add a conversation history sidebar to the React SDK: an agent's past conversations, pinned first and then by day, to search, open, pin, rename and delete. ([#71](https://github.com/GetStream/stream-agents-js/pull/71)) ([de03050](https://github.com/GetStream/stream-agents-js/commit/de03050e9f045c97a1628b406fb4ab8e1f337926))

  - **`AgentHistoryView`** is the sidebar: its title and close button, New chat, a search, the conversations, and a `footer` of your own under them. Tell it which conversation is open with `selectedId`; it calls `onOpen` for a pick of another one, and `onNewChat` for New chat and once the open conversation is deleted. It works with a keyboard and a screen reader, in both themes and from right to left. Its words are new `history.*` translation keys.
  - **`AgentHistoryLayout`** puts the sidebar beside the conversation, or over it where the layout is less than 1024px wide. `AgentHistoryToggle` is the button that opens it, for your header, and `useAgentHistoryLayout()` gives `isOpen`, `isOverlay` and `toggle` to anything inside.
  - **Shortcuts and remembering are the app's.** The layout has no keyboard shortcut and stores nothing: call `toggle` from a listener of yours, and keep what `onOpenChange` says for the next `defaultOpen`.
  - **`AgentHistoryState`**, from `@stream-io/stream-agents`, is the list without a view, for one of your own. It reads a page at a time (`loadMore`) and reads again (`reload`). `rename`, `setPinned` and `delete` show at once and are undone if refused. `historyGroups(items)`, from `@stream-io/stream-agents/react`, groups its conversations as the sidebar does.
  - **`createList({ query, filter })`** of that state makes a separate `AgentHistoryList` of what a search finds, what a filter leaves, or both. The state goes on listing every conversation, and any number of lists can be open at once, such as for tabs. A rename, a pin or a delete shows in all of them. `useAgentHistoryList(history, { query, filter })` makes one for as long as the component is mounted, and the `list` prop of `AgentHistoryView` shows it. With `reloadsWithHistory: true` a list is read again each time the history is, as when a reply ends.
  - **`useAgentHistoryState(agent, { conversation })`**, from `@stream-io/stream-agents/react` or `@stream-io/stream-agents-react`, makes that state for as long as the component is mounted, and reads the list again as each reply of `conversation` ends, and until a new one has its title.
- The menu of the composer's plus button follows its design: 256px wide and as round as the composer, with each icon in a circle, semibold titles, a little room between the items and a deeper shadow. It opens in line with the composer's edge, 8px above it. The corners of the menu and its items now follow `--str-agents__radius-composer` rather than `--str-agents__radius-menu`, which a conversation's menu in the history still takes. ([#71](https://github.com/GetStream/stream-agents-js/pull/71)) ([de03050](https://github.com/GetStream/stream-agents-js/commit/de03050e9f045c97a1628b406fb4ab8e1f337926))
- People can send the agent a PDF or Word file. In the React `MessageComposer`, the plus takes one beside photos, as pasting or dropping it does, and its menu has a "Files" item. One file goes with a question, up to 8 MB, and the composer says why it left something out: a second file, one too large, or a kind the agent can't read. The router reads the file once, and the agent can use it for the rest of the conversation. ([#70](https://github.com/GetStream/stream-agents-js/pull/70)) ([40c6c60](https://github.com/GetStream/stream-agents-js/commit/40c6c609b63cb4e9b61800bcc74ce0af7fbedd15))

  Files are on by default. Set `enableFiles={false}` where the router takes none, such as for guests, whose tokens may not send files. `maxAttachments` counts photos and files together, and its notice now says "attachments" rather than "photos" (`composer.attachments.leftOut.error`). A `ComposerPickerView` of your own gets `onPickFiles`, undefined where no file can be added.

  Without the composer, pass `files` to `createResponse`, `responses.create` or `AgentChat.send`, or `custom.files` through `agentChatTransport`: one `FileSource`, a web URL or a data URI with its `name`. `useComposerSend`'s reader may return `{ images, files }` in place of a list of images.
- Connector sign-ins work when the app policy sets `require_consent_confirmation`. The router then holds a sign-in that comes back to an app's own scheme, or to a loopback http page, until the app confirms it. `AgentSessionState` does that by itself with `popupSignIn` or `authSessionSignIn`, and only for the sign-in it opened: a link that carries another one's confirmation is ignored. Update the app before you turn the setting on, or its sign-ins expire unconfirmed. ([#77](https://github.com/GetStream/stream-agents-js/pull/77)) ([9c08364](https://github.com/GetStream/stream-agents-js/commit/9c0836488768ee987256a70d23b46ac4562e635b))

  For a sign-in you open yourself, such as the one a `connector_scope_required` event asks for, the new `session.confirmConsent(launchUrl, confirmation)` confirms it and says how it ended. The new `consent_confirmed` event tells everyone who follows the session. A `signIn` of your own can resolve with the `authorizationId` and `confirmationCode` that `readConnectorSignInResult` now reads from the return URL.

  Breaking for TypeScript: `popupSignIn` and `authSessionSignIn` can resolve with that confirmation, a `ConsentConfirmation`, rather than only a boolean, so code that calls them itself has to check for it. `ConnectorSignInResult` has the matching `awaiting_confirmation` status.
- More of the reviewed designs' behavior and motion on the web: ([#70](https://github.com/GetStream/stream-agents-js/pull/70)) ([40c6c60](https://github.com/GetStream/stream-agents-js/commit/40c6c609b63cb4e9b61800bcc74ce0af7fbedd15))

  - On a touch device, the keyboard's return key starts a new line in the composer, and only the send button sends. With a mouse or trackpad, Enter still sends.
  - Photos can be dropped anywhere on the page, not only on the composer. Another composer, a drop area of your own that handles the event, and an open dialog keep what is dropped on them.
  - The photo viewer grows open and fades away as it closes, and the next photo slides in beside the one shown. It follows a finger, a mouse drag or a sideways scroll on a trackpad.
  - On a touch device, the back gesture closes the viewer rather than leave the page: the viewer adds a history entry while it is open, and takes it back as it closes.
  - The "Scroll to bottom" button fades and scales in and out, and the composer grows smoothly to another line. All of it is toned down where the person asked for less motion.

  `MediaViewer` now calls `onClose` once it has faded away, 200ms after the person closes it. The "Scroll to bottom" button stays in the DOM while it is hidden; its `data-shown` attribute says when it shows.
- The empty conversation's line, "Ask anything to start the conversation", no longer ends in a period, as in the designs. The translation key, `session.emptyState.description`, is unchanged. ([#70](https://github.com/GetStream/stream-agents-js/pull/70)) ([40c6c60](https://github.com/GetStream/stream-agents-js/commit/40c6c609b63cb4e9b61800bcc74ce0af7fbedd15))
- `AgentSessionView` keeps the messages and the composer when a session could not open again, such as a past conversation whose connection was refused. A line over the conversation says why, with Retry: the new `ConnectionFailedBanner` slot. `ConnectionFailedView` now shows only when there is no conversation to show. An empty conversation whose session could not open while its first question is written shows the line too. `useAgentSessionView` returns the reason as `failure`. ([#86](https://github.com/GetStream/stream-agents-js/pull/86)) ([685d41b](https://github.com/GetStream/stream-agents-js/commit/685d41bc2355d79264de8999f636a66c217b65b9))

  In React, `AgentSessionView` also shows the composer while a conversation opens, under `ConnectingView`, so the next question can be written before its messages arrive.
- Photos and videos the person sends now show in their own row above the message, never inside its bubble: one at its own aspect ratio (up to 400 by 400), several as up to three square tiles, the last with "+N" when there are more. A video plays in place, never on its own, with its length on a badge that counts up as it plays, and stops as it scrolls out of view or something else plays. A click opens a viewer over the whole page, to page through them, with the arrow keys or a swipe, and download them, and so does a click on any other picture of a message. Replace the row with the new `MessageMedia` slot, or use `MessageMediaView` and `MediaViewer` yourself. `MessageAttachment` gains `width`, `height`, `duration` and `thumbnailUrl`, read from the Stream Chat attachment. ([#70](https://github.com/GetStream/stream-agents-js/pull/70)) ([40c6c60](https://github.com/GetStream/stream-agents-js/commit/40c6c609b63cb4e9b61800bcc74ce0af7fbedd15))

  Breaking: `AttachmentLightbox` is gone, with its `str-agents__lightbox` styles and its `message.attachment.openOriginal.label` translation; use `MediaViewer` with `items={[attachment]}` instead. A message's pictures are no longer in its bubble, and the stylesheet drops `str-agents__user-message__bubble--with-media`, `__media` and `__text`; style `str-agents__message-media` instead.
- A question asked while the device was offline is now sent once the network is back, as the offline banner says, and a session that could not open for want of the network opens again. Before, both waited for Retry, and the banner stayed up although the device was online. A question the person dismissed is not sent, and one the router refused still waits for Retry. On React Native this needs `@react-native-community/netinfo`, or an app that reports its network with `network.setStatus`. ([#86](https://github.com/GetStream/stream-agents-js/pull/86)) ([685d41b](https://github.com/GetStream/stream-agents-js/commit/685d41bc2355d79264de8999f636a66c217b65b9))
- The docs of `popupSignIn` and `authSessionSignIn` say that the app policy has to list the return URL in `allowed_return_urls`. React Native: the example of `authSessionSignIn` uses a scheme in reverse domain form, such as `com.example.app`, since the router refuses one without a dot. ([#73](https://github.com/GetStream/stream-agents-js/pull/73)) ([7b4cdb9](https://github.com/GetStream/stream-agents-js/commit/7b4cdb95ad0f3bd784f61f286af2573c81cb184f))
- The composer, the greeting, dictation and the voice call follow the web designs more closely: ([#71](https://github.com/GetStream/stream-agents-js/pull/71)) ([de03050](https://github.com/GetStream/stream-agents-js/commit/de03050e9f045c97a1628b406fb4ab8e1f337926))

  - **Files in the composer** show as a larger card, with an icon in the color of the file's type, and the button that removes a file or photo is always in view rather than only on hover.
  - **Dictation** has grey cancel and stop buttons, a stop icon of its own and a grey waveform. `AgentSessionView` keeps its suggestions in view while the person dictates.
  - **The greeting's** title is smaller (18px) and the line under it lighter. The composer is at most 928px wide (`--str-agents__composer-max-width`), its microphone icon is an outline, and it no longer has a ring around it while its text has focus: the caret shows that.
  - **Voice calls** have larger round buttons with filled icons. Captions are a square band across the width of the captions' room (`--str-agents__radius-caption-band` is now 0), and say "You're muted" while the person is muted and nothing else is captioned: `VoiceCaptions` takes `isMuted`, and the words are the new translation key `voice.muted.text`.
- The web views follow the reviewed Agent SDK designs more closely. `AgentSessionView` now shows its suggestions right under the "How can I help?" greeting, in the middle of the empty conversation, rather than just above the composer. Their list unfolds downward with the greeting still in view, and scrolls with the conversation. Scrolling the empty conversation with the mouse wheel or a trackpad, or swiping up on it, flies the cards out too, the cards following the scroll or the finger; scrolling back up, or swiping down, at its top flies them back onto the stack. Let go, a scroll down flies the cards on into the list however short it was, a single notch of the wheel included; a scroll back up lands them on the stack past a third of the way, or from a single notch of the wheel, and otherwise they go back into the list. Under reduced motion a scroll down opens the list at once, and one back up a third of the way, or a single notch, closes it. Picking a suggestion puts it in the composer and hides all the suggestions, leaving only the greeting. ([#70](https://github.com/GetStream/stream-agents-js/pull/70)) ([40c6c60](https://github.com/GetStream/stream-agents-js/commit/40c6c609b63cb4e9b61800bcc74ce0af7fbedd15))

  The send button shows an arrow up, not a paper plane. The suggestion cards are narrower (448px) and rounder (`--str-agents__radius-card` plus 8px, plus 16px in the list), with their icon on `--str-agents__accent-primary-subtle`, a light wash of the accent. In the stack their text is smaller and the cards behind peek out further; in the open list a card is larger, its description runs under its icon and title, and Tab goes from a card to its button and on to the composer, past the other cards' buttons (`SuggestionContentProps` gains `tabIndex` for a button of your own). A press beside the open list closes it as it is let go, so a swipe there no longer does. The line under the greeting is a size larger. The reasoning bar now sits only beside the shown thoughts, so the "Thought for" header lines up with the answer. The scroll-to-latest button sits 16px above the composer. In the composer, the photos picked show as 72px thumbnails with a thin border, and with photos or several lines of text the spacing follows the design: the text starts 16px from the edge, and the buttons sit closer under it. Hovering the plus shows an "Add files" tooltip over it, in place of the browser's own, and `--str-agents__shadow-elevation-3` (the photo viewer, a hovered suggestion card, the tooltip) follows the design's elevation 3. The tooltip's colors are `--str-agents__tooltip-bg` and `--str-agents__tooltip-text`.

  Breaking: `SuggestionCardDeck`'s list now unfolds in place, below the stack, rather than rising over what is above it, so a deck of your own above a composer pushes it down as it opens; put it in `MessageList`'s `suggestionsView` instead. `useStarters` no longer keeps the picked suggestion on screen while the composer holds its text, and `AgentSessionView`'s suggestions are no longer a direct child of `.str-agents__session`.
- `AgentSessionView` keeps the composer, its focus and what is written in it while a new conversation's session opens, or could not, so an app can call `state.open()` as the person starts writing. The messages are now in a column down the middle of a wide window, as wide as the composer, in `AgentSessionView` and `MessageList`. Set `--str-agents__message-list-max-width` to change its width, or to `none` for messages across the whole list. ([#86](https://github.com/GetStream/stream-agents-js/pull/86)) ([685d41b](https://github.com/GetStream/stream-agents-js/commit/685d41bc2355d79264de8999f636a66c217b65b9))

### Bug Fixes

- Peer dependency ranges now stop at the next major version: `react` (and `react-dom` for `@stream-io/stream-agents-react`) accepts 18 and 19 (19 only on React Native), and `@stream-io/react-native-webrtc` accepts 156.x. A future major of these peers is no longer accepted until it has been tested. ([#62](https://github.com/GetStream/stream-agents-js/pull/62)) ([e2ec974](https://github.com/GetStream/stream-agents-js/commit/e2ec974342cd591c7ac2456022f5d1540f960ad6))
- The peer dependency on `@stream-io/stream-agents` is now an exact version rather than a range: each release works with the one core version it was built and tested with. Update both packages together. ([#96](https://github.com/GetStream/stream-agents-js/pull/96)) ([921d7ef](https://github.com/GetStream/stream-agents-js/commit/921d7ef184a0b142db6e496ef3de3d2b44b5c745))
- A suggestion card keeps its background color under the pointer, as in the design: only its shadow grows and it lifts a little. On a touch device a tapped card no longer stays tinted. ([#78](https://github.com/GetStream/stream-agents-js/pull/78)) ([a9a2d1c](https://github.com/GetStream/stream-agents-js/commit/a9a2d1c10147cbbd2a2fe5e470624965f656ea6d))

### Other Changes

- The README's code snippets are complete: each imports what it uses and calls hooks inside a component. The tools example names Zod 4, the version tool parameters need. ([#65](https://github.com/GetStream/stream-agents-js/pull/65)) ([9961885](https://github.com/GetStream/stream-agents-js/commit/9961885f05b16fd6defe80f3c3d1e6667fc34148))
- The READMEs follow one structure: what each package does, its views, generative UI, quick links, requirements, packages, installation, a numbered quickstart and the sample apps. ([#64](https://github.com/GetStream/stream-agents-js/pull/64)) ([240e7cb](https://github.com/GetStream/stream-agents-js/commit/240e7cbdaee50b879b09fcf14ba9e26ab2b0a4d3))

### Dependencies

- **@stream-io/stream-agents** upgraded to 0.9.8 ([#59](https://github.com/GetStream/stream-agents-js/pull/59)) ([#62](https://github.com/GetStream/stream-agents-js/pull/62)) ([#63](https://github.com/GetStream/stream-agents-js/pull/63)) ([#64](https://github.com/GetStream/stream-agents-js/pull/64)) ([#70](https://github.com/GetStream/stream-agents-js/pull/70)) ([#71](https://github.com/GetStream/stream-agents-js/pull/71)) ([#73](https://github.com/GetStream/stream-agents-js/pull/73)) ([#74](https://github.com/GetStream/stream-agents-js/pull/74)) ([#75](https://github.com/GetStream/stream-agents-js/pull/75)) ([#76](https://github.com/GetStream/stream-agents-js/pull/76)) ([#77](https://github.com/GetStream/stream-agents-js/pull/77)) ([#86](https://github.com/GetStream/stream-agents-js/pull/86)) ([#91](https://github.com/GetStream/stream-agents-js/pull/91)) ([#92](https://github.com/GetStream/stream-agents-js/pull/92)) ([#93](https://github.com/GetStream/stream-agents-js/pull/93)) ([#97](https://github.com/GetStream/stream-agents-js/pull/97))

## 0.9.5 ([compare](https://github.com/GetStream/stream-agents-js/compare/%40stream-io%2Fstream-agents-react%400.9.4...%40stream-io%2Fstream-agents-react%400.9.5)) (2026-12-18)

### Features

- Translate the views with `@stream-io/i18n`, the translation runtime Stream's Chat and Video SDKs use. ([#36](https://github.com/GetStream/stream-agents-js/pull/36)) ([01ffe71](https://github.com/GetStream/stream-agents-js/commit/01ffe71c07a2e6c65033c3aca14ac95aeb98db07))

  - **Breaking.** `AgentStringsProvider`, `useAgentStrings`, `defaultAgentStrings` and `AgentStrings` are gone from both view SDKs, and `coreAgentStrings` and `CoreAgentStrings` from `@stream-io/stream-agents/react`. Each word is now a key such as `composer.send.accessibilityLabel`, with its English given where it is shown. Every key, with its English, is in the package's `src/i18n/keys.ts`.
  - **`AgentTranslationProvider`.** Put one around the app with `language` and `translations` (dictionaries by language code), or with a `Streami18n` you set up as `i18nInstance`. A dictionary is plain JSON. Copy that took arguments now has `{{ name }}` placeholders, and a count is a plural key (`_one`, `_other`, and whatever else the language needs). A dictionary may leave keys out: those show their English. `language` can change at any time. Without a provider the views show English.
  - **Your own views.** `useAgentTranslation()` gives them the same `t` and `language`. Type a dictionary with `TranslationDictionary` to catch a mistyped key, or with `LooseTranslationDictionary` to add keys of your own (`asDynamicKey`).
  - **Helpers take `t`.** The shared helpers take the views' `t` in place of a strings object: `phaseLabel`, `voiceStateLabel`, `troubleText`, `troubleOf`, `toolCallDetail`, `toolAuthorizationOutcome`, `sessionFailureText`, `reasoningTitle`, `useReasoningState`, `attachmentDisplayName` and `thinkHarderChatOption`.
  - **Formatting follows the language.** Durations are formatted in the provider's `language`, and so are lists of skills and chart series (`formatList`). On React Native, without a provider they stay in the device's locale.
  - **Translation services.** `yarn i18n:export` in either view package writes every key with its English as `en.json`.
- Refresh the web composer and starters to the new designs, with the same API as React Native. ([#32](https://github.com/GetStream/stream-agents-js/pull/32)) ([fc26ed6](https://github.com/GetStream/stream-agents-js/commit/fc26ed66a588c10a70bf61407e272a1b6e56917f))

  - **Starters.** `SuggestionsView` is now `SuggestionCardDeck` (`SuggestionCardDeckProps`; the factory slot keeps its name). Its stack opens into a list on a press, with Up/Down to move and Escape to stack them again. `isExpanded` and `onExpandedChange` open and close it from outside, `isExpanded` winning once given. A `Suggestion` can carry a `shortTitle`, shown in the list, and its `actionTitle` button asks it at once through the new `onSuggestionSend`. The inside of each card is the new `SuggestionContent` slot (`SuggestionCardContent`, `SuggestionContentProps`). The front card's hint is `showAllSuggestions`, now a plain string as on React Native.
  - **Picking a starter.** In `AgentSessionView` a pick now puts it in the composer with focus, to send as it is or change first. Its card alone stays above the composer until the text is changed, and the starters step aside while the composer has other text, a photo, or dictation. `useStarters(composer, suggestions)` packs that behaviour for a composer of your own, and `MessageComposerState` gains `focus()` and `onFocus()`, as on React Native. `sendSuggestion(state, composerState, prompt)`, from the core's React entry, asks a starter with the composer's reasoning effort, for both SDKs.
  - **More of React Native's API.** `Suggestion`, `SuggestionItem` and `suggestionCard` are exported from the React SDK too. The `ComposerInputView` slot is given the plus as `leading`, to render first; an input view of your own that leaves it out has no plus. `SelectedChatOptionChip` takes `disabled`, and the composer disables it with itself. `DictationView` is given the microphone's `level`, and `VoiceWaveform`'s `getLevel` is now `level`. `MessageList` takes a `suggestionsView`, shown under `EmptyView` while the conversation is empty.
  - **Dictation, links and code, as on React Native.** `useSpeechToText` is now `useDictation` (`UseDictationOptions`), its `lang` option `language`, and it returns `cancel` (was `abort`), `isRecording` (was `isListening`) and `toggle`; `isDictationAvailable()` says whether the browser can dictate. `isPublicWebURL`, `isWebOrEmailLink`, `AIUIMediaURL` and `AIUIHost`'s `open` take each link as a string, not a `URL`. `aiCodePlugin` takes `languages`, grammars from `refractor/<language>`, in place of `prism`.
  - **Top bar.** The `TopBar` slot's props are now `TopBarProps`: `{ hasMessages, suggestionsOpen, closeSuggestions }`, for its leading button to become a close X while the starters are open as a list.
  - **Breaking.** `useAgentSessionView(state)` no longer takes the composer's state or returns `askSuggestion`, and `MessageComposer`'s `dictationLang` is now `dictationLanguage`.
  - **Photos.** Photos can be pasted into the composer or dropped on it. `MessageComposer` takes `maxAttachments`: once it is reached, the + menu offers no more photos and the composer says to remove one (`attachmentLimitReached`), and photos left out of a paste, drop or pick are reported. A photo that can't be read is marked `status: 'failed'` (`ComposerAttachmentStatus`), shown on its thumbnail and in a notice (`photosFailed`), and holds the question until it is removed. A screen reader hears how many photos are attached (`photosAttached`).
  - **Thumbnails.** They scroll in one row, their edges fading where more are beyond, show their remove button on hover and focus, and move with Left/Right.
  - **Motion and focus.** `MessageList` fades the edge above the composer while the conversation goes on under it, as an open starters list does where it scrolls. The composer shows a stronger edge on hover and a focus ring, and Escape lets go of an empty one or cancels dictation. The + menu moves with the arrow keys and grows and shrinks with the button. The starters, thumbnails, dictation and the thinking sparkle take the new motion, each a plain fade under reduced motion.
- Add `reset()` and `switchTo(sessionId)` to `AgentSessionState`, so an app can start a new conversation (a "New chat" button) or carry on another one from a history list in place: the state and its store stay the same, so the composer and what was typed are kept, and the conversation before is detached rather than ended, or deleted when nothing happened in it. `client.agent(name)` now returns the same handle for a name each time. `useStateStore` is re-exported from `@stream-io/stream-agents-react` and `@stream-io/stream-agents-react-native`. ([#56](https://github.com/GetStream/stream-agents-js/pull/56)) ([c844c10](https://github.com/GetStream/stream-agents-js/commit/c844c10b84f8ab1ca874db9dd403763acf92b5ac))

  Breaking: `useAgentSessionState` now keeps one state for as long as the agent handle is the same. A changed `sessionId` moves that state to the conversation it names (and undefined to a new one), detaching the one before instead of making a new state and closing the old conversation. A conversation `switchTo` carries on, or a changed `sessionId` moves to, is always detached on `close()`, whatever `closeOnDispose` says.

### Bug Fixes

- Breaking change: sending now keeps the entire draft if a photo is still loading or cannot be converted. React Native image converters must return one image per attachment. Retry sending or remove the failed photo. Leaving the screen cancels a pending send. ([#39](https://github.com/GetStream/stream-agents-js/pull/39)) ([2baa5d1](https://github.com/GetStream/stream-agents-js/commit/2baa5d1b1e4e707664528069b5d1b08581b30415))
- Reset conversation hooks on client or account changes and hide the previous state immediately when switching sessions. Switching conversations in AgentSessionView now resets the local draft and picked photos on web and native. ([#39](https://github.com/GetStream/stream-agents-js/pull/39)) ([2baa5d1](https://github.com/GetStream/stream-agents-js/commit/2baa5d1b1e4e707664528069b5d1b08581b30415))

### Dependencies

- **@stream-io/stream-agents** upgraded to 0.9.6 ([#23](https://github.com/GetStream/stream-agents-js/pull/23)) ([#32](https://github.com/GetStream/stream-agents-js/pull/32)) ([#36](https://github.com/GetStream/stream-agents-js/pull/36)) ([#37](https://github.com/GetStream/stream-agents-js/pull/37)) ([#39](https://github.com/GetStream/stream-agents-js/pull/39)) ([#40](https://github.com/GetStream/stream-agents-js/pull/40)) ([#41](https://github.com/GetStream/stream-agents-js/pull/41)) ([#56](https://github.com/GetStream/stream-agents-js/pull/56))

## 0.9.4 ([compare](https://github.com/GetStream/stream-agents-js/compare/%40stream-io%2Fstream-agents-react%400.9.3...%40stream-io%2Fstream-agents-react%400.9.4)) (2026-12-15)

### Features

- The composer's picked photos follow the Agent design's recovery states: ([#28](https://github.com/GetStream/stream-agents-js/pull/28)) ([0c55efc](https://github.com/GetStream/stream-agents-js/commit/0c55efcd4510d3fce67f02666374d7f6e7be074c))

  - **Loading.** A picked photo shows in the composer at once, as a placeholder with a spinner, while its bytes are read. A notice says "Sending is paused until photos finish loading." and send waits for them.
  - **Failed.** A photo that couldn't be read shows a retry badge, with "One photo could not be added." and a Retry action above the composer. Send stays blocked until it's retried or removed.
  - **Access expired.** A photo that can no longer be opened shows "Photo access expired." with "Choose again", which takes it out and opens the picker.
  - **Full.** `MessageComposer` takes `maxAttachments` (10 by default). The picker only offers the room left, and once full the menu leaves out Camera and Photos and the composer says "Remove an attachment to add another."
  - **No photo library permission.** Photos open the system picker, which needs none, so the library permission isn't asked for on iOS.
  - **Types.** `ComposerAttachment` takes a `status` (`'loading' | 'failed' | 'expired'`), and `ComposerAttachmentStatus` is exported.
  - **Core.** `MessageComposerState.addAttachments` returns the attachments it added, and `updateAttachment(id, change)` changes one in place.

### Dependencies

- **@stream-io/stream-agents** upgraded to 0.9.5 ([#28](https://github.com/GetStream/stream-agents-js/pull/28)) ([#29](https://github.com/GetStream/stream-agents-js/pull/29)) ([#33](https://github.com/GetStream/stream-agents-js/pull/33))

## 0.9.3 ([compare](https://github.com/GetStream/stream-agents-js/compare/%40stream-io%2Fstream-agents-react%400.9.2...%40stream-io%2Fstream-agents-react%400.9.3)) (2026-12-15)

### Features

- The `MessageComposer` follows the Agent Composer design: ([#15](https://github.com/GetStream/stream-agents-js/pull/15)) ([4680042](https://github.com/GetStream/stream-agents-js/commit/4680042a22c36506fab37e2a40ce2d690c738f6c))

  - **Floating pill.** The composer is a floating pill with a shadow instead of a border. Focus shows only the caret.
  - **Layout.** It sits on one line until there is more to show: picked files, a second line of text, or any text in a narrow composer. Then it puts the files above the text and the buttons below it. The form carries `data-layout="inline" | "stacked"`, and the default input view's parts are laid out by the form.
  - **Text height.** The text grows to 172px before it scrolls.
  - **Main button.** A new `ComposerPrimaryButton` is blue. It stops the agent while it answers and sends when there is something to send. Pass `onStartVoice` and, while the composer is empty, it starts voice mode with a waveform icon.
  - **Dictation.** Dictating turns the composer into cancel, a live microphone `VoiceWaveform`, stop and send. What was said goes into the text once dictation stops, or is asked at once on send. Before, it streamed into the text as it was heard. A refused microphone shows a notice above the composer. `ComposerInputTrailingParams` gains `onStartDictation`, and the default trailing view is the new `ComposerDictationButton`. `useSpeechToText` takes `onStart`, `onEnd` and `continuous`, and returns `abort`. The composer takes `dictationLang`.
  - **Plus button.** The plus shows as a close button while its menu is open.
  - **Menu.** The menu has compact rows. On touch devices it offers Camera before Photos. The ways to ask follow as "Agent actions" after a divider.
  - **Styling.** The composer's markup changed, so CSS that targeted its old classes needs updating: `str-agents__message-composer__input-row` and `str-agents__message-composer__round-button--stop` are gone (the main button is `str-agents__message-composer__primary`, with `--stop` and `--voice`). `--str-agents__composer-control-size` still sizes the round buttons and the one line of text, 32px by default as the design system has them.
  - **Attachments.** Picked photos are square thumbnails that wrap, each with a remove control on its corner.
  - **Core.** `@stream-io/stream-agents/react` adds `DictationFlow` and `useDictationFlow`, which hold dictation's phase (`dictating`, `transcribing`) and write what was heard into the draft when it ends. It also exports `AudioLevel`.
- Adds the SDK Design System's Agent tokens: the floating composer's background (`--str-agents__composer-bg`), elevation shadows, the caret, icon and button sizes, the attachment radius and the picked attachments' remove control. Adds shape tokens a brand overrides to square or round its corners: `--str-agents__radius-composer`, `-user-bubble`, `-card`, `-banner`, `-caption-band` and `-menu`. In the dark theme, a primary button's icon and label are white, as the design system has them, rather than black. ([#15](https://github.com/GetStream/stream-agents-js/pull/15)) ([4680042](https://github.com/GetStream/stream-agents-js/commit/4680042a22c36506fab37e2a40ce2d690c738f6c))
- Starters, pictures and failures follow the Agent design. ([#15](https://github.com/GetStream/stream-agents-js/pull/15)) ([4680042](https://github.com/GetStream/stream-agents-js/commit/4680042a22c36506fab37e2a40ce2d690c738f6c))

  - **Starter cards.** Starters can be cards. `suggestions` takes a `Suggestion` (`{ title, description?, icon?, prompt? }`) as well as a string, and `suggestionCard` reads either kind. On the web, `SuggestionsView` shows them as a stack of cards, up to two peeking out beneath the front one, that opens into a grid of all of them under the pointer, when the keyboard reaches it, or on a first tap on a touch screen. Picking a card asks its prompt; Escape or a tap beside the grid stacks them again. The React Native view shows a card's title and asks its prompt. Breaking for a custom `SuggestionsView` slot: its `suggestions` may now hold cards as well as strings, so read each with `suggestionCard`.
  - **Pictures in the bubble.** Pictures sent with text now show inside the person's bubble, above the text. A click on a picture opens it full size in the new `AttachmentLightbox`; a modified click still opens the link.
  - **Failed tool calls.** A failed tool call says "Didn't complete", with the raw error behind "Details".
  - **Spend limits.** A session that a spend limit refused (402 `spend_limit_reached` or `system_limit_reached`) says "Usage limit reached" instead of the router's message. The new strings are `outOfCreditTitle` and `outOfCreditMessage`.
  - **Headings.** Markdown headings in replies are smaller: h1 18px, h2 and below 16px.
- Cards for an agent's questions and plans. ([#15](https://github.com/GetStream/stream-agents-js/pull/15)) ([4680042](https://github.com/GetStream/stream-agents-js/commit/4680042a22c36506fab37e2a40ce2d690c738f6c))

  - **Questions and plans (core).** `UserQuestions` and `TaskPlans` give a device a tool each: `ask_user` asks the person a question and waits for the answer, and `update_plan` keeps the agent's plan current. Register the tools with `questions.tool()` and `plans.tool()`. Each store keeps what its calls asked or wrote.
  - **`ToolViews` slot.** The new slot of `AgentSessionComponentFactory` takes views for some tools' calls, by tool name, in place of the call's row.
  - **Needs Input card.** `userQuestionViews(questions)` shows each question as a `NeedsInputCard`: one choice, several choices, or a written answer, with Skip where allowed. Once answered, the card stays as a receipt.
  - **Task list.** `taskPlanViews(plans)` shows each turn's latest plan as an `AgentTaskList` checklist.
- - `VoiceView` takes `questions`, the `UserQuestions` the agent asks with: the question it waits on shows on a card over the call, through a new `Question` slot of its view factory (`NeedsInputCard` by default), and goes away once answered. ([#15](https://github.com/GetStream/stream-agents-js/pull/15)) ([4680042](https://github.com/GetStream/stream-agents-js/commit/4680042a22c36506fab37e2a40ce2d690c738f6c))
  - `AgentSessionView` puts its starter cards away while a photo is attached in the composer, and brings them back when it is removed.
- A tool's approval card shows what the call will send, so nothing is allowed blind. `AIToolApproval.arguments` carries the call's arguments as the router shows them on the agent's reply (valid JSON up to 512 bytes), and a voice call's question carries its request's. `ToolApprovalCard` and `VoiceToolApprovalCard` show them as indented JSON, in full when short and folded under "What it sends" (`whatItSends`) when long. `toolArgumentsText` and `isLongToolArguments`, from `@stream-io/stream-agents/react`, format them for a card of your own. React Native's `ToolApprovalCard` and `VoiceToolApprovalCard` show them the same way, with the folded arguments opening on a press of "What it sends", and `approvalCard` gains the `argumentsToggle`, `argumentsLabel`, `argumentsPanel` and `argumentsText` theme slots. ([#13](https://github.com/GetStream/stream-agents-js/pull/13)) ([5ce7425](https://github.com/GetStream/stream-agents-js/commit/5ce7425a7d7574f706b5e04cb93e551a822aae19))
- Focus rings sit on the control's edge (`outline-offset: 0`) instead of 2px away from it, as in the Chat SDK. ([#13](https://github.com/GetStream/stream-agents-js/pull/13)) ([5ce7425](https://github.com/GetStream/stream-agents-js/commit/5ce7425a7d7574f706b5e04cb93e551a822aae19))

### Bug Fixes

- Charts draw whatever the case of their fence's language, such as ` ```ChartJS `, in the colors of the light or dark theme they are in, following it when it changes, and keep their orientation (`indexAxis`), title, legend and axes' stacking, range and titles; no other option reaches Chart.js. A code block in no language has numbered lines, as one in a language has. ([#10](https://github.com/GetStream/stream-agents-js/pull/10)) ([fd55e81](https://github.com/GetStream/stream-agents-js/commit/fd55e81ad24ccfd77337abc8b24afeb2f5a1a75c))

### Other Changes

- - A2UI now runs on `@a2ui/web_core` 0.18 and, on the web, `@a2ui/react` 0.17. Update both peer dependencies together: `@a2ui/web_core@~0.18.0`, and `@a2ui/react@~0.17.1` for `@stream-io/stream-agents-react/a2ui`. ([#30](https://github.com/GetStream/stream-agents-js/pull/30)) ([db5ee81](https://github.com/GetStream/stream-agents-js/commit/db5ee812542cb5a2929dcf4d8ddfab463a8a6a11))
  - Accessibility and checks written with the A2UI 1.0 keys (`@accessibility`, `@checks`) work, as do the bare keys from before. The basic catalog document and its examples use the `@` keys, and `TextField` requires `value`.
  - The `regex` check uses the A2UI regex dialect: patterns run in Unicode mode, and patterns with lookbehind, backreferences, named groups or `\p{...}`, or that could backtrack catastrophically, are refused. A value longer than 4,096 characters fails the check.
  - `formatNumber`, `formatCurrency`, `pluralize` and the `numeric` check take a number written as text, as a `TextField` of numbers keeps it, so `formatNumber` of a field holding `"1500"` shows `1,500`. An empty, `null` or missing value shows no number rather than `0`, and fails `numeric`.
  - A surface whose first message carries a component that doesn't fit its schema still shows its other components.
  - On the web, what the agent says about a part with `accessibility` is announced once, on the part, instead of again on the element A2UI hosts it in. A hidden part is also left out of the tab order.
- - OpenUI runs on `@openuidev/react-lang` 1.3 and `@openuidev/react-ui` 0.20. Update both peer dependencies together: `@openuidev/react-lang@~1.3.0` and `@openuidev/react-ui@~0.20.3` (which needs `@openuidev/react-headless` 0.18.2 to 0.20). Charts leave a gap for a missing value instead of drawing 0, `ScatterChart` shows its axis labels, and `Tabs` and `Accordion` open on their first item. With `@openuidev/react-ui` 0.20.5, small decimal axis labels no longer repeat and grouped `BarChart`s can stack series beside standalone bars. ([#30](https://github.com/GetStream/stream-agents-js/pull/30)) ([db5ee81](https://github.com/GetStream/stream-agents-js/commit/db5ee812542cb5a2929dcf4d8ddfab463a8a6a11))

### Dependencies

- **@stream-io/stream-agents** upgraded to 0.9.4 ([#10](https://github.com/GetStream/stream-agents-js/pull/10)) ([#11](https://github.com/GetStream/stream-agents-js/pull/11)) ([#13](https://github.com/GetStream/stream-agents-js/pull/13)) ([#15](https://github.com/GetStream/stream-agents-js/pull/15)) ([#16](https://github.com/GetStream/stream-agents-js/pull/16)) ([#19](https://github.com/GetStream/stream-agents-js/pull/19)) ([#25](https://github.com/GetStream/stream-agents-js/pull/25)) ([#26](https://github.com/GetStream/stream-agents-js/pull/26)) ([#30](https://github.com/GetStream/stream-agents-js/pull/30))

## 0.9.2 ([compare](https://github.com/GetStream/stream-agents-js/compare/%40stream-io%2Fstream-agents-react%400.9.1...%40stream-io%2Fstream-agents-react%400.9.2)) (2026-12-10)

### Features

- `stream-chat` is no longer a peer dependency: the conversation is read through `@stream-io/stream-agents`'s own chat client. An app that shows Stream Chat itself can still hand its `StreamChat` (stream-chat 10) to `client.use({ chat })`. ([#8](https://github.com/GetStream/stream-agents-js/pull/8)) ([d5fc4b1](https://github.com/GetStream/stream-agents-js/commit/d5fc4b1495138bc99095ce46987f96212f29acb7))

### Performance Improvements

- Charts and code highlighting are now opt-in plugins, so an app installs only what it uses, and the views no longer depend on `react-markdown` and its ~99 dependencies. ([#6](https://github.com/GetStream/stream-agents-js/pull/6)) ([868af20](https://github.com/GetStream/stream-agents-js/commit/868af20ca0e5e29400f626cf738e403e97b7efb3))

  - Markdown is now read with `marked` (lexer only) and drawn as React elements. HTML the agent writes still shows as text, and links other than web, email and chat (`irc:`, `xmpp:`) ones are still dropped. Footnotes and every HTML entity show as before.
  - Without a plugin, fenced code shows as plain code and a `chartjs` or `json` block shows as code. To get them back, install the plugin's library and register it:

    ```bash
    npm install chart.js prism-react-renderer prismjs
    ```

    ```tsx
    import { AIMarkdownPluginsProvider } from '@stream-io/stream-agents-react';
    import { aiChartsPlugin } from '@stream-io/stream-agents-react/plugins/charts';
    import { aiCodePlugin } from '@stream-io/stream-agents-react/plugins/code';

    const plugins = [aiChartsPlugin(), aiCodePlugin()];

    <AIMarkdownPluginsProvider plugins={plugins}>
      <AgentSessionView state={state} />
    </AIMarkdownPluginsProvider>;
    ```

  - `AIChart` moved from the root entry to `@stream-io/stream-agents-react/plugins/charts`.
  - Code is highlighted with `prism-react-renderer` instead of `react-syntax-highlighter`, with Bash, Java, C#, Ruby, PHP, Dart, Scala, Docker, PowerShell, TOML, INI, diff, Lua, Perl, R, Elixir, Haskell and Groovy grammars from `prismjs` loaded as a reply first uses them; `aiCodePlugin({ prism })` adds others. Any other highlighter plugs in as `{ highlighter: MyHighlighter }`.
  - `use-sync-external-store` is no longer a peer dependency.

### Dependencies

- **@stream-io/stream-agents** upgraded to 0.9.3 ([#4](https://github.com/GetStream/stream-agents-js/pull/4)) ([#6](https://github.com/GetStream/stream-agents-js/pull/6)) ([#7](https://github.com/GetStream/stream-agents-js/pull/7))

## 0.9.1

### Patch Changes

- [#3](https://github.com/GetStream/stream-agents-js/pull/3) [`f3d371d`](https://github.com/GetStream/stream-agents-js/commit/f3d371dd93a9ce2d3dfa34541754c37d6b04b94f) Thanks [@oliverlaz](https://github.com/oliverlaz)! - The README creates the client as `new StreamAgents(...)`, the core's new name for `Client`.
- Updated dependencies [[`f3d371d`](https://github.com/GetStream/stream-agents-js/commit/f3d371dd93a9ce2d3dfa34541754c37d6b04b94f)]:
  - @stream-io/stream-agents@0.9.2
