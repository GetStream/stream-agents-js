---
'@stream-io/stream-agents-react': patch
---

The composer, the greeting, dictation and the voice call follow the web designs more closely:

- **Files in the composer** show as a larger card, with an icon in the color of the file's type, and the button that removes a file or photo is always in view rather than only on hover.
- **Dictation** has grey cancel and stop buttons, a stop icon of its own and a grey waveform. `AgentSessionView` keeps its suggestions in view while the person dictates.
- **The greeting's** title is smaller (18px) and the line under it lighter. The composer is at most 928px wide (`--str-agents__composer-max-width`), its microphone icon is an outline, and it no longer has a ring around it while its text has focus: the caret shows that.
- **Voice calls** have larger round buttons with filled icons. Captions are a square band across the width of the captions' room (`--str-agents__radius-caption-band` is now 0), and say "You're muted" while the person is muted and nothing else is captioned: `VoiceCaptions` takes `isMuted`, and the words are the new translation key `voice.muted.text`.
