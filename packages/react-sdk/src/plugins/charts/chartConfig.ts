import { isRecord } from '@stream-io/stream-agents/react';

/** The Chart.js chart types a reply can draw. */
export const CHART_TYPES = [
  'pie',
  'bar',
  'line',
  'bubble',
  'doughnut',
  'polarArea',
  'radar',
  'scatter',
] as const;

export type ChartType = (typeof CHART_TYPES)[number];

const chartTypes = new Set<string>(CHART_TYPES);

/** An axis's options a reply may set. */
export type ChartAxisOptions = {
  readonly stacked?: boolean;
  readonly beginAtZero?: boolean;
  readonly min?: number;
  readonly max?: number;
  readonly title?: string;
};

/** The options of a chart a reply may set: which way it runs, its title, legend and axes. */
export type ChartOptions = {
  readonly indexAxis?: 'x' | 'y';
  readonly title?: string | readonly string[];
  readonly legend?: {
    readonly display?: boolean;
    readonly position?: 'top' | 'bottom' | 'left' | 'right';
  };
  readonly scales?: {
    readonly x?: ChartAxisOptions;
    readonly y?: ChartAxisOptions;
  };
};

/** A Chart.js config a reply wrote, as far as this package draws one. */
export type ChartConfig = {
  readonly type: ChartType;
  readonly data: {
    readonly datasets: readonly Record<string, unknown>[];
    readonly [key: string]: unknown;
  };
  readonly options?: ChartOptions;
};

const isColors = (value: unknown) =>
  value === undefined ||
  typeof value === 'string' ||
  (Array.isArray(value) && value.every((item) => typeof item === 'string'));

const isNumberOrUndefined = (value: unknown) =>
  value === undefined || typeof value === 'number';

const isPoint = (value: unknown) =>
  typeof value === 'number' ||
  (isRecord(value) &&
    typeof value['x'] === 'number' &&
    typeof value['y'] === 'number' &&
    isNumberOrUndefined(value['r']));

const isLabels = (value: unknown) =>
  value === undefined ||
  (Array.isArray(value) &&
    value.every(
      (item) => typeof item === 'string' || typeof item === 'number',
    ));

const isDataset = (value: unknown) =>
  isRecord(value) &&
  Array.isArray(value['data']) &&
  value['data'].every(isPoint) &&
  [
    'backgroundColor',
    'borderColor',
    'hoverBackgroundColor',
    'hoverBorderColor',
    'pointBackgroundColor',
  ].every((key) => isColors(value[key])) &&
  ['borderWidth', 'pointRadius', 'tension'].every((key) =>
    isNumberOrUndefined(value[key]),
  ) &&
  (value['label'] === undefined || typeof value['label'] === 'string') &&
  (value['fill'] === undefined || typeof value['fill'] === 'boolean');

/** An object of the fields of `entries` that hold a value, for options a reply may leave out. */
const defined = <T extends object>(entries: {
  readonly [K in keyof T]-?: T[K] | undefined;
}): T | undefined => {
  const kept = Object.fromEntries(
    Object.entries(entries).filter(([, value]) => value !== undefined),
  ) as T;
  return Object.keys(kept).length > 0 ? kept : undefined;
};

const booleanOf = (value: unknown) =>
  typeof value === 'boolean' ? value : undefined;

const numberOf = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/** A title's text, as Chart.js takes it: a string, or one per line. */
const titleOf = (value: unknown): string | readonly string[] | undefined => {
  if (isRecord(value)) {
    return value['display'] === false ? undefined : titleOf(value['text']);
  }
  if (typeof value === 'string') {
    return value || undefined;
  }
  return Array.isArray(value) &&
    value.length > 0 &&
    value.every((line) => typeof line === 'string')
    ? (value as string[])
    : undefined;
};

const LEGEND_POSITIONS = new Set(['top', 'bottom', 'left', 'right']);

const axisOf = (value: unknown): ChartAxisOptions | undefined => {
  if (!isRecord(value)) {
    return undefined;
  }
  const title = titleOf(value['title']);
  return defined<ChartAxisOptions>({
    stacked: booleanOf(value['stacked']),
    beginAtZero: booleanOf(value['beginAtZero']),
    min: numberOf(value['min']),
    max: numberOf(value['max']),
    title: typeof title === 'string' ? title : title?.join(' '),
  });
};

