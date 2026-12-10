# @stream-io/stream-agents-react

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
