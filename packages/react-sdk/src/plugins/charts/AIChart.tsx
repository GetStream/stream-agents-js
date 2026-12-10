import { lazy, useMemo } from 'react';

import {
  type AIMarkdownCodeBlockProps,
  AIMarkdownLazyView,
  useAgentStrings,
} from '../../index.js';
import { parseChartConfig } from './chartConfig.js';

// Chart.js loads only once a reply shows a chart.
const ChartCanvas = lazy(() => import('./Chart.js'));

/** A Chart.js config drawn as a chart, else the block as code. */
export const AIChart = ({ data, fallback }: AIMarkdownCodeBlockProps) => {
  const strings = useAgentStrings();
  const config = useMemo(() => parseChartConfig(data), [data]);
  if (!config) {
    return <>{fallback}</>;
  }
  return (
    <AIMarkdownLazyView
      fallback={fallback}
      loading={
        <div className="str-agents__chart--loading">{strings.chartLoading}</div>
      }
      resetKey={data}
    >
      <ChartCanvas config={config} />
    </AIMarkdownLazyView>
  );
};
