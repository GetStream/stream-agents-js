/**
 * Highlighted code in the agent's Markdown, opted into by importing this entry and installing
 * `react-syntax-highlighter`:
 *
 * ```tsx
 * import { AIMarkdownPluginsProvider } from "@stream-io/stream-agents-react-native";
 * import { aiCodePlugin } from "@stream-io/stream-agents-react-native/plugins/code";
 *
 * const plugins = [aiCodePlugin()];
 *
 * <AIMarkdownPluginsProvider plugins={plugins}>…</AIMarkdownPluginsProvider>
 * ```
 *
 * Its own entry point so `react-syntax-highlighter` and the Prism languages it registers are
 * bundled only in an app that asked for them. Any other highlighter plugs in the same way:
 * `{ highlighter: MyHighlighter }`.
 */
import type { AIMarkdownPlugin } from '../../index';
import { AICodeHighlighter } from './AICodeHighlighter';

export { AICodeHighlighter };

/** Highlights the code blocks that name a language, with Prism. */
export const aiCodePlugin = (): AIMarkdownPlugin => ({
  highlighter: AICodeHighlighter,
});
