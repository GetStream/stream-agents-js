# Translations: from `AgentStringsProvider` to `@stream-io/i18n`

The views no longer read their words from a strings object. They call `t()` from
[`@stream-io/i18n`](https://github.com/GetStream/js-toolkit/tree/main/packages/i18n), the translation
runtime Stream's Chat and Video SDKs use, and an app hands its languages to one
`AgentTranslationProvider`:

```tsx
import { AgentTranslationProvider } from '@stream-io/stream-agents-react'; // or -react-native

<AgentTranslationProvider
  language="de"
  translations={{
    de: {
      'composer.send.accessibilityLabel': 'Senden',
      'reasoning.thoughtFor.label': 'Nachgedacht für {{ duration }}',
      'composer.photos.attached.accessibilityLabel_one':
        '{{ count }} Foto angehängt',
      'composer.photos.attached.accessibilityLabel_other':
        '{{ count }} Fotos angehängt',
    },
  }}
>
  <AgentSessionView state={state} />
</AgentTranslationProvider>;
```

- A dictionary is plain JSON: a value that took arguments is now copy with `{{ name }}`
  placeholders, and a count is a plural key with `_one` / `_other` (and `_few`, `_many`, `_zero`
  where a language needs them).
- A partial dictionary is safe: a key it leaves out renders its English.
- `language` can change at any time, and the views follow it. Durations, file sizes and lists
  are formatted in that language too.
- The views render English without a provider.
- `yarn workspace @stream-io/stream-agents-react run i18n:export` (and the React Native
  package's) writes every key with its English as `en.json`, for a translation service.
- Type a dictionary with `TranslationDictionary` to have a typo or a removed key fail to compile,
  or with `LooseTranslationDictionary` when it also carries the app's own keys.
- React Native: Hermes ships partial `Intl.PluralRules` data. Import `intl-pluralrules` before the
  provider mounts for plurals in languages other than English.
- React Native: without a provider, durations are still formatted in the device's locale. Under
  `AgentTranslationProvider` they follow its `language`, so pass the device's language to keep
  that.
- The helpers shared by both views take `t` in place of a strings object:
  `thinkHarderChatOption(t)`, `phaseLabel(phase, t, language)`, `voiceStateLabel(state, t)`,
  `troubleText(context, t)`, `troubleOf(error, t)`, `toolCallDetail(call, t)`,
  `toolAuthorizationOutcome(authorization, t)`, `sessionFailureText(failure, t)`,
  `reasoningTitle(t, …)`, `useReasoningState(props, t, language)` and
  `attachmentDisplayName(attachment, t, url)`.

`AgentStringsProvider`, `useAgentStrings`, `defaultAgentStrings`, `AgentStrings`,
`coreAgentStrings` and `CoreAgentStrings` are gone. `useAgentTranslation()` gives a view of the
app's own the same `t`.

## Old name → key

A value written as a function before is now copy with placeholders, named in the table.

| Old name                        | Key                                                                                     | English                                                                                                        |
| ------------------------------- | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `emptyStateTitle`               | `session.emptyState.title`                                                              | How can I help?                                                                                                |
| `emptyStateMessage`             | `session.emptyState.description`                                                        | Ask anything to start the conversation.                                                                        |
| `connecting`                    | `session.connecting.label`                                                              | Connecting…                                                                                                    |
| `connectionFailedTitle`         | `session.connectionFailed.title`                                                        | Couldn't connect                                                                                               |
| `offlineTitle`                  | `session.offline.title`                                                                 | You're offline                                                                                                 |
| `offlineMessage`                | `session.offline.description`                                                           | Check your connection and try again.                                                                           |
| `outOfCreditTitle`              | `session.outOfCredit.title`                                                             | Usage limit reached                                                                                            |
| `outOfCreditMessage`            | `session.outOfCredit.description`                                                       | This app has used all the agent time it's allowed for now. Try again later.                                    |
| `offlineBanner`                 | `session.offlineBanner.text`                                                            | You're offline. Messages will send when you're back.                                                           |
| `retry`                         | `common.retry.label`                                                                    | Retry                                                                                                          |
| `dismiss`                       | `common.dismiss.label`                                                                  | Dismiss                                                                                                        |
| `loadingOlderMessages`          | `session.messageList.loadingOlder.accessibilityLabel`                                   | Loading older messages                                                                                         |
| `scrollToLatest`                | `session.messageList.scrollToLatest.accessibilityLabel`                                 | Scroll to latest                                                                                               |
| `suggestions`                   | `composer.suggestions.label`                                                            | Suggestions                                                                                                    |
| `showAllSuggestions`            | `composer.suggestions.showAll.description`                                              | Shows all the suggestions                                                                                      |
| `composerPlaceholder`           | `composer.input.placeholder`                                                            | Ask anything                                                                                                   |
| `composerInput`                 | `composer.input.accessibilityLabel`                                                     | Message                                                                                                        |
| `send`                          | `composer.send.accessibilityLabel`; the question card's button: `question.submit.label` | Send                                                                                                           |
| `stopGenerating`                | `composer.stop.accessibilityLabel`                                                      | Stop                                                                                                           |
| `addAttachments`                | `composer.addAttachments.accessibilityLabel`                                            | Add attachments                                                                                                |
| `photos`                        | `composer.photos.label`                                                                 | Photos                                                                                                         |
| `camera`                        | `composer.camera.label`                                                                 | Camera                                                                                                         |
| `agentActions`                  | `composer.agentActions.accessibilityLabel`                                              | Agent actions                                                                                                  |
| `startVoice`                    | `composer.startVoice.accessibilityLabel`                                                | Start voice mode                                                                                               |
| `removeAttachment(name)`        | `composer.attachment.remove.accessibilityLabel`                                         | Remove {{ name }}                                                                                              |
| `attachmentRemoved(name)`       | `composer.attachment.removed.accessibilityLabel`                                        | {{ name }} removed                                                                                             |
| `unknownFileName`               | `composer.attachment.unknownFileName.label`                                             | Unknown file name                                                                                              |
| `attachmentLimitReached`        | `composer.attachments.limitReached.error`                                               | Remove an attachment to add another.                                                                           |
| `attachmentsLeftOut(max)`       | `composer.attachments.leftOut.error` (plural, `count`)                                  | Only one photo can go with a message. / Only {{ count }} photos can go with a message. The rest were left out. |
| `photosAttached(count)`         | `composer.photos.attached.accessibilityLabel` (plural)                                  | {{ count }} photo attached / {{ count }} photos attached                                                       |
| `photosFailed(count)`           | `composer.photos.failed.error` (plural)                                                 | One photo could not be added. / {{ count }} photos could not be added.                                         |
| `photosLoading`                 | `composer.photos.loading.error`                                                         | Sending is paused until photos finish loading.                                                                 |
| `photoAccessExpired`            | `composer.photos.accessExpired.error`                                                   | Photo access expired.                                                                                          |
| `chooseAgain`                   | `composer.photos.chooseAgain.label`                                                     | Choose again                                                                                                   |
| `photoLabel(position, count)`   | `composer.photo.accessibilityLabel`                                                     | Photo {{ position }} of {{ total }}                                                                            |
| `photoLoadingLabel(p, count)`   | `composer.photo.loading.accessibilityLabel`                                             | Loading photo {{ position }} of {{ total }}                                                                    |
| `photoFailedLabel(p, count)`    | `composer.photo.failed.accessibilityLabel`                                              | Photo {{ position }} of {{ total }} failed to load                                                             |
| `removePhoto(p, count)`         | `composer.photo.remove.accessibilityLabel`                                              | Remove photo {{ position }} of {{ total }}                                                                     |
| `startDictation`                | `composer.dictation.start.accessibilityLabel`                                           | Start dictation                                                                                                |
| `stopDictation`                 | `composer.dictation.stop.accessibilityLabel`                                            | Stop dictation                                                                                                 |
| `cancelDictation`               | `composer.dictation.cancel.accessibilityLabel`                                          | Cancel dictation                                                                                               |
| `transcribing`                  | `composer.dictation.transcribing.label`                                                 | Transcribing…                                                                                                  |
| `dictationLevel`                | `composer.dictation.level.accessibilityLabel`                                           | Microphone level                                                                                               |
| `speechRecognitionDenied` (web) | `composer.dictation.deniedBrowser.error`                                                | Speech recognition isn't allowed. Check the browser's permissions.                                             |
| `speechRecognitionDenied` (RN)  | `composer.dictation.deniedSettings.error`                                               | Dictation isn't allowed. Allow the microphone and speech recognition in Settings.                              |
| `recognizerUnavailable`         | `composer.dictation.unavailable.error`                                                  | Speech recognition isn't available in this browser.                                                            |
| `chatOptions`                   | `composer.chatOptions.accessibilityLabel`                                               | Chat options                                                                                                   |
| `removeChatOption(title)`       | `composer.chatOptions.remove.accessibilityLabel`                                        | Remove {{ title }}                                                                                             |
| `thinkHarder`                   | `composer.chatOptions.thinkHarder.title`                                                | Think harder                                                                                                   |
| `thinkHarderDescription`        | `composer.chatOptions.thinkHarder.description`                                          | Takes longer, for a more thorough answer.                                                                      |
| `editing`                       | `composer.editing.label`                                                                | Editing                                                                                                        |
| `cancelEditing`                 | `composer.editing.cancel.accessibilityLabel`                                            | Cancel editing                                                                                                 |
| `image`                         | `message.attachment.image.label`                                                        | Image                                                                                                          |
| `file`                          | `message.attachment.file.label`                                                         | File                                                                                                           |
| `openOriginal`                  | `message.attachment.openOriginal.label`                                                 | Open original                                                                                                  |
| `copy`                          | `common.copy.label`                                                                     | Copy                                                                                                           |
| `copied`                        | `common.copied.label`                                                                   | Copied                                                                                                         |
| `share`                         | `common.share.label`                                                                    | Share                                                                                                          |
| `edit`                          | `common.edit.label`                                                                     | Edit                                                                                                           |
| `cancel`                        | `common.cancel.label`                                                                   | Cancel                                                                                                         |
| `save`                          | `common.save.label`                                                                     | Save                                                                                                           |
| `search`                        | `common.search.label`                                                                   | Search                                                                                                         |
| `close`                         | `common.close.label`                                                                    | Close                                                                                                          |
| `tryAgain`                      | `common.tryAgain.label`                                                                 | Try again                                                                                                      |
| `play`                          | `common.play.label`                                                                     | Play                                                                                                           |
| `pause`                         | `common.pause.label`                                                                    | Pause                                                                                                          |
| `regenerate`                    | `message.actions.regenerate.label`                                                      | Regenerate                                                                                                     |
| `ratePositive`                  | `message.actions.ratePositive.label`                                                    | Good response                                                                                                  |
| `rateNegative`                  | `message.actions.rateNegative.label`                                                    | Bad response                                                                                                   |
| `replyActions`                  | `message.actions.accessibilityLabel`                                                    | Reply actions                                                                                                  |
| `editMessage`                   | `message.edit.accessibilityLabel`                                                       | Edit message                                                                                                   |
| `previousVersion`               | `message.branchSwitcher.previous.accessibilityLabel`                                    | Previous version                                                                                               |
| `nextVersion`                   | `message.branchSwitcher.next.accessibilityLabel`                                        | Next version                                                                                                   |
| `versionOf(index, count)`       | `message.branchSwitcher.versionOf.accessibilityLabel`                                   | Version {{ index }} of {{ total }}                                                                             |
| `sources`                       | `message.sources.label`                                                                 | Sources                                                                                                        |
| `unsupportedStep`               | `message.unsupportedStep.text`                                                          | A step this app version can't show                                                                             |
| `imageLink(description)`        | `message.markdown.imageLink.accessibilityLabel`                                         | Image: {{ description }}                                                                                       |
| `footnotes`                     | `message.markdown.footnotes.label`                                                      | Footnotes                                                                                                      |
| `footnoteBack(label)`           | `message.markdown.footnoteBack.accessibilityLabel`                                      | Back to reference {{ label }}                                                                                  |
| `chart(series)`                 | `chart.accessibilityLabel` / `chart.withSeries.accessibilityLabel`                      | Chart / Chart: {{ series }}                                                                                    |
| `chartLoading`                  | `chart.loading.label`                                                                   | Loading chart…                                                                                                 |
| `thinking`                      | `reasoning.thinking.label`                                                              | Thinking…                                                                                                      |
| `thinkingFor(duration)`         | `reasoning.thinkingFor.label`                                                           | Thinking… {{ duration }}                                                                                       |
| `thought`                       | `reasoning.thought.label`                                                               | Thought                                                                                                        |
| `thoughtFor(duration)`          | `reasoning.thoughtFor.label`                                                            | Thought for {{ duration }}                                                                                     |
| `thoughtProcess`                | `reasoning.thoughtProcess.label`                                                        | Thought process                                                                                                |
| `toolCallAwaitingApproval`      | `toolCall.status.awaitingApproval.label`                                                | Waiting for approval                                                                                           |
| `toolCallAwaitingAuthorization` | `toolCall.status.awaitingAuthorization.label`                                           | Waiting for you to sign in                                                                                     |
| `toolCallFailed`                | `toolCall.status.failed.label`                                                          | Didn't complete                                                                                                |
| `toolCallCancelled`             | `toolCall.status.cancelled.label`                                                       | Cancelled                                                                                                      |
| `toolCallDeclined`              | `toolCall.status.declined.label`                                                        | Declined                                                                                                       |
| `toolCallFailureDetails`        | `toolCall.failureDetails.label`                                                         | Details                                                                                                        |
| `allow`                         | `toolCall.approval.allow.label`                                                         | Allow                                                                                                          |
| `dontAllow`                     | `toolCall.approval.dontAllow.label`                                                     | Don't Allow                                                                                                    |
| `whatItSends`                   | `toolCall.approval.whatItSends.label`                                                   | What it sends                                                                                                  |
| `answerNotSent`                 | `toolCall.approval.answerNotSent.error`                                                 | Your answer couldn't be sent. Try again.                                                                       |
| `connect`                       | `toolCall.authorization.connect.label`                                                  | Connect                                                                                                        |
| `connectingAccount`             | `toolCall.authorization.connecting.label`                                               | Connecting…                                                                                                    |
| `notNow`                        | `toolCall.authorization.notNow.label`                                                   | Not now                                                                                                        |
| `connectedTo(provider)`         | `toolCall.authorization.connectedTo.label`                                              | Connected to {{ provider }}                                                                                    |
| `notConnected`                  | `toolCall.authorization.notConnected.label`                                             | Not connected                                                                                                  |
| `signInExpired`                 | `toolCall.authorization.expired.text`                                                   | This sign-in has expired.                                                                                      |
| `signInDidntComplete`           | `toolCall.authorization.didntComplete.text`                                             | The sign-in didn't complete.                                                                                   |
| `signInCouldntOpen`             | `toolCall.authorization.couldntOpen.error`                                              | The sign-in couldn't be opened. Try again.                                                                     |
| `needsInput`                    | `question.needsInput.label`                                                             | Needs your input                                                                                               |
| `yourAnswer`                    | `question.answer.label`                                                                 | Your answer                                                                                                    |
| `skip`                          | `question.skip.label`                                                                   | Skip                                                                                                           |
| `youAnswered(answer)`           | `question.answered.text`                                                                | You answered: {{ answer }}                                                                                     |
| `questionSkipped`               | `question.skipped.text`                                                                 | You skipped this question.                                                                                     |
| `questionExpired`               | `question.expired.text`                                                                 | No longer waiting for an answer.                                                                               |
| `plan`                          | `plan.header.title`                                                                     | Plan                                                                                                           |
| `planProgress(done, total)`     | `plan.progress.label`                                                                   | {{ done }} of {{ total }} done                                                                                 |
| `planStepStatus('done')`        | `plan.step.done.label`                                                                  | Done                                                                                                           |
| `planStepStatus('in_progress')` | `plan.step.inProgress.label`                                                            | In progress                                                                                                    |
| `planStepStatus('skipped')`     | `plan.step.skipped.label`                                                               | Skipped                                                                                                        |
| `planStepStatus(other)`         | `plan.step.notStarted.label`                                                            | Not started                                                                                                    |
| `voiceConnecting`               | `voice.state.connecting.label`                                                          | Connecting                                                                                                     |
| `voiceReady`                    | `voice.state.ready.label`                                                               | Ready                                                                                                          |
| `voiceListening`                | `voice.state.listening.label`                                                           | Listening                                                                                                      |
| `voiceThinking`                 | `voice.state.thinking.label`                                                            | Thinking                                                                                                       |
| `voiceSpeaking`                 | `voice.state.speaking.label`                                                            | Speaking                                                                                                       |
| `voiceWorkingOn(skills)`        | `voice.state.workingOn.label`                                                           | Working on {{ skills }}                                                                                        |
| `voiceAgent(state)`             | `voice.agent.accessibilityLabel`                                                        | Voice agent: {{ state }}                                                                                       |
| `voiceAgentLabel`               | `voice.visualization.accessibilityLabel`                                                | Voice agent                                                                                                    |
| `talk`                          | `voice.talk.label`                                                                      | Talk                                                                                                           |
| `startVoiceCall`                | `voice.startCall.accessibilityLabel`                                                    | Start voice call                                                                                               |
| `retryVoiceCall`                | `voice.retryCall.accessibilityLabel`                                                    | Retry voice call                                                                                               |
| `muteMicrophone`                | `voice.mute.accessibilityLabel`                                                         | Mute microphone                                                                                                |
| `unmuteMicrophone`              | `voice.unmute.accessibilityLabel`                                                       | Unmute microphone                                                                                              |
| `hangUp`                        | `voice.hangUp.accessibilityLabel`                                                       | Hang up                                                                                                        |
| `microphoneNeeded`              | `voice.microphoneNeeded.error`                                                          | Microphone permission is required to talk to the agent.                                                        |
| `agentCantHear`                 | `voice.trouble.cantHear.text`                                                           | The agent can't hear you right now: speech recognition isn't working.                                          |
| `agentCantAnswer`               | `voice.trouble.cantAnswer.text`                                                         | The agent can't answer right now: its model isn't working.                                                     |
| `agentCantSpeak`                | `voice.trouble.cantSpeak.text`                                                          | The agent can't speak right now: its voice isn't working.                                                      |
| `agentFailed`                   | `voice.trouble.failed.text`                                                             | Something went wrong on the agent's side.                                                                      |
