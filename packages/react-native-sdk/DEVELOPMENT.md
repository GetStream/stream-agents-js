# Working on the React Native SDK

How the package is built, tested and released, and what it depends on. Using it is in the [README](README.md).

## Native modules

The package has six native parts:

| Name                      | Kind                              | What it does                                                                                                  |
| ------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `StreamAgentsAgent`       | Turbo module, iOS and Android     | The install id (`AIClientIdentity`), kept on the device, and the system sign-in browser (`authSessionSignIn`) |
| `StreamAgentsPhotos`      | Turbo module, iOS and Android     | Shrinks the photos picked in the composer to JPEGs of at most 1280 pixels a side before they are sent         |
| `StreamAgentsAudio`       | Turbo module, iOS and Android     | The audio session of a voice call on `./voice`: speaker routing, device details; compiled in only with WebRTC |
| `StreamAgentsDictation`   | Turbo module, iOS and Android     | Speech recognition for the composer's microphone, with the audio level                                        |
| `StreamAgentsPerfText`    | Fabric component, Android         | Draws a code block's highlighted text in one native view, as fast as it streams                               |
| `StreamAgentsShimmerView` | Fabric component, iOS and Android | The sweep over a label that is still working, such as "Thinking…" or a running tool call                      |

Codegen names the library `StreamAgentsSpec`; the Android package is
`io.getstream.agents.reactnative`, the iOS pod `stream-agents-react-native`.

## Names on iOS and Android

The names follow iOS, as `@stream-io/stream-agents-react`'s do. The last column is what
stream-chat-react-native's AI components called each view, for an app moving over; "none" means
there is no public view of that name.

| Here                                                           | iOS (`StreamAgentsUI`, `StreamAgentsVoice`) | Android (`ui`, `voice`)                  | stream-chat-react-native              |
| -------------------------------------------------------------- | ------------------------------------------- | ---------------------------------------- | ------------------------------------- |
| `AgentSessionView`                                             | `AgentSessionView`                          | `AgentSessionScreen`                     | none                                  |
| `AgentSessionComponentFactory`                                 | `AgentSessionComponentFactory`              | `SessionComponentFactory`                | `AIConversation`'s props              |
| `MessageList`, `MessageListActions`                            | the same                                    | `MessageList`                            | `AIConversation`                      |
| `UserMessageItem`                                              | `UserMessageItem`                           | `UserMessage` slot                       | `AIUserMessage`                       |
| `AssistantMessageItem`, `AIMessagePartView`                    | `AssistantMessageItem`, `AIMessagePartView` | `AssistantMessage` slot, `AIMessageItem` | `AIAssistantMessage`, `AIMessagePart` |
| `UnsupportedPartView`                                          | `UnsupportedPartView`                       | none                                     | inside `AIMessagePart`                |
| `StreamingMessageView`                                         | `StreamingMessageView`                      | none                                     | `StreamingMessageView`                |
| `StreamingReasoningView`, `AIThinkingView`                     | `StreamingReasoningView`, `AIThinkingView`  | none                                     | `AIReasoning`, `AIThinking`           |
| `AITypingIndicatorView`                                        | `AITypingIndicatorView`                     | none                                     | `AITypingIndicatorView`               |
| `AIReplyActionsView`                                           | `AIReplyActionsView`                        | `ReplyActions` slot                      | `AIReplyActions`                      |
| `AIBranchSwitcher`                                             | `AIBranchSwitcher`                          | none                                     | `AIBranchSwitcher`                    |
| `AIMessageAttachmentView`                                      | `AIMessageAttachmentView`                   | `Attachment` slot                        | `AIMessageAttachment`                 |
| `AIToolCallView`, `ToolCallsPanel`                             | `AIToolCallView`, `ToolCallsPanel`          | `ToolCallsPanel`                         | `AIToolCall`                          |
| `ToolApprovalCard`                                             | `ToolApprovalCard`                          | `ToolApprovalCard`                       | `AIToolApproval`                      |
| `ToolAuthorizationCard`                                        | `ToolAuthorizationCard`                     | `ToolAuthorizationCard`                  | `AIToolAuthorization`                 |
| `SourcesRow`                                                   | `SourcesRow`                                | none                                     | none                                  |
| `authSessionSignIn`                                            | `AIWebAuthentication.signIn`                | none                                     | `createAuthSessionAuthorizer`         |
| `SessionErrorState`, `ConnectionFailedBanner`, `OfflineBanner` | the same                                    | the same                                 | none                                  |
| `SuggestionsView`                                              | `SuggestionsView`                           | `Suggestions`                            | `AISuggestions`                       |
| `MessageComposer`                                              | `MessageComposer`                           | `MessageComposer`                        | `ComposerView`                        |
| `MessageComposerState`                                         | `MessageComposerState`                      | none                                     | the composer store                    |
| `SpeechToTextButton`                                           | `SpeechToTextButton`                        | none                                     | `SpeechToTextButton`                  |
| `AIMarkdown`, `AIChart`                                        | none                                        | none                                     | `Markdown`                            |
| `AIUIHost`, `AIUIView` and the other `AIUI*`                   | the same                                    | none                                     | the same                              |
| `AgentThemeProvider`, `useAgentTheme`, `AgentTheme`            | `AIAppearance`                              | `AgentTheme`                             | `StreamTheme`, `useTheme`, `Theme`    |
| `VoiceGlow`, `VoiceWave`                                       | `AIVoiceGlowView`, `AIVoiceWaveView`        | `VoiceGlow`, `VoiceWave`                 | `VoiceGlow`, `VoiceWave`              |

