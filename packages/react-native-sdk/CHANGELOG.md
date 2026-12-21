# @stream-io/stream-agents-react-native

## 0.9.7 ([compare](https://github.com/GetStream/stream-agents-js/compare/%40stream-io%2Fstream-agents-react-native%400.9.6...%40stream-io%2Fstream-agents-react-native%400.9.7)) (2026-12-18)

### Features

- Android: add the native audio for voice without Stream Video (`StreamAgentsAudio`): audio focus, `MODE_IN_COMMUNICATION`, routing (speaker by default; a headset or Bluetooth wins) and a foreground service of type `microphone` while a call is live. Apps see no change yet. Apps with a WebRTC package (`@stream-io/react-native-webrtc` or `@stream-io/react-native-webrtc-audio-only`) now get that service and the `RECORD_AUDIO`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MICROPHONE`, `MODIFY_AUDIO_SETTINGS` and `WAKE_LOCK` permissions merged into their manifest; chat-only apps get none. Once voice uses it, dictation can't start during a voice call (it reports the error code `voice-active`), and dictation that is still running stops when a call starts. Breaking: the Android `StreamAgentsCameraFrames` module is removed (the agent no longer looks through the call's camera on Android). ([#42](https://github.com/GetStream/stream-agents-js/pull/42)) ([d6eea1d](https://github.com/GetStream/stream-agents-js/commit/d6eea1d394b406c5b16f8030c4fbc5e87842c845))
- Prepare a native audio module for voice without Stream Video. Apps see no change yet. ([#42](https://github.com/GetStream/stream-agents-js/pull/42)) ([d6eea1d](https://github.com/GetStream/stream-agents-js/commit/d6eea1d394b406c5b16f8030c4fbc5e87842c845))
- Voice asks for `@stream-io/react-native-webrtc-audio-only` `^156.0.2`, its first release on npm. ([#42](https://github.com/GetStream/stream-agents-js/pull/42)) ([d6eea1d](https://github.com/GetStream/stream-agents-js/commit/d6eea1d394b406c5b16f8030c4fbc5e87842c845))
- Voice no longer picks `@stream-io/react-native-webrtc-audio-only` silently when an app also has the full `@stream-io/react-native-webrtc`: a call fails with a `ConfigurationError` that names both packages and says to keep one. The two are the same native module, and their native builds refuse to be installed together too. ([#42](https://github.com/GetStream/stream-agents-js/pull/42)) ([d6eea1d](https://github.com/GetStream/stream-agents-js/commit/d6eea1d394b406c5b16f8030c4fbc5e87842c845))
- Voice calls no longer get stuck: ([#42](https://github.com/GetStream/stream-agents-js/pull/42)) ([d6eea1d](https://github.com/GetStream/stream-agents-js/commit/d6eea1d394b406c5b16f8030c4fbc5e87842c845))

  - A token the coordinator says has expired is refreshed at most 3 times per request, and not at all when the token provider hands back the same token, so the join fails instead of retrying forever.
  - `VoiceSession` leaves a call that could not reconnect, letting go of the microphone and the audio session, and shows why in `state.failure`; the next `join()` dials again.
  - React Native: dictation is available again after a voice call whose audio session could not start, and a call started while the last one is still stopping keeps dictation off.
- iOS: add the native audio session for voice without Stream Video. Apps see no change yet. Once voice uses it, dictation can't start during a voice call (it reports the error code `voice-active`), and dictation that is still running stops when a call starts. ([#42](https://github.com/GetStream/stream-agents-js/pull/42)) ([d6eea1d](https://github.com/GetStream/stream-agents-js/commit/d6eea1d394b406c5b16f8030c4fbc5e87842c845))
- Voice runs on `@stream-io/stream-agents/voice` without Stream Video. **Breaking:** `VoiceView`, `VoiceCaptions` and `VoiceToolApprovalCard` now take `./voice`'s `VoiceState`, `VoiceCaption` and `VoiceToolApproval` instead of `./video`'s, and `@stream-io/video-react-native-sdk` is no longer a peer dependency. Install `@stream-io/react-native-webrtc-audio-only` (or keep the full `@stream-io/react-native-webrtc` in an app that also uses Stream Video); the package plays the call on the speaker through its own audio session. The agent can no longer look through the call's camera on React Native. The composer's dictation is disabled while a voice call is live. The config plugin adds iOS background audio and the microphone usage text where the app has WebRTC (turn it off with `enableVoice: false`), and takes `microphoneUsageDescription`. ([#42](https://github.com/GetStream/stream-agents-js/pull/42)) ([d6eea1d](https://github.com/GetStream/stream-agents-js/commit/d6eea1d394b406c5b16f8030c4fbc5e87842c845))
- Document voice on React Native without Stream Video. The React Native SDK's README has a Voice section: which WebRTC package to install, the config plugin and the Android foreground service, how a call fails, what voice can't do, and how to move from `./video` to `./voice`. The core README no longer says that `./voice` lacks the call client. ([#42](https://github.com/GetStream/stream-agents-js/pull/42)) ([d6eea1d](https://github.com/GetStream/stream-agents-js/commit/d6eea1d394b406c5b16f8030c4fbc5e87842c845))

### Dependencies

- **@stream-io/stream-agents** upgraded to 0.9.7 ([#42](https://github.com/GetStream/stream-agents-js/pull/42))

## 0.9.6 ([compare](https://github.com/GetStream/stream-agents-js/compare/%40stream-io%2Fstream-agents-react-native%400.9.5...%40stream-io%2Fstream-agents-react-native%400.9.6)) (2026-12-18)

### ⚠ BREAKING CHANGES

- The chat socket now runs on the coordinator socket of `@stream-io/ws`, the connection Stream's JS SDKs share. It goes quiet for 35 s before it is dialled again, where it took 62 s. It waits at most 5 s between dials, where it waited up to 15 s. It counts as connected only once Stream Chat says `connection.ok`. It stops dialling after a token was refused three times in a row. ([#23](https://github.com/GetStream/stream-agents-js/pull/23)) ([0750325](https://github.com/GetStream/stream-agents-js/commit/07503250b4483b82d403d794961019152dcae79e))

  Breaking changes:

  | Before                                                                   | Now                                                                     |
  | ------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
  | `setNetworkSource(source)`, `NetworkSource`                              | `network.setStatusReporter(reporter)`, `network.setStatus(isOnline)`    |
  | `NetworkSource.subscribeForeground`                                      | `network.setForegroundReporter(reporter)`, `network.notifyForeground()` |
  | `setNetworkSource(undefined)` in React Native                            | `network.setStatusReporter(undefined)`                                  |
  | `connection.kind === 'disconnected'`                                     | `connection.kind === 'closed'`                                          |
  | `{ kind: 'disconnected', reason: 'closed' }`                             | `{ kind: 'closed', reason: 'user' }`                                    |
  | `reconnect: { windowMs }`                                                | `reconnect: { giveUpAfterMs }`                                          |
  | `reconnect: { dialTimeoutMs }`                                           | `reconnect: { connectTimeoutMs }`                                       |
  | `reconnect: { baseDelayMs, maxDelayMs, steadyMs }`, `RECONNECT_DEFAULTS` | Removed. Waits double from a quarter of a second up to 30 s.            |
  | A chat client's `connectUser(user, token)` with a token as a string      | A token provider: `connectUser(user, async () => token)`                |

  `network` is one object for the device's network, read by every session and conversation. Its state is in `network.state`.

  The `webSocket` option now applies to the sockets to the router only. The socket to Stream Chat is always opened with the global `WebSocket`, which Node has from version 22.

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
- A question just sent rises from the composer to the top of the conversation, the first one included, and the agent's thinking shows once it has landed. Under Reduce Motion it shows in place as before. ([#38](https://github.com/GetStream/stream-agents-js/pull/38)) ([e57a278](https://github.com/GetStream/stream-agents-js/commit/e57a278bf154da2bd5003880d81c8a7e156a9084))
- Add `reset()` and `switchTo(sessionId)` to `AgentSessionState`, so an app can start a new conversation (a "New chat" button) or carry on another one from a history list in place: the state and its store stay the same, so the composer and what was typed are kept, and the conversation before is detached rather than ended, or deleted when nothing happened in it. `client.agent(name)` now returns the same handle for a name each time. `useStateStore` is re-exported from `@stream-io/stream-agents-react` and `@stream-io/stream-agents-react-native`. ([#56](https://github.com/GetStream/stream-agents-js/pull/56)) ([c844c10](https://github.com/GetStream/stream-agents-js/commit/c844c10b84f8ab1ca874db9dd403763acf92b5ac))

  Breaking: `useAgentSessionState` now keeps one state for as long as the agent handle is the same. A changed `sessionId` moves that state to the conversation it names (and undefined to a new one), detaching the one before instead of making a new state and closing the old conversation. A conversation `switchTo` carries on, or a changed `sessionId` moves to, is always detached on `close()`, whatever `closeOnDispose` says.

### Bug Fixes

- Breaking change: sending now keeps the entire draft if a photo is still loading or cannot be converted. React Native image converters must return one image per attachment. Retry sending or remove the failed photo. Leaving the screen cancels a pending send. ([#39](https://github.com/GetStream/stream-agents-js/pull/39)) ([2baa5d1](https://github.com/GetStream/stream-agents-js/commit/2baa5d1b1e4e707664528069b5d1b08581b30415))
- Keep the composer's accessibility bounds aligned with its controls while the Android keyboard is open. ([#39](https://github.com/GetStream/stream-agents-js/pull/39)) ([2baa5d1](https://github.com/GetStream/stream-agents-js/commit/2baa5d1b1e4e707664528069b5d1b08581b30415))
- Prevent a late microphone permission response from starting dictation or a voice call after you leave or switch conversations. Rebuild the native app to keep queued speech events from a cancelled recording out of the next recording. ([#39](https://github.com/GetStream/stream-agents-js/pull/39)) ([2baa5d1](https://github.com/GetStream/stream-agents-js/commit/2baa5d1b1e4e707664528069b5d1b08581b30415))

  **Breaking.** Only the hook that started dictation can stop or cancel it, and unmounting it releases the microphone.
- Reset conversation hooks on client or account changes and hide the previous state immediately when switching sessions. Switching conversations in AgentSessionView now resets the local draft and picked photos on web and native. ([#39](https://github.com/GetStream/stream-agents-js/pull/39)) ([2baa5d1](https://github.com/GetStream/stream-agents-js/commit/2baa5d1b1e4e707664528069b5d1b08581b30415))
- Restore the unsent draft when leaving a message edit. Retrying a failed photo now sends the original caption with it. ([#39](https://github.com/GetStream/stream-agents-js/pull/39)) ([2baa5d1](https://github.com/GetStream/stream-agents-js/commit/2baa5d1b1e4e707664528069b5d1b08581b30415))

### Dependencies

- **@stream-io/stream-agents** upgraded to 0.9.6 ([#23](https://github.com/GetStream/stream-agents-js/pull/23)) ([#32](https://github.com/GetStream/stream-agents-js/pull/32)) ([#36](https://github.com/GetStream/stream-agents-js/pull/36)) ([#37](https://github.com/GetStream/stream-agents-js/pull/37)) ([#39](https://github.com/GetStream/stream-agents-js/pull/39)) ([#40](https://github.com/GetStream/stream-agents-js/pull/40)) ([#41](https://github.com/GetStream/stream-agents-js/pull/41)) ([#56](https://github.com/GetStream/stream-agents-js/pull/56))

## 0.9.5 ([compare](https://github.com/GetStream/stream-agents-js/compare/%40stream-io%2Fstream-agents-react-native%400.9.4...%40stream-io%2Fstream-agents-react-native%400.9.5)) (2026-12-15)

### Features

- The composer's picked photos follow the Agent design's recovery states: ([#28](https://github.com/GetStream/stream-agents-js/pull/28)) ([0c55efc](https://github.com/GetStream/stream-agents-js/commit/0c55efcd4510d3fce67f02666374d7f6e7be074c))

  - **Loading.** A picked photo shows in the composer at once, as a placeholder with a spinner, while its bytes are read. A notice says "Sending is paused until photos finish loading." and send waits for them.
  - **Failed.** A photo that couldn't be read shows a retry badge, with "One photo could not be added." and a Retry action above the composer. Send stays blocked until it's retried or removed.
  - **Access expired.** A photo that can no longer be opened shows "Photo access expired." with "Choose again", which takes it out and opens the picker.
  - **Full.** `MessageComposer` takes `maxAttachments` (10 by default). The picker only offers the room left, and once full the menu leaves out Camera and Photos and the composer says "Remove an attachment to add another."
  - **No photo library permission.** Photos open the system picker, which needs none, so the library permission isn't asked for on iOS.
  - **Types.** `ComposerAttachment` takes a `status` (`'loading' | 'failed' | 'expired'`), and `ComposerAttachmentStatus` is exported.
  - **Core.** `MessageComposerState.addAttachments` returns the attachments it added, and `updateAttachment(id, change)` changes one in place.
- The composer's photos are shrunk natively, the same way in Expo and React Native CLI apps. A new `StreamAgentsPhotos` module turns each picked photo into a JPEG of at most 1280 pixels a side at a quality of 0.7, upright, with transparent areas painted white and no metadata, before it is sent. Before, `expo-image-picker` sent photos at full size, so a message with one or two photos could go over the router's 1 MiB limit. `react-native-image-picker` and `expo-image-picker` now hand back photos as they were picked. An app needs a native rebuild to get the module; until then photos are sent as they are. ([#31](https://github.com/GetStream/stream-agents-js/pull/31)) ([b636c83](https://github.com/GetStream/stream-agents-js/commit/b636c8345fa18f6e11273795c6e52297a2d5ba53))
- Quick prompt buttons on the starter cards, and the card deck named as in the Swift SDK: ([#29](https://github.com/GetStream/stream-agents-js/pull/29)) ([be5e237](https://github.com/GetStream/stream-agents-js/commit/be5e2375d0b4e13dbbe0d214360b0d59b166bf0c))

  - **Quick prompts.** A `Suggestion` takes an `actionTitle`, such as "Check my calendar". In the list, its card shows a button with that title, which asks the card's prompt at once without going through the composer, with the reasoning effort chosen in the composer. A tap on the rest of the card still puts the prompt in the composer. `AgentSessionView` sends it; a deck of your own takes `onSuggestionSend`. Once a card is picked, its button is gone.
  - **Screen readers.** On a card with a button, the card's text and the button are two separate stops.
  - **Breaking: `SuggestionsView` is now `SuggestionCardDeck`.** `SuggestionsViewProps` is now `SuggestionCardDeckProps`, `open` is now `isExpanded` and `onOpenChange` is now `onExpandedChange`. The component factory slot keeps its name, `SuggestionsView`.
  - **Core.** `Suggestion` takes an optional `id`, which keys its card when given.
  - **Tokens.** `buttonSecondaryBorder` and `buttonSecondaryText` are synced, and the theme's `suggestions` takes `actionBorder`, `actionTitle`, `action` and `actionTitleText`.

### Dependencies

- **@stream-io/stream-agents** upgraded to 0.9.5 ([#28](https://github.com/GetStream/stream-agents-js/pull/28)) ([#29](https://github.com/GetStream/stream-agents-js/pull/29)) ([#33](https://github.com/GetStream/stream-agents-js/pull/33))

## 0.9.4 ([compare](https://github.com/GetStream/stream-agents-js/compare/%40stream-io%2Fstream-agents-react-native%400.9.3...%40stream-io%2Fstream-agents-react-native%400.9.4)) (2026-12-15)

### Features

- The `MessageComposer` follows the Agent Composer design: ([#17](https://github.com/GetStream/stream-agents-js/pull/17)) ([9ea8ba0](https://github.com/GetStream/stream-agents-js/commit/9ea8ba08fd6ae4e7cc5650ee6d760c305fa54e87))

  - **Floating pill.** The composer is a floating pill with a shadow. It sits on one line until there is more to show: picked photos, a second line of text, or any text that no longer fits. Then it puts the photos above the text and the buttons below it, and springs between the two.
  - **Text height.** The photos and text grow to 8 lines on iOS and 6 on Android, then scroll inside the pill.
  - **Main button.** It stops the agent while it answers and sends when there is something to send. Pass `onStartVoice` and, while the composer is empty, it starts voice mode with a waveform icon.
  - **Dictation.** Dictating turns the composer into cancel, a live microphone `VoiceWaveform`, stop and send. What was said goes into the text once dictation stops, or is asked at once on send. Before, it streamed into the text as it was heard. A refused microphone or speech recognition shows a notice above the composer. `ComposerInputTrailingParams` gains `onStartDictation`, and the default trailing view is the new `ComposerDictationButton`. The composer takes `dictationLanguage`.
  - **Building your own.** `DictationView`, `VoiceWaveform`, `ComposerDictationButton` and `useComposerDictation`, which drives core's `DictationFlow` from the native recognizer, are exported, so a custom composer can put dictation together itself. `SpeechToTextButton` stays, for dictation that writes into the text as the person speaks.
  - **Plus button and menu.** The plus turns into a close button while its menu is open, and the menu grows out of it in place of the bottom sheet. It offers Camera and Photos, then the ways to ask after a divider. `ComposerPickerParams` drops `bottomInset` and the composer drops `bottomSheetInsets`.
  - **Over the conversation.** Behind the pill, what scrolls under the composer fades into `composer.backdrop` (white by default), from its top edge to halfway down, and stays hidden down to the keyboard. To let the conversation scroll on under the composer, lay the composer over the list and pass its height as the list's `bottomInset`. The list then keeps its latest row in sight as the composer grows, if it was.
  - **Attachments.** Picked photos are square thumbnails, each with a remove control on its corner.
  - **iOS dictation.** Starting dictation with the microphone or speech recognition already refused fails at once with `NO_PERMISSION`, without reporting `starting` first.
  - **Theme.** The `composer` theme has colors for the pill, its buttons, the remove control the waveform and the `backdrop`, and styles for the thumbnails, the menu, the dictation row and the notice. `iconButton`, `micIcon`, `sendIcon`, `stopGeneratingIcon`, `attachIcon`, `inputPillHeight` and the `mediaPreview*` styles are gone, and so is the `sheet` group. Strings gain `cancelDictation`, `transcribing`, `startVoice` and `speechRecognitionDenied`.
- The theme takes the SDK Design System's tokens, in light and dark: ([#21](https://github.com/GetStream/stream-agents-js/pull/21)) ([061398e](https://github.com/GetStream/stream-agents-js/commit/061398e093e5679acc6385e4aa7c91a4664fddc9))

  - **Colors from the design system.** `colors` holds the design system's semantic colors by their names there, such as `textPrimary`, `textSecondary`, `accentPrimary`, `borderCoreDefault`, `backgroundCoreElevation1` and `backgroundCoreSurfaceDefault`. Its `accent_blue`, `accent_red`, `black`, `white`, `grey`, `shimmer` and the other old names are gone, and the views draw in the design system's values, such as `#687385` for tertiary text and `#d90d10` for errors. The shimmer over something in progress sweeps in `backgroundCoreApp`. The `AgentColors` type is exported.
  - **Synced, not copied by hand.** The colors and the sizes the views are laid out in come from the design-system-tokens repository's React Native build, through `yarn sync-tokens`, which keeps only the tokens the views read, as plain values.
  - **Dark.** `darkAgentTheme` is the views' look in the dark. The views don't switch on their own: give it to `AgentThemeProvider`'s `theme` when the app is dark. In it, the composer is `#1c1c1c` on black, and the send button's icon stays white on the accent.
  - **Shapes.** `shapes` holds the corners a brand changes: `composer`, `userBubble`, `card`, `banner`, `captionBand` and `menu`. Set one to square its parts or round them more. The `AgentShapes` type is exported.
  - **Caret.** `composer.caret` colors the text cursor, from `colors.systemCaret`.
