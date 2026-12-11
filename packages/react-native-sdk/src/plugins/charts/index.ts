/**
 * Charts in the agent's Markdown, opted into by importing this entry and installing
 * `victory-native` and `@shopify/react-native-skia`:
 *
 * ```tsx
 * import { AIMarkdownPluginsProvider } from "@stream-io/stream-agents-react-native";
 * import { aiChartsPlugin } from "@stream-io/stream-agents-react-native/plugins/charts";
 *
 * const plugins = [aiChartsPlugin()];
 *
 * <AIMarkdownPluginsProvider plugins={plugins}>…</AIMarkdownPluginsProvider>
 * ```
 *
 * Its own entry point so `victory-native` and Skia are bundled only in an app that asked for
 * charts.
 */
import type { AIMarkdownCodeBlocks, AIMarkdownPlugin } from '../../index';
import { AIChart, type AIChartProps } from './AIChart';

export { AIChart, type AIChartProps };

const CHART_LANGUAGES = [
  'chart',
  'chartjs',
  'echarts',
  'highcharts',
  'json',
  'mermaid',
  'vega-lite',
  'vegalite',
] as const;

const codeBlocks: AIMarkdownCodeBlocks = Object.fromEntries(
  CHART_LANGUAGES.map((language) => [language, AIChart]),
);

/**
 * Draws a Vega-Lite spec in a JSON code block, or a Mermaid pie, as a chart. A block that is not
 * a chart this draws shows as code.
 */
export const aiChartsPlugin = (): AIMarkdownPlugin => ({ codeBlocks });
