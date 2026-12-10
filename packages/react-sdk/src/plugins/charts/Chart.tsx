import {
  ArcElement,
  BarController,
  BarElement,
  BubbleController,
  CategoryScale,
  Chart as ChartJS,
  Colors,
  DoughnutController,
  Filler,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PieController,
  PointElement,
  PolarAreaController,
  RadarController,
  RadialLinearScale,
  ScatterController,
  Title,
  Tooltip,
} from 'chart.js';
import { useEffect, useRef } from 'react';

import { useAgentStrings } from '../../index.js';
import type { ChartConfig } from './chartConfig.js';

// What the chart types of `CHART_TYPES` draw with, and no more of Chart.js than that.
ChartJS.register(
  BarController,
  BubbleController,
  DoughnutController,
  LineController,
  PieController,
  PolarAreaController,
  RadarController,
  ScatterController,
  ArcElement,
  BarElement,
  LineElement,
  PointElement,
  CategoryScale,
  LinearScale,
  RadialLinearScale,
  Colors,
  Filler,
  Legend,
  Title,
  Tooltip,
);

/**
 * A Chart.js chart on a canvas of its own, drawn again when its config changes and let go of when
 * it leaves. Loaded only once a reply shows a chart.
 */
const Chart = ({ config }: { config: ChartConfig }) => {
  const strings = useAgentStrings();
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    if (!element) {
      return;
    }
    const chart = new ChartJS(element, {
      type: config.type,
      // The config was checked to hold only what a chart's data takes.
      data: config.data as never,
      options: { responsive: true, maintainAspectRatio: true },
    });
    return () => chart.destroy();
  }, [config]);
  return (
    <div className="str-agents__chart">
      {/* Named by its series, as a picture is by its alt. */}
      <canvas
        aria-label={strings.chart(
          config.data.datasets.flatMap(({ label }) =>
            typeof label === 'string' && label ? [label] : [],
          ),
        )}
        ref={canvas}
        role="img"
      />
    </div>
  );
};

export default Chart;
