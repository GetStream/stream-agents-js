import { Chart as ChartJS } from 'chart.js';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  CHART_TYPES,
  chartOptions,
  parseChartConfig,
} from '../src/plugins/charts/chartConfig.js';

// A chart type a reply may use, but whose controller or default scales Chart.js lacks, would
// fail to draw. The registry tells without a canvas.
describe('Chart.js registration', () => {
  beforeAll(async () => {
    await import('../src/plugins/charts/Chart.js');
  });

  it.each(CHART_TYPES)(
    'registers the controller and default scales for %s',
    (type) => {
      expect(() => ChartJS.registry.getController(type)).not.toThrow();
      const scales = Object.values(ChartJS.overrides[type]?.scales ?? {}) as (
        { type?: string } | undefined
      )[];
      for (const scale of scales) {
        if (scale?.type) {
          expect(() => ChartJS.registry.getScale(scale.type!)).not.toThrow();
        }
      }
    },
  );
});

describe('chartOptions', () => {
  const colors = { grid: '#333', text: '#ccc' };
  const data = { datasets: [{ data: [1, 2] }], labels: ['a', 'b'] };

  it("draws a chart's axes, legend and title in its theme's colors", () => {
    const options = chartOptions({ data, type: 'bar' }, colors) as {
      scales: Record<
        string,
        { ticks: { color: string }; grid: { color: string } }
      >;
      plugins: {
        legend: { labels: { color: string } };
        title: { color: string };
      };
    };

    expect(options.scales['x']?.ticks.color).toBe('#ccc');
    expect(options.scales['y']?.grid.color).toBe('#333');
    expect(options.plugins.legend.labels.color).toBe('#ccc');
    expect(options.plugins.title.color).toBe('#ccc');
  });

  it('draws the radial scale of a radar chart in them, with no light box behind its numbers', () => {
    const options = chartOptions({ data, type: 'radar' }, colors) as {
      scales: Record<string, Record<string, Record<string, string>>>;
    };

    expect(Object.keys(options.scales)).toEqual(['r']);
    expect(options.scales['r']?.['pointLabels']?.['color']).toBe('#ccc');
    expect(options.scales['r']?.['ticks']?.['backdropColor']).toBe(
      'transparent',
    );
  });

  it("leaves a chart's own colors to its palette", () => {
    const options = chartOptions({ data, type: 'bar' }, colors);

    // Chart.js's Colors plugin colors no dataset once the chart's options name a color.
    expect(options).not.toHaveProperty('color');
    expect(options).not.toHaveProperty('borderColor');
    expect(options).not.toHaveProperty('backgroundColor');
  });

  it('gives a pie no axes', () => {
    expect(chartOptions({ data, type: 'pie' }, colors)).not.toHaveProperty(
      'scales',
    );
  });
});

describe('parseChartConfig', () => {
  const data = { datasets: [{ data: [1, 2] }], labels: ['a', 'b'] };
  const parse = (options: unknown) =>
    parseChartConfig(JSON.stringify({ data, options, type: 'bar' }));

  it('keeps which way a chart runs, its title, legend and axes, and draws with them', () => {
    const config = parse({
      indexAxis: 'y',
      plugins: {
        legend: { display: false, position: 'bottom' },
        title: { display: true, text: 'Visits' },
      },
      scales: {
        x: {
          beginAtZero: true,
          max: 10,
          title: { display: true, text: 'Count' },
        },
        y: { stacked: true },
      },
    });

    expect(config?.options).toEqual({
      indexAxis: 'y',
      legend: { display: false, position: 'bottom' },
      scales: {
        x: { beginAtZero: true, max: 10, title: 'Count' },
        y: { stacked: true },
      },
      title: 'Visits',
    });
    const options = chartOptions(config!, { grid: '#333', text: '#ccc' }) as {
      indexAxis: string;
      plugins: { title: { display: boolean; text: string } };
      scales: { x: { max: number; title: { text: string } } };
    };
    expect(options.indexAxis).toBe('y');
    expect(options.plugins.title).toMatchObject({
      display: true,
      text: 'Visits',
    });
    expect(options.scales.x.max).toBe(10);
    expect(options.scales.x.title.text).toBe('Count');
  });

  it('leaves out every other option, and those of the wrong kind, still drawing the chart', () => {
    const config = parse({
      animation: { onComplete: 'alert(1)' },
      indexAxis: 'z',
      plugins: {
        title: { display: false, text: 'Hidden' },
        tooltip: { enabled: false },
      },
      scales: { x: { max: '10', type: 'logarithmic' } },
    });

    expect(config).toBeDefined();
    expect(config?.options).toBeUndefined();
  });
});
