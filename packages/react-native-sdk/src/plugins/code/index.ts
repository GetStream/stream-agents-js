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
 * bundled only in an app that asked for them. More languages come in with
 * `aiCodePlugin({ languages: [lua] })`, each a grammar from
 * `react-syntax-highlighter/dist/esm/languages/prism/<language>`. Any other highlighter plugs in
 * the same way:
 * `{ highlighter: MyHighlighter }`.
 */
import type { AIMarkdownPlugin } from '../../index';
import {
  AICodeHighlighter,
  type AICodeHighlighterOptions,
  createAICodeHighlighter,
} from './AICodeHighlighter';

export { AICodeHighlighter, type AICodeHighlighterOptions };

/** Highlights the code blocks that name a language, with Prism. */
export const aiCodePlugin = (
  options?: AICodeHighlighterOptions,
): AIMarkdownPlugin => ({
  highlighter: createAICodeHighlighter(options),
});
