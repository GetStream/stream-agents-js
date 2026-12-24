# Working on the React SDK

How the package is built, tested and released, and what it depends on. Using it is in the [README](README.md).

## Names on iOS and Android

The names follow iOS. The last column is what stream-chat-react's AI components called each
view, for an app moving over; "none" means there is no public view of that name.

| Here                                                                        | iOS (`StreamAgentsUI`, `StreamAgentsVoice`)      | Android (`ui`, `voice`)                  | stream-chat-react                                  |
| --------------------------------------------------------------------------- | ------------------------------------------------ | ---------------------------------------- | -------------------------------------------------- |
| `AgentSessionView`                                                          | `AgentSessionView`                               | `AgentSessionScreen`                     | `AIConversation`                                   |
| `AgentSessionComponentFactory`                                              | `AgentSessionComponentFactory`                   | `AgentSessionComponentFactory`           | its `components` prop                              |
| `MessageList`, `MessageListActions`                                         | the same                                         | `MessageList`                            | inside `AIConversation`                            |
| `UserMessageItem`                                                           | `UserMessageItem`                                | `UserMessage` slot                       | `AIUserMessage`                                    |
| `AssistantMessageItem`, `AIMessagePartView`                                 | `AssistantMessageItem`, `AIMessagePartView`      | `AssistantMessage` slot, `AIMessageItem` | `AIAssistantMessage`, `AIMessagePart`              |
| `StreamingMessageView`                                                      | `StreamingMessageView`                           | none                                     | `StreamingMessage`                                 |
| `StreamingReasoningView`, `AIThinkingView`                                  | `StreamingReasoningView`, `AIThinkingView`       | none                                     | `AIReasoning`, `AIThinking`                        |
| `AITypingIndicatorView`                                                     | `AITypingIndicatorView`                          | none                                     | `AITypingIndicator`                                |
| `AIReplyActionsView`                                                        | `AIReplyActionsView`                             | `ReplyActions` slot                      | `AIReplyActions`                                   |
| `AIMessageAttachmentView`                                                   | `AIMessageAttachmentView`                        | `Attachment` slot                        | `AIMessageAttachment`                              |
| `AIToolCallView`, `ToolCallsPanel`                                          | `AIToolCallView`, `ToolCallsPanel`               | `ToolCallsPanel`                         | `AIToolCall`                                       |
| `ToolApprovalCard`                                                          | `ToolApprovalCard`                               | `ToolApprovalCard`                       | `AIToolApprovalCard`                               |
| `ToolAuthorizationCard`                                                     | `ToolAuthorizationCard`                          | `ToolAuthorizationCard`                  | `AIToolAuthorizationCard`                          |
| `SourcesRow`                                                                | `SourcesRow`                                     | none                                     | inside `AIMessageParts`                            |
| `popupSignIn`, `completeConnectorSignIn`                                    | `AIWebAuthentication.signIn`                     | none                                     | `createPopupAuthorizer`, `completeConnectorSignIn` |
| `SessionErrorState`, `ConnectionFailedBanner`, `OfflineBanner`              | the same                                         | the same                                 | none                                               |
| `AgentHistoryView`                                                          | none                                             | none                                     | none                                               |
| `AgentHistoryLayout`, `AgentHistoryToggle`, `useAgentHistoryLayout`         | none                                             | none                                     | none                                               |
| `SuggestionCardDeck`                                                        | `SuggestionCardDeck`                             | `Suggestions`                            | `AISuggestions`                                    |
| `MessageComposer`, `MessageComposerInputView`                               | the same                                         | `MessageComposer`                        | `AIMessageComposer`                                |
| `MessageComposerState`                                                      | `MessageComposerState`                           | none                                     | `createAIMessageComposerStore`                     |
| `MessageComposerPickerView`, `ChatOptionsList`                              | `MessageComposerPickerViewOptions`, `ChatOption` | none                                     | `ChatOptions`, `ChatOptionsList`                   |
| `SelectedAttachmentsRow`                                                    | none                                             | none                                     | `AttachmentPreview`                                |
| `SpeechToTextButton`, `useDictation`                                        | `SpeechToTextButton`                             | none                                     | `useSpeechToText`                                  |
| `AIMarkdown`, `AIMarkdownPluginsProvider`, `AIChart` (`/plugins/charts`)    | none                                             | none                                     | `AIMarkdown`                                       |
| `AIMarkdownImageUrlProvider`                                                | `aiMarkdownImageLoading`                         | none                                     | none                                               |
| `AIUIHost`, `AIUIView` and the other `AIUI*`                                | the same                                         | none                                     | the same                                           |
| `VoiceView`, `VoiceViewFactory`                                             | `VoiceView`, `VoiceViewFactory`                  | `VoiceScreen`, `VoiceComponentFactory`   | none                                               |
| `VoiceIndicator`, `VoiceCaptions`, `VoiceControls`, `VoiceToolApprovalCard` | the same                                         | the same                                 | none                                               |
| `VoiceGlow`, `VoiceWave`                                                    | `VoiceGlow`, `VoiceWave`                         | `VoiceGlow`, `VoiceWave`                 | `VoiceGlow`, `VoiceWave`                           |

