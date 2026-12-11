---
'@stream-io/stream-agents-react': minor
'@stream-io/stream-agents': patch
---

The `MessageComposer` follows the Agent Composer design:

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
