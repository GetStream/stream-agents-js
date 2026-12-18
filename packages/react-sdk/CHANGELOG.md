# @stream-io/stream-agents-react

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
