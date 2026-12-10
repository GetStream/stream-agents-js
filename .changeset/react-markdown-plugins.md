---
'@stream-io/stream-agents-react': patch
---

Charts and code highlighting are now opt-in plugins, so an app installs only what it uses, and the views no longer depend on `react-markdown` and its ~99 dependencies.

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
