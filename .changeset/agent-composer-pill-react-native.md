---
'@stream-io/stream-agents-react-native': patch
---

The `MessageComposer` follows the Agent Composer design:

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
