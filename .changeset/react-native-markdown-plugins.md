---
'@stream-io/stream-agents-react-native': patch
---

Highlighted code and charts in replies are opt-in plugins, as in `@stream-io/stream-agents-react`, so an app bundles their libraries only when it shows them. Register `aiCodePlugin()` from `@stream-io/stream-agents-react-native/plugins/code` (needs `react-syntax-highlighter`, now an optional peer instead of a dependency) and `aiChartsPlugin()` from `/plugins/charts` (needs `@shopify/react-native-skia` and `victory-native`) with `AIMarkdownPluginsProvider`. Without them, code shows plain and a chart as its code. `AIChart` moved to `/plugins/charts`. The code plugin highlights the languages the React one documents with Prism, instead of bundling every language of highlight.js and Prism, and `aiCodePlugin({ languages })` adds more.
