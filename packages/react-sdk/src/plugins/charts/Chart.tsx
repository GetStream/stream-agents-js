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
import { formatList } from '@stream-io/stream-agents/react';
import { useEffect, useRef } from 'react';

import { useAgentTranslation } from '../../index.js';
import {
  type ChartColors,
  type ChartConfig,
  chartOptions,
} from './chartConfig.js';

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

/** The colors of the theme `element` is in, from Stream's tokens. */
const themeColors = (element: Element): ChartColors => {
  const style = getComputedStyle(element);
  const read = (name: string) =>
    style.getPropertyValue(name).trim() || undefined;
  return {
    grid: read('--str-agents__border-core-subtle'),
    text: read('--str-agents__text-secondary'),
  };
};

/**
 * Calls `onChange` when the theme around `element` may have changed: a class or style on it or
 * an element it is in, such as `str-agents__theme-dark` on the page's root, or the system's scheme.
 */
const watchTheme = (element: Element, onChange: () => void) => {
  const observer = new MutationObserver(onChange);
  for (let node = element.parentElement; node; node = node.parentElement) {
    observer.observe(node, {
      attributeFilter: ['class', 'style', 'data-theme'],
    });
  }
  const scheme =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : undefined;
  scheme?.addEventListener?.('change', onChange);
  return () => {
    observer.disconnect();
    scheme?.removeEventListener?.('change', onChange);
  };
};

/**
 * A Chart.js chart on a canvas of its own, in the colors of the theme it is in, drawn again when
 * its config or theme changes and let go of when it leaves. Loaded only once a reply shows a chart.
 */
const Chart = ({ config }: { config: ChartConfig }) => {
  const { t, language } = useAgentTranslation();
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    if (!element) {
      return;
    }
    let colors = themeColors(element);
    const chart = new ChartJS(element, {
      type: config.type,
      // The config was checked to hold only what a chart's data takes.
      data: config.data as never,
      options: chartOptions(config, colors),
    });
    const unwatch = watchTheme(element, () => {
      const next = themeColors(element);
      if (next.text === colors.text && next.grid === colors.grid) {
        return;
      }
      colors = next;
      chart.options = chartOptions(config, colors) as typeof chart.options;
      chart.update('none');
    });
    return () => {
      unwatch();
      chart.destroy();
    };
  }, [config]);
  const series = config.data.datasets.flatMap(({ label }) =>
    typeof label === 'string' && label ? [label] : [],
  );
  return (
    <div className="str-agents__chart">
      {/* Named by its series, as a picture is by its alt. */}
      <canvas
        aria-label={
          series.length
            ? t('chart.withSeries.accessibilityLabel', 'Chart: {{ series }}', {
                series: formatList(series, language),
              })
            : t('chart.accessibilityLabel', 'Chart')
        }
        ref={canvas}
        role="img"
      />
    </div>
  );
};

export default Chart;