## Dependencies

Two runtime dependencies, for what the views draw that the browser has no API for:

| Package                            | Range (locked)     | Maintainer | Licence | Size, minified and gzipped                                                        | Why                                                                                                                                        |
| ---------------------------------- | ------------------ | ---------- | ------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `marked`                           | `^18.4.0` (18.4.1) | markedjs   | MIT     | 17 kB                                                                             | A reply is Markdown, GitHub's flavor. Only its lexer is used: the tokens are drawn as React elements, never as its unsanitized HTML output |
| `decode-named-character-reference` | `^1.3.0` (1.3.0)   | wooorm     | MIT     | under 1 kB in a browser, which decodes with the DOM; its entity table on a server | The character an HTML entity such as `&mdash;` stands for, which the lexer leaves as written                                               |

Sizes are of what the package imports, bundled with React left out.

### Plugins

Charts and highlighted code are plugins, each an entry of its own under `src/plugins/<plugin>/`
over an optional peer, so an app installs a library only for what it opts into with
`AIMarkdownPluginsProvider`:

| Entry             | Peer                              | Size, minified and gzipped                                                                             | Draws                                                                    |
| ----------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| `/plugins/charts` | `chart.js`                        | 69 kB, the chart types it uses                                                                         | A Chart.js config in a `chartjs` or `json` block, as a chart (`AIChart`) |
| `/plugins/code`   | `prism-react-renderer`, `prismjs` | 26 kB, with its languages; each `prismjs` grammar its own chunk, loaded the first time a reply uses it | A fenced block in a language, highlighted, with numbered lines           |

A plugin's library loads only once a reply shows what it draws. A plugin reaches the SDK only
through `../../index.js`, and nothing outside its folder imports it: ESLint
(`no-restricted-imports`) and `tests/optionalPeers.test.ts` hold both. A new plugin is a folder
with an `index.ts`, an `exports` entry `./plugins/<plugin>`, its library as an optional peer, and
a line in `PLUGIN_PEERS` and `pluginPeers` (`eslint.config.mjs`).

A link or an image a reply names opens only when it is `http`, `https` (a link also `mailto`, `irc`,
`ircs` or `xmpp`) or, for an attachment, `blob` or an image, audio or video `data:` URL: that check is the package's
own, with no sanitiser dependency. An image in a reply's Markdown loads only when `AIMarkdownImageUrlProvider` allows it (see the
[README](README.md)).

Peers: `react` and `react-dom` 18 or newer, `@stream-io/stream-agents` and `stream-chat` 9 or 10
(the conversation is kept in a Stream Chat channel). Optional peers, each needed only by its
entry: `chart.js` for `/plugins/charts`; `prism-react-renderer` and `prismjs` for `/plugins/code`; `@stream-io/video-client` for `/voice`; `@openuidev/react-lang`, `@openuidev/react-ui`
and `zod` 4.2 or newer for `/openui`, with `zustand`, a peer of `@openuidev/react-ui`; `@a2ui/web_core` and
`@a2ui/react` for `/a2ui`.

## Working on this package

It is part of the repository's Yarn workspace, and builds against `packages/core/dist`:

```bash
yarn install                 # at the repository root
yarn build:libs              # build @stream-io/stream-agents, then this package
cd packages/react-sdk
yarn typecheck
yarn test                    # vitest and happy-dom
yarn build                   # dist/: one module per source file, the types, and styles.css
```

### What lives in the core

What the web and React Native views share, and draw differently, is the core's, in
`packages/core/src/react/` (the `@stream-io/stream-agents/react` entry) and `packages/core/src/react/a2ui/`
(`@stream-io/stream-agents/react/a2ui`): the rows of a conversation and what its list offers,
streaming text and reasoning, tool calls and sign-ins, the generated UI's host, the composer's
state and send, voice presence, the strings both platforms show, and the A2UI runtime. This
package keeps the markup, the styling and the DOM glue (the speech recogniser, popups, the clipboard, scroll), and re-exports what it takes from the core
through `src/shared/<area>.ts`, so an app's imports name only this package. A change both platforms
should have goes in the core, with its test in `packages/core/tests/`; this package's tests cover how it
draws.

The stylesheet is `src/styles/*.css`, joined in name order into `dist/styles.css`.
`00-tokens.css` and `10-components.css` were converted once from stream-chat-react 15.1.0's and
are edited by hand from here on. A test checks that every custom property the stylesheet reads
is defined, but those the voice views set as they animate.

### Releasing

Releases are cut with [Changesets](https://github.com/changesets/changesets): every pull request
that changes this package adds a changeset (`yarn changeset` at the repository root), and the
**Release** workflow (`release.yml`), run by hand from `main`, versions, publishes and tags the
packages that have pending changesets. The package is released only as 0.x.y: a breaking change is a
`minor`, everything else a `patch`. When the core's version leaves this package's peer range,
Changesets releases this package too. Tags are `@stream-io/stream-agents-react@<version>`. The Release
workflow builds `dist/` after the versions are set (`yarn build:libs`, the core first), then publishes. See
[CONTRIBUTING.md](../../CONTRIBUTING.md) for the details.