## Dependencies

Five runtime dependencies, each for something the views draw that React Native has no API for:

| Package                    | Range (locked)     | Licence | Why                                                                                         |
| -------------------------- | ------------------ | ------- | ------------------------------------------------------------------------------------------- |
| `@legendapp/list`          | `^3.9.2` (3.9.2)   | MIT     | The message list: virtualised, with keyboard-aware scrolling and rows that keep their place |
| `@stream-io/state-store`   | `^1.4.1` (1.4.1)   | MIT     | The dictation store (`dictationStore`), as the core's stores are                            |
| `simple-markdown`          | `^0.7.3` (0.7.3)   | MIT     | A reply is Markdown; it parses it into native views                                         |
| `linkifyjs`                | `^4.4.0` (4.4.0)   | MIT     | Finds the web and email addresses a reply writes without a link                             |
| `react-syntax-highlighter` | `^16.1.0` (16.1.2) | MIT     | Highlights code blocks, one language at a time                                              |

Peers: `react` 19, `react-native` 0.80 or newer, `@stream-io/stream-agents`, `stream-chat` 9 or 10
(the conversation is kept in a Stream Chat channel), `use-sync-external-store` (which
`@stream-io/stream-agents/react` reads stores with), `react-native-reanimated`,
`react-native-gesture-handler`, `react-native-keyboard-controller`,
`react-native-safe-area-context` and `react-native-svg`. Optional peers, each needed only for
what it does: `@stream-io/react-native-webrtc-audio-only` or the full `@stream-io/react-native-webrtc`
for `/voice`'s call (one of them, never both; `src/voice/webrtc.ts` resolves whichever is installed);
`@react-native-community/netinfo` for the network, which the sessions and the call follow;
`@shopify/react-native-skia` for `/voice`, and with `victory-native` for charts
(without them a chart shows as its code); `@a2ui/web_core` for `/a2ui`; `expo-image-picker` or
`react-native-image-picker` for the composer's photos, and `expo-document-picker` or
`@react-native-documents/picker` for its files (without either it offers none);
`expo-clipboard` or `@react-native-clipboard/clipboard` for copying a reply (without either it
offers no copy); `expo-video` or `react-native-video` for video, played in place in a person's
message and in a reply's UI, and `expo-audio` or `react-native-video` for audio in a reply's UI
(without them each is a file or a link that opens where the device plays it); `expo` for the config
plugin.

## Working on this package

It is part of the repository's Yarn workspace. Metro and Jest read its TypeScript source: the
build writes only the declarations, for an app's type checker. The core (`packages/core`) is read two
ways: Jest and the typecheck read its source, an app's Metro reads its build, so a change there
reaches the sample apps after `yarn build` in `packages/core`. CI bundles the sample app with Metro and
Hermes to catch what only the build shows.

```bash
yarn install                 # at the repository root
cd packages/react-native-sdk
yarn typecheck
yarn test                    # Jest with @react-native/jest-preset and React Native Testing Library
yarn build                   # dist/: the declarations
```

### Design tokens

The theme's colors and the views' sizes come from the design-system-tokens repository's React Native
build, in `src/tokens/StreamTokens.{ios,android}.ts`, with `StreamTokens.ts` for anything else. They are
written by a script, never by hand, and hold only the tokens the views read. To bring in a change from
the design system, or a token a view starts to read (add its name to `COLORS` or `PRIMITIVES` in
`scripts/sync-tokens.mjs` first):

```bash
yarn sync-tokens             # from ../design-system-tokens beside this repository
yarn sync-tokens <path>      # or from another checkout's build/reactnative
```

### What lives in the core

What the web and React Native views share, and draw differently, is the core's, in
`packages/core/src/react/` (the `@stream-io/stream-agents/react` entry) and `packages/core/src/react/a2ui/`
(`@stream-io/stream-agents/react/a2ui`): the rows of a conversation and what its list offers,
streaming text and reasoning, tool calls and sign-ins, the generated UI's host, the composer's
state and send, voice presence, the strings both platforms show, and the A2UI runtime. This
package keeps the markup, the styling and the native glue (dictation, sign-in, the keyboard, the list's scrolling, Reanimated), and re-exports what it takes from the core
through `src/shared/<area>.ts`, so an app's imports name only this package. A change both platforms
should have goes in the core, with its test in `packages/core/tests/`; this package's tests cover how it
draws.

Nothing here builds the native code: an app does, with `pod install` and Gradle, or an Expo
development build. The Android unit tests, in `android/src/test`, run from such an app's `android`
folder too, and CI doesn't run them:

```bash
./gradlew :stream-io_stream-agents-react-native:testDebugUnitTest
```

### Releasing

Releases are cut with [Changesets](https://github.com/changesets/changesets): every pull request
that changes this package adds a changeset (`yarn changeset` at the repository root), and the
**Release** workflow (`release.yml`), run by hand from `main`, versions, publishes and tags the
packages that have pending changesets. The package is released only as 0.x.y: a breaking change is a
`minor`, everything else a `patch`. The peer dependency on the core is an exact version, so
Changesets releases this package with every core release. Tags are `@stream-io/stream-agents-react-native@<version>`. The Release
workflow builds `dist/` after the versions are set (`yarn build:libs`, the core first), then publishes. See
[CONTRIBUTING.md](../../CONTRIBUTING.md) for the details.
The podspec names that tag as its source.