/** The options of `value` a reply may set, leaving out the rest and any of the wrong kind. */
const optionsOf = (value: unknown): ChartOptions | undefined => {
  if (!isRecord(value)) {
    return undefined;
  }
  const plugins = isRecord(value['plugins']) ? value['plugins'] : {};
  const legend = plugins['legend'];
  const position = isRecord(legend) ? legend['position'] : undefined;
  const scales = isRecord(value['scales']) ? value['scales'] : {};
  return defined<ChartOptions>({
    indexAxis:
      value['indexAxis'] === 'x' || value['indexAxis'] === 'y'
        ? value['indexAxis']
        : undefined,
    title: titleOf(plugins['title']),
    legend: isRecord(legend)
      ? defined<NonNullable<ChartOptions['legend']>>({
          display: booleanOf(legend['display']),
          position:
            typeof position === 'string' && LEGEND_POSITIONS.has(position)
              ? (position as 'top' | 'bottom' | 'left' | 'right')
              : undefined,
        })
      : undefined,
    scales: defined<NonNullable<ChartOptions['scales']>>({
      x: axisOf(scales['x']),
      y: axisOf(scales['y']),
    }),
  });
};

/**
 * The chart a code block's JSON describes, or undefined when it is not a Chart.js config this
 * package draws: a known type, and datasets of numbers or points with colors as strings. Of its
 * options, only which way it runs, its title, legend and axes are kept: nothing else the model
 * wrote, such as callbacks or plugins, reaches Chart.js.
 */
export const parseChartConfig = (json: string): ChartConfig | undefined => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return undefined;
  }
  if (
    !isRecord(parsed) ||
    typeof parsed['type'] !== 'string' ||
    !chartTypes.has(parsed['type'])
  ) {
    return undefined;
  }
  const data = parsed['data'];
  if (
    !isRecord(data) ||
    !Array.isArray(data['datasets']) ||
    !data['datasets'].every(isDataset)
  ) {
    return undefined;
  }
  if (
    !isLabels(data['labels']) ||
    !isLabels(data['xLabels']) ||
    !isLabels(data['yLabels'])
  ) {
    return undefined;
  }
  const { datasets, labels, xLabels, yLabels } = data;
  const options = optionsOf(parsed['options']);
  return {
    type: parsed['type'] as ChartType,
    data: {
      datasets: datasets as Record<string, unknown>[],
      ...(labels === undefined ? {} : { labels }),
      ...(xLabels === undefined ? {} : { xLabels }),
      ...(yLabels === undefined ? {} : { yLabels }),
    },
    ...(options ? { options } : {}),
  };
};

/** The theme's colors for what a chart draws around its data, which a canvas can't read from CSS. */
export type ChartColors = {
  readonly text: string | undefined;
  readonly grid: string | undefined;
};

/** What Chart.js draws `config` with: its own options, and its axes, legend and title in `colors`. */
export const chartOptions = (
  config: ChartConfig,
  { grid, text }: ChartColors,
): Record<string, unknown> => {
  const { indexAxis, legend, scales: axes, title } = config.options ?? {};
  const axisFor = (own: ChartAxisOptions | undefined) => ({
    ...own,
    border: { color: grid },
    grid: { color: grid },
    ticks: { color: text },
    title: own?.title
      ? { color: text, display: true, text: own.title }
      : undefined,
  });
  const scales =
    config.type === 'radar' || config.type === 'polarArea'
      ? {
          r: {
            angleLines: { color: grid },
            grid: { color: grid },
            pointLabels: { color: text },
            ticks: { backdropColor: 'transparent', color: text },
          },
        }
      : config.type === 'pie' || config.type === 'doughnut'
        ? undefined
        : { x: axisFor(axes?.x), y: axisFor(axes?.y) };
  return {
    maintainAspectRatio: true,
    responsive: true,
    ...(indexAxis ? { indexAxis } : {}),
    plugins: {
      legend: { ...legend, labels: { color: text } },
      title: title
        ? { color: text, display: true, text: title }
        : { color: text },
    },
    ...(scales ? { scales } : {}),
  };
};
