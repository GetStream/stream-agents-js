import { Chart as ChartJS } from 'chart.js';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  CHART_TYPES,
  chartOptions,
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
