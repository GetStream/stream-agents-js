---
'@stream-io/stream-agents': patch
'@stream-io/stream-agents-react': patch
'@stream-io/stream-agents-react-native': patch
---

Translate the views with `@stream-io/i18n`, the translation runtime Stream's Chat and Video SDKs use.

- **Breaking.** `AgentStringsProvider`, `useAgentStrings`, `defaultAgentStrings` and `AgentStrings` are gone from both view SDKs, and `coreAgentStrings` and `CoreAgentStrings` from `@stream-io/stream-agents/react`. Each word is now a key such as `composer.send.accessibilityLabel`, with its English given where it is shown. The table in [docs/i18n-migration.md](https://github.com/GetStream/stream-agents-js/blob/main/docs/i18n-migration.md) maps each old name to its key.
- **`AgentTranslationProvider`.** Put one around the app with `language` and `translations` (dictionaries by language code), or with a `Streami18n` you set up as `i18nInstance`. A dictionary is plain JSON. Copy that took arguments now has `{{ name }}` placeholders, and a count is a plural key (`_one`, `_other`, and whatever else the language needs). A dictionary may leave keys out: those show their English. `language` can change at any time. Without a provider the views show English.
- **Your own views.** `useAgentTranslation()` gives them the same `t` and `language`. Type a dictionary with `TranslationDictionary` to catch a mistyped key, or with `LooseTranslationDictionary` to add keys of your own (`asDynamicKey`).
- **Helpers take `t`.** The shared helpers take the views' `t` in place of a strings object: `phaseLabel`, `voiceStateLabel`, `troubleText`, `troubleOf`, `toolCallDetail`, `toolAuthorizationOutcome`, `sessionFailureText`, `reasoningTitle`, `useReasoningState`, `attachmentDisplayName` and `thinkHarderChatOption`.
- **Formatting follows the language.** Durations are formatted in the provider's `language`, and so are lists of skills and chart series (`formatList`). On React Native, without a provider they stay in the device's locale.
- **Translation services.** `yarn i18n:export` in either view package writes every key with its English as `en.json`.
