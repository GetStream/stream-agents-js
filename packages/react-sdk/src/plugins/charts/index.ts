/**
 * Charts in the agent's Markdown, opted into by importing this entry and installing `chart.js`:
 *
 * ```tsx
 * import { AIMarkdownPluginsProvider } from "@stream-io/stream-agents-react";
 * import { aiChartsPlugin } from "@stream-io/stream-agents-react/plugins/charts";
 *
 * const plugins = [aiChartsPlugin()];
 *
 * <AIMarkdownPluginsProvider plugins={plugins}>…</AIMarkdownPluginsProvider>
 * ```
 *
 * Its own entry point so `chart.js` is resolved only for an app that asked for it, and loaded
 * only once a reply shows a chart.
 */
import type { AIMarkdownPlugin } from '../../index.js';
import { AIChart } from './AIChart.js';

export { AIChart };

/**
 * Draws a Chart.js config in a `chartjs` or `json` code block as a chart. A `json` block that is
 * not a chart's config, or a config it can't draw, shows as code.
 */
export const aiChartsPlugin = (): AIMarkdownPlugin => ({
  codeBlocks: { chartjs: AIChart, json: AIChart },
});