- The starters of an empty conversation follow the Agent design, as cards: ([#18](https://github.com/GetStream/stream-agents-js/pull/18)) ([135f653](https://github.com/GetStream/stream-agents-js/commit/135f65375bca02ce550e8e5826b3e51be2807377))

  - **Stack.** `SuggestionsView` shows the starters under the greeting as a stack of cards, the front one with the next two peeking out beneath it. A card shows its `icon` in a tile, its `title` and its `description`, when given. Before, they were a row of chips above the composer.
  - **List.** A tap on the stack opens the list of them all over the conversation, scrolling under the composer. Each card moves from its place in the stack to its place in the list, growing to show all of itself, and closing moves them back. `SuggestionsView` takes `open` and `onOpenChange`, to close the list from outside. A lone starter is picked from the stack.
  - **Picking one.** Picking a starter moves its card above the composer as the others fade, and hands on what it asks. `AgentSessionView` puts it in the composer and raises the keyboard, to send as it is or change first, rather than asking it at once.
  - **Closing.** `TopBar` gets `suggestionsOpen` and `closeSuggestions`, for the close button the design puts in the bar's leading button. Closing stacks the starters again and takes a picked prompt that wasn't changed out of the composer.
  - **Where they show.** `MessageList` takes `suggestionsView`, shown under `EmptyView` while the conversation is empty. `AgentSessionView` no longer hands the starters to the composer's `header`.
  - **Composer focus.** `MessageComposerState.focus()` puts the cursor in the composer showing it.
  - **Theme.** `suggestions` takes the design's `background`, `border`, `title`, `description` and `iconBackground`, and styles for the `stack`, `list`, `card`, `iconTile`, `titleText` and `descriptionText`. Its `text`, `container`, `content`, `item` and `itemText` are gone.
  - **Types.** `Suggestion`, `SuggestionItem` and `suggestionCard` are exported.
- Starters, pictures and failures follow the Agent design. ([#15](https://github.com/GetStream/stream-agents-js/pull/15)) ([4680042](https://github.com/GetStream/stream-agents-js/commit/4680042a22c36506fab37e2a40ce2d690c738f6c))

  - **Starter cards.** Starters can be cards. `suggestions` takes a `Suggestion` (`{ title, description?, icon?, prompt? }`) as well as a string, and `suggestionCard` reads either kind. On the web, `SuggestionsView` shows them as a stack of cards, up to two peeking out beneath the front one, that opens into a grid of all of them under the pointer, when the keyboard reaches it, or on a first tap on a touch screen. Picking a card asks its prompt; Escape or a tap beside the grid stacks them again. The React Native view shows a card's title and asks its prompt. Breaking for a custom `SuggestionsView` slot: its `suggestions` may now hold cards as well as strings, so read each with `suggestionCard`.
  - **Pictures in the bubble.** Pictures sent with text now show inside the person's bubble, above the text. A click on a picture opens it full size in the new `AttachmentLightbox`; a modified click still opens the link.
  - **Failed tool calls.** A failed tool call says "Didn't complete", with the raw error behind "Details".
  - **Spend limits.** A session that a spend limit refused (402 `spend_limit_reached` or `system_limit_reached`) says "Usage limit reached" instead of the router's message. The new strings are `outOfCreditTitle` and `outOfCreditMessage`.
  - **Headings.** Markdown headings in replies are smaller: h1 18px, h2 and below 16px.
- A tool's approval card shows what the call will send, so nothing is allowed blind. `AIToolApproval.arguments` carries the call's arguments as the router shows them on the agent's reply (valid JSON up to 512 bytes), and a voice call's question carries its request's. `ToolApprovalCard` and `VoiceToolApprovalCard` show them as indented JSON, in full when short and folded under "What it sends" (`whatItSends`) when long. `toolArgumentsText` and `isLongToolArguments`, from `@stream-io/stream-agents/react`, format them for a card of your own. React Native's `ToolApprovalCard` and `VoiceToolApprovalCard` show them the same way, with the folded arguments opening on a press of "What it sends", and `approvalCard` gains the `argumentsToggle`, `argumentsLabel`, `argumentsPanel` and `argumentsText` theme slots. ([#13](https://github.com/GetStream/stream-agents-js/pull/13)) ([5ce7425](https://github.com/GetStream/stream-agents-js/commit/5ce7425a7d7574f706b5e04cb93e551a822aae19))
- Highlighted code and charts in replies are opt-in plugins, as in `@stream-io/stream-agents-react`, so an app bundles their libraries only when it shows them. Register `aiCodePlugin()` from `@stream-io/stream-agents-react-native/plugins/code` (needs `react-syntax-highlighter`, now an optional peer instead of a dependency) and `aiChartsPlugin()` from `/plugins/charts` (needs `@shopify/react-native-skia` and `victory-native`) with `AIMarkdownPluginsProvider`. Without them, code shows plain and a chart as its code. `AIChart` moved to `/plugins/charts`. The code plugin highlights the languages the React one documents with Prism, instead of bundling every language of highlight.js and Prism, and `aiCodePlugin({ languages })` adds more. ([#9](https://github.com/GetStream/stream-agents-js/pull/9)) ([47315a6](https://github.com/GetStream/stream-agents-js/commit/47315a63f1b430fffaafd060e6cf87ad7db9f566))

### Bug Fixes

- Links are no longer made inside inline code or code blocks, and inline code shows as written. On Android, plain code is spaced as highlighted code is, and a highlighted block's lines are no longer doubled. Bar charts fit their bars and labels to the width they have, shortening long labels. A list item's text wraps rather than running off the screen. The SDK's network source no longer replaces one the app named with `setNetworkSource`, whichever comes first, and the app letting go of its own goes back to NetInfo. ([#10](https://github.com/GetStream/stream-agents-js/pull/10)) ([fd55e81](https://github.com/GetStream/stream-agents-js/commit/fd55e81ad24ccfd77337abc8b24afeb2f5a1a75c))

### Other Changes

- - A2UI now runs on `@a2ui/web_core` 0.18 and, on the web, `@a2ui/react` 0.17. Update both peer dependencies together: `@a2ui/web_core@~0.18.0`, and `@a2ui/react@~0.17.1` for `@stream-io/stream-agents-react/a2ui`. ([#30](https://github.com/GetStream/stream-agents-js/pull/30)) ([db5ee81](https://github.com/GetStream/stream-agents-js/commit/db5ee812542cb5a2929dcf4d8ddfab463a8a6a11))
  - Accessibility and checks written with the A2UI 1.0 keys (`@accessibility`, `@checks`) work, as do the bare keys from before. The basic catalog document and its examples use the `@` keys, and `TextField` requires `value`.
  - The `regex` check uses the A2UI regex dialect: patterns run in Unicode mode, and patterns with lookbehind, backreferences, named groups or `\p{...}`, or that could backtrack catastrophically, are refused. A value longer than 4,096 characters fails the check.
  - `formatNumber`, `formatCurrency`, `pluralize` and the `numeric` check take a number written as text, as a `TextField` of numbers keeps it, so `formatNumber` of a field holding `"1500"` shows `1,500`. An empty, `null` or missing value shows no number rather than `0`, and fails `numeric`.
  - A surface whose first message carries a component that doesn't fit its schema still shows its other components.
  - On the web, what the agent says about a part with `accessibility` is announced once, on the part, instead of again on the element A2UI hosts it in. A hidden part is also left out of the tab order.
- `useStateStore` from `@stream-io/stream-agents/react` is now `@stream-io/state-store`'s own hook (1.4.1), re-exported as before. It still needs no `use-sync-external-store`, and is the same hook an app gets from `@stream-io/state-store/react-bindings`. ([#11](https://github.com/GetStream/stream-agents-js/pull/11)) ([3cba97b](https://github.com/GetStream/stream-agents-js/commit/3cba97bd8aca9a5251427e4ef51a5dc94a3b2e0c))

### Dependencies

- **@stream-io/stream-agents** upgraded to 0.9.4 ([#10](https://github.com/GetStream/stream-agents-js/pull/10)) ([#11](https://github.com/GetStream/stream-agents-js/pull/11)) ([#13](https://github.com/GetStream/stream-agents-js/pull/13)) ([#15](https://github.com/GetStream/stream-agents-js/pull/15)) ([#16](https://github.com/GetStream/stream-agents-js/pull/16)) ([#19](https://github.com/GetStream/stream-agents-js/pull/19)) ([#25](https://github.com/GetStream/stream-agents-js/pull/25)) ([#26](https://github.com/GetStream/stream-agents-js/pull/26)) ([#30](https://github.com/GetStream/stream-agents-js/pull/30))

## 0.9.3 ([compare](https://github.com/GetStream/stream-agents-js/compare/%40stream-io%2Fstream-agents-react-native%400.9.2...%40stream-io%2Fstream-agents-react-native%400.9.3)) (2026-12-10)

### ⚠ BREAKING CHANGES

- iOS: an app without Stream Video's WebRTC no longer shows "Module provider StreamAgentsCameraFrames cannot be found in the runtime" on launch in a debug build. The camera frames module is left out of such apps, so codegen no longer names it as a module provider; React Native finds it by its registered name when it is compiled in. ([#7](https://github.com/GetStream/stream-agents-js/pull/7)) ([89d9c5b](https://github.com/GetStream/stream-agents-js/commit/89d9c5baa7e8f7821877bec34432f5c32bcce989))
- `stream-chat` is no longer a peer dependency: the conversation is read through `@stream-io/stream-agents`'s own chat client. A socket the device dropped while the app was in the background is dialled again as soon as the app comes back to the foreground. ([#7](https://github.com/GetStream/stream-agents-js/pull/7)) ([89d9c5b](https://github.com/GetStream/stream-agents-js/commit/89d9c5baa7e8f7821877bec34432f5c32bcce989))

### Performance Improvements

- `use-sync-external-store` is no longer a peer dependency. `useStateStore` from `@stream-io/stream-agents/react` now runs on React's own `useSyncExternalStore` and also renders on the server. ([#6](https://github.com/GetStream/stream-agents-js/pull/6)) ([868af20](https://github.com/GetStream/stream-agents-js/commit/868af20ca0e5e29400f626cf738e403e97b7efb3))

### Dependencies

- **@stream-io/stream-agents** upgraded to 0.9.3 ([#4](https://github.com/GetStream/stream-agents-js/pull/4)) ([#6](https://github.com/GetStream/stream-agents-js/pull/6)) ([#7](https://github.com/GetStream/stream-agents-js/pull/7))

## 0.9.2

### Patch Changes

- [#3](https://github.com/GetStream/stream-agents-js/pull/3) [`f3d371d`](https://github.com/GetStream/stream-agents-js/commit/f3d371dd93a9ce2d3dfa34541754c37d6b04b94f) Thanks [@oliverlaz](https://github.com/oliverlaz)! - The README creates the client as `new StreamAgents(...)`, the core's new name for `Client`.
- Updated dependencies [[`f3d371d`](https://github.com/GetStream/stream-agents-js/commit/f3d371dd93a9ce2d3dfa34541754c37d6b04b94f)]:
  - @stream-io/stream-agents@0.9.2
