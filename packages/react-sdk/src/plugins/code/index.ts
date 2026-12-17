/**
 * Highlighted code in the agent's Markdown, opted into by importing this entry and installing
 * `prism-react-renderer` and `prismjs`:
 *
 * ```tsx
 * import { AIMarkdownPluginsProvider } from "@stream-io/stream-agents-react";
 * import { aiCodePlugin } from "@stream-io/stream-agents-react/plugins/code";
 *
 * const plugins = [aiCodePlugin()];
 *
 * <AIMarkdownPluginsProvider plugins={plugins}>…</AIMarkdownPluginsProvider>
 * ```
 *
 * Its own entry point so `prism-react-renderer` and `prismjs` are resolved only for an app that asked for it,
 * and loaded only once a reply shows code. More languages come in with
 * `aiCodePlugin({ languages: [lua] })`, each a grammar from `refractor/<language>`, as on React
 * Native. Any other highlighter, such as one on Shiki, plugs in the same way:
 * `{ highlighter: MyHighlighter }`.
 */
import type { AIMarkdownPlugin } from '../../index.js';
import {
  AICodeHighlighter,
  type AICodeHighlighterOptions,
  createAICodeHighlighter,
} from './AICodeHighlighter.js';

export { AICodeHighlighter, type AICodeHighlighterOptions };

/** Highlights the code blocks that name a language, with Prism. */
export const aiCodePlugin = (
  options?: AICodeHighlighterOptions,
): AIMarkdownPlugin => ({
  highlighter: createAICodeHighlighter(options),
});
