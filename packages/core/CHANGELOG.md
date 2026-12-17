# @stream-io/stream-agents

## 0.9.5 ([compare](https://github.com/GetStream/stream-agents-js/compare/%40stream-io%2Fstream-agents%400.9.4...%40stream-io%2Fstream-agents%400.9.5)) (2026-12-15)

### Features

- The composer's picked photos follow the Agent design's recovery states: ([#28](https://github.com/GetStream/stream-agents-js/pull/28)) ([0c55efc](https://github.com/GetStream/stream-agents-js/commit/0c55efcd4510d3fce67f02666374d7f6e7be074c))

  - **Loading.** A picked photo shows in the composer at once, as a placeholder with a spinner, while its bytes are read. A notice says "Sending is paused until photos finish loading." and send waits for them.
  - **Failed.** A photo that couldn't be read shows a retry badge, with "One photo could not be added." and a Retry action above the composer. Send stays blocked until it's retried or removed.
  - **Access expired.** A photo that can no longer be opened shows "Photo access expired." with "Choose again", which takes it out and opens the picker.
  - **Full.** `MessageComposer` takes `maxAttachments` (10 by default). The picker only offers the room left, and once full the menu leaves out Camera and Photos and the composer says "Remove an attachment to add another."
  - **No photo library permission.** Photos open the system picker, which needs none, so the library permission isn't asked for on iOS.
  - **Types.** `ComposerAttachment` takes a `status` (`'loading' | 'failed' | 'expired'`), and `ComposerAttachmentStatus` is exported.
  - **Core.** `MessageComposerState.addAttachments` returns the attachments it added, and `updateAttachment(id, change)` changes one in place.
- Quick prompt buttons on the starter cards, and the card deck named as in the Swift SDK: ([#29](https://github.com/GetStream/stream-agents-js/pull/29)) ([be5e237](https://github.com/GetStream/stream-agents-js/commit/be5e2375d0b4e13dbbe0d214360b0d59b166bf0c))

  - **Quick prompts.** A `Suggestion` takes an `actionTitle`, such as "Check my calendar". In the list, its card shows a button with that title, which asks the card's prompt at once without going through the composer, with the reasoning effort chosen in the composer. A tap on the rest of the card still puts the prompt in the composer. `AgentSessionView` sends it; a deck of your own takes `onSuggestionSend`. Once a card is picked, its button is gone.
  - **Screen readers.** On a card with a button, the card's text and the button are two separate stops.
  - **Breaking: `SuggestionsView` is now `SuggestionCardDeck`.** `SuggestionsViewProps` is now `SuggestionCardDeckProps`, `open` is now `isExpanded` and `onOpenChange` is now `onExpandedChange`. The component factory slot keeps its name, `SuggestionsView`.
  - **Core.** `Suggestion` takes an optional `id`, which keys its card when given.
  - **Tokens.** `buttonSecondaryBorder` and `buttonSecondaryText` are synced, and the theme's `suggestions` takes `actionBorder`, `actionTitle`, `action` and `actionTitleText`.
- Rename `AgentResponse.textStream()` to `AgentResponse.stream()`. ([#33](https://github.com/GetStream/stream-agents-js/pull/33)) ([c502ec3](https://github.com/GetStream/stream-agents-js/commit/c502ec396fffb25769eb6080bdb4b05034a468de))

## 0.9.4 ([compare](https://github.com/GetStream/stream-agents-js/compare/%40stream-io%2Fstream-agents%400.9.3...%40stream-io%2Fstream-agents%400.9.4)) (2026-12-15)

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
- A tool's approval card shows what the call will send, so nothing is allowed blind. `AIToolApproval.arguments` carries the call's arguments as the router shows them on the agent's reply (valid JSON up to 512 bytes), and a voice call's question carries its request's. `ToolApprovalCard` and `VoiceToolApprovalCard` show them as indented JSON, in full when short and folded under "What it sends" (`whatItSends`) when long. `toolArgumentsText` and `isLongToolArguments`, from `@stream-io/stream-agents/react`, format them for a card of your own. React Native's `ToolApprovalCard` and `VoiceToolApprovalCard` show them the same way, with the folded arguments opening on a press of "What it sends", and `approvalCard` gains the `argumentsToggle`, `argumentsLabel`, `argumentsPanel` and `argumentsText` theme slots. ([#13](https://github.com/GetStream/stream-agents-js/pull/13)) ([5ce7425](https://github.com/GetStream/stream-agents-js/commit/5ce7425a7d7574f706b5e04cb93e551a822aae19))
- `connection: user` on a connector in agent.yaml is now a user connection, where each user signs in with their own account. `Agent.sync()` sends it as the same session binding as a connector with no `connection`, and lists no app connections for it. Before, `user` was read as the label of an app connection. An app connection labelled `user` is now named by its id. An empty `connection` is refused with `connection must be user, or an app connection's id or label`. ([#16](https://github.com/GetStream/stream-agents-js/pull/16)) ([1904330](https://github.com/GetStream/stream-agents-js/commit/19043300a8c2de32bada43f883cbde2a990a7b7a))
- On a watched session, use `response.text()` for the full answer, `response.wait()` for the result including reasoning and interruptions, or `response.textStream()` and `response.events()` to follow a reply across tool calls without consuming `session.events()`. ([#26](https://github.com/GetStream/stream-agents-js/pull/26)) ([01b0680](https://github.com/GetStream/stream-agents-js/commit/01b068087395ebfd3ded5a35a692d56217b03aa3))

### Bug Fixes

- The chat connection is sturdier. It reads no channel history after `disconnectUser`, and drops a page that lands after it. A reconnect dials no socket once signed out while a new token was on its way, and dials only once when the app comes back meanwhile. A socket Stream Chat never accepts is given up on after ten seconds (`connectTimeoutMs`), and a request it does not answer after thirty (`requestTimeoutMs`). A socket Stream Chat refuses for good, such as with a 403, is no longer dialled again until the user signs in again, and what waited for it fails. `user.messages.deleted` is taken in, in its channel or in every one. A channel that was deleted, or that the user was removed from, is let go of and no longer read on reconnect. `channel.truncated` drops only what was written before its cutoff and shows its system message. A restored message comes back where it belongs. A page is published once, with what arrived during its read taken in. An answer that can't be read fails its request rather than emptying the channel. `setPlatformNetworkSource` names a platform's network source, which the app's own `setNetworkSource` is always read over. ([#10](https://github.com/GetStream/stream-agents-js/pull/10)) ([fd55e81](https://github.com/GetStream/stream-agents-js/commit/fd55e81ad24ccfd77337abc8b24afeb2f5a1a75c))
- `client.use({ chat })` takes a stream-chat 9 client again, as well as 10, and the `stream-chat` peer range is back to `^9.0.0 || ^10.0.2`. A conversation, older pages and rewinds read on a stream-chat 9 channel as they did before 0.9.3. ([#25](https://github.com/GetStream/stream-agents-js/pull/25)) ([1fa8a06](https://github.com/GetStream/stream-agents-js/commit/1fa8a06f6a7499fdf24912c238cb73b61fa8ec73))
- A request refused with a 403 `wrong_region` is sent once more to the region the router names. That happens when the hosted router refuses an app kept in one geography whose request came in through another. Every later request and socket of the app then goes straight to that region. Only a client on `DEFAULT_URL` moves; one set to a `region` or a `url` gets the error back. ([#19](https://github.com/GetStream/stream-agents-js/pull/19)) ([266fcf6](https://github.com/GetStream/stream-agents-js/commit/266fcf62b2d33ae3873babf7972bccef7b1c9c9e))

### Other Changes

- - A2UI now runs on `@a2ui/web_core` 0.18 and, on the web, `@a2ui/react` 0.17. Update both peer dependencies together: `@a2ui/web_core@~0.18.0`, and `@a2ui/react@~0.17.1` for `@stream-io/stream-agents-react/a2ui`. ([#30](https://github.com/GetStream/stream-agents-js/pull/30)) ([db5ee81](https://github.com/GetStream/stream-agents-js/commit/db5ee812542cb5a2929dcf4d8ddfab463a8a6a11))
  - Accessibility and checks written with the A2UI 1.0 keys (`@accessibility`, `@checks`) work, as do the bare keys from before. The basic catalog document and its examples use the `@` keys, and `TextField` requires `value`.
  - The `regex` check uses the A2UI regex dialect: patterns run in Unicode mode, and patterns with lookbehind, backreferences, named groups or `\p{...}`, or that could backtrack catastrophically, are refused. A value longer than 4,096 characters fails the check.
  - `formatNumber`, `formatCurrency`, `pluralize` and the `numeric` check take a number written as text, as a `TextField` of numbers keeps it, so `formatNumber` of a field holding `"1500"` shows `1,500`. An empty, `null` or missing value shows no number rather than `0`, and fails `numeric`.
  - A surface whose first message carries a component that doesn't fit its schema still shows its other components.
  - On the web, what the agent says about a part with `accessibility` is announced once, on the part, instead of again on the element A2UI hosts it in. A hidden part is also left out of the tab order.
- `useStateStore` from `@stream-io/stream-agents/react` is now `@stream-io/state-store`'s own hook (1.4.1), re-exported as before. It still needs no `use-sync-external-store`, and is the same hook an app gets from `@stream-io/state-store/react-bindings`. ([#11](https://github.com/GetStream/stream-agents-js/pull/11)) ([3cba97b](https://github.com/GetStream/stream-agents-js/commit/3cba97bd8aca9a5251427e4ef51a5dc94a3b2e0c))

## 0.9.3 ([compare](https://github.com/GetStream/stream-agents-js/compare/%40stream-io%2Fstream-agents%400.9.2...%40stream-io%2Fstream-agents%400.9.3)) (2026-12-10)

### ⚠ BREAKING CHANGES

- A call, microphone or camera failure that is rejected with a plain object, as React Native's WebRTC does when the camera can't start, now keeps that object's `message` in `voice.state.failure` instead of showing "[object Object]". ([#7](https://github.com/GetStream/stream-agents-js/pull/7)) ([89d9c5b](https://github.com/GetStream/stream-agents-js/commit/89d9c5baa7e8f7821877bec34432f5c32bcce989))
- `session.chat()`, `AgentChat` and `AgentSessionState` read Stream Chat through a small client of the package's own, so an app no longer needs `stream-chat`, nor to import `@stream-io/stream-agents/chat` for its side effect. The client keeps its socket up (pings, a fresh token when one expires, redialling with backoff, at once when the network or the app comes back) and reads each channel on screen again after a reconnect. `session.chat()` hands out its `ChatChannel`, typed with `ChatChannel`, `ChatChannelState` and `ChatMessage`. ([#7](https://github.com/GetStream/stream-agents-js/pull/7)) ([89d9c5b](https://github.com/GetStream/stream-agents-js/commit/89d9c5baa7e8f7821877bec34432f5c32bcce989))

  An app that shows Stream Chat itself keeps handing its `StreamChat` to `client.use({ chat })`, so there is one socket. Breaking: that client has to be stream-chat 10; stream-chat 9 is no longer supported, and the `stream-chat` peer range is now `^10.0.2`.

  `NetworkSource` takes an optional `subscribeForeground`, for a runtime that can say when the app comes back to the foreground.

### Performance Improvements

- `use-sync-external-store` is no longer a peer dependency. `useStateStore` from `@stream-io/stream-agents/react` now runs on React's own `useSyncExternalStore` and also renders on the server. ([#6](https://github.com/GetStream/stream-agents-js/pull/6)) ([868af20](https://github.com/GetStream/stream-agents-js/commit/868af20ca0e5e29400f626cf738e403e97b7efb3))

### Other Changes

- A shorter README: install, a server and a browser quick start, the entry points, and links to the Stream Agents docs for everything else. ([#4](https://github.com/GetStream/stream-agents-js/pull/4)) ([77b4675](https://github.com/GetStream/stream-agents-js/commit/77b4675814dd3e61a88e63f98b46b8a6cdac5368))

## 0.9.2

### Patch Changes

- [#3](https://github.com/GetStream/stream-agents-js/pull/3) [`f3d371d`](https://github.com/GetStream/stream-agents-js/commit/f3d371dd93a9ce2d3dfa34541754c37d6b04b94f) Thanks [@oliverlaz](https://github.com/oliverlaz)! - Rename `Client` to `StreamAgents` and `ClientOptions` to `StreamAgentsOptions`, in line with the other Stream Agents SDKs. Replace `new Client(...)` with `new StreamAgents(...)`; nothing else changes.
