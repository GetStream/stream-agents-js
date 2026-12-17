export interface BuiltinComponent {
  readonly name: string;
  readonly signature: string;
  readonly maxArgs: number;
  readonly deps?: readonly string[];
}

export const BUILTINS: readonly BuiltinComponent[] = [
  {
    name: 'Card',
    signature:
      'Card(children: Component[], sources?: {title: string, sourceName: string, url?: string}[]) — Root vertical card container.',
    maxArgs: 2,
  },
  {
    name: 'CardHeader',
    signature:
      'CardHeader(title?: string, subtitle?: string) — Primary card heading and subtitle.',
    maxArgs: 2,
  },
  {
    name: 'InlineHeader',
    signature:
      'InlineHeader(heading: string, description?: string) — Compact section label.',
    maxArgs: 2,
  },
  {
    name: 'TextContent',
    signature:
      'TextContent(text: string, size?: "small" | "default" | "large" | "small-heavy" | "large-heavy") — Markdown-capable text block.',
    maxArgs: 2,
  },
  {
    name: 'Callout',
    signature:
      'Callout(variant: "info" | "warning" | "error" | "success" | "neutral", title: string, description: string) — Highlighted status callout.',
    maxArgs: 4,
  },
  {
    name: 'Separator',
    signature:
      'Separator(orientation?: "horizontal" | "vertical") — Hairline divider.',
    maxArgs: 2,
  },
  {
    name: 'TagBlock',
    signature:
      'TagBlock(tags: string[], size?: "sm" | "md" | "lg") — Compact pill row (at most 3 tags).',
    maxArgs: 2,
  },
  {
    name: 'EntityList',
    signature:
      'EntityList(rows: {left: string, right: string}[], size?: "small" | "default") — Key/value summary rows.',
    maxArgs: 4,
  },
  {
    name: 'Table',
    signature: 'Table(columns: Col[]) — Column-oriented read-only data table.',
    maxArgs: 1,
    deps: ['Col'],
  },
  {
    name: 'Col',
    signature:
      'Col(label: string, data: (string | number)[], type?: "string" | "number") — Table column.',
    maxArgs: 3,
  },
  {
    name: 'BarChart',
    signature:
      'BarChart(labels: string[], series: Series[], variant?: "grouped" | "stacked", xLabel?: string, yLabel?: string) — Categorical bar chart.',
    maxArgs: 6,
    deps: ['Series'],
  },
  {
    name: 'Series',
    signature:
      'Series(category: string, values: number[]) — Named chart data series.',
    maxArgs: 2,
  },
  {
    name: 'PieChart',
    signature:
      'PieChart(labels: string[], values: number[], variant?: "pie" | "donut", appearance?: "circular" | "semiCircular") — Proportional or semicircular gauge chart.',
    maxArgs: 4,
  },
  {
    name: 'Tabs',
    signature: 'Tabs(items: TabItem[]) — Multi-view tab container.',
    maxArgs: 1,
    deps: ['TabItem'],
  },
  {
    name: 'TabItem',
    signature:
      'TabItem(value: string, trigger: string, content: Component[]) — One tab panel.',
    maxArgs: 3,
  },
  {
    name: 'Steps',
    signature: 'Steps(items: StepsItem[]) — Sequential timeline steps.',
    maxArgs: 1,
    deps: ['StepsItem'],
  },
  {
    name: 'StepsItem',
    signature: 'StepsItem(title: string, details: string) — Single step entry.',
    maxArgs: 2,
  },
  {
    name: 'ListBlock',
    signature:
      'ListBlock(items: ListItem[], variant?: "number" | "image", size?: "default" | "small") — Structured list.',
    maxArgs: 3,
    deps: ['ListItem'],
  },
  {
    name: 'ListItem',
    signature:
      'ListItem(title: string, subtitle?: string, image?: {src: string, alt: string}, actionLabel?: string, action?: ActionExpression) — Clickable list row.',
    maxArgs: 5,
  },
  {
    name: 'Form',
    signature:
      'Form(name: string, buttons: Buttons, fields?: FormControl[]) — Interactive form with explicit Buttons.',
    maxArgs: 3,
    deps: ['FormControl', 'Buttons', 'Button'],
  },
  {
    name: 'FormControl',
    signature:
      'FormControl(label: string, input: Component, hint?: string) — Labeled form field.',
    maxArgs: 3,
  },
  {
    name: 'Select',
    signature:
      'Select(name: string, items: SelectItem[], placeholder?: string, rules?: object, value?: $binding) — Dropdown selector.',
    maxArgs: 6,
    deps: ['SelectItem'],
  },
  {
    name: 'SelectItem',
    signature:
      'SelectItem(value: string, label: string) — Option inside Select.',
    maxArgs: 2,
  },
  {
    name: 'Chips',
    signature:
      'Chips(name: string, type?: "single" | "multiple", items?: ChipItem[], rules?: object, defaultValue?: string | string[]) — Selectable pill group.',
    maxArgs: 5,
    deps: ['ChipItem'],
  },
  {
    name: 'ChipItem',
    signature: 'ChipItem(value: string, label: string) — Single chip option.',
    maxArgs: 4,
  },
  {
    name: 'OptionCards',
    signature:
      'OptionCards(name: string, type?: "single" | "multiple", items?: OptionCard[], rules?: object, defaultValue?: string | string[]) — Selectable card grid.',
    maxArgs: 5,
    deps: ['OptionCard'],
  },
  {
    name: 'OptionCard',
    signature:
      'OptionCard(value: string, title: string, subtitle?: string) — Single option card.',
    maxArgs: 5,
  },
  {
    name: 'DatePicker',
    signature:
      'DatePicker(name: string, mode?: "single" | "range", rules?: object, value?: $binding) — Date selector.',
    maxArgs: 4,
  },
  {
    name: 'Slider',
    signature:
      'Slider(name: string, variant: "continuous" | "discrete", min: number, max: number, step?: number, defaultValue?: number[]) — Numeric range slider.',
    maxArgs: 9,
  },
  {
    name: 'Buttons',
    signature:
      'Buttons(buttons: Button[], direction?: "row" | "column") — Action button group.',
    maxArgs: 2,
    deps: ['Button'],
  },
  {
    name: 'Button',
    signature:
      'Button(label: string, action?: ActionExpression, variant?: "primary" | "secondary" | "tertiary") — Interactive trigger button.',
    maxArgs: 5,
  },
  {
    name: 'FollowUpBlock',
    signature:
      'FollowUpBlock(items: FollowUpItem[]) — Suggested next turns at the bottom of a card.',
    maxArgs: 1,
    deps: ['FollowUpItem'],
  },
  {
    name: 'FollowUpItem',
    signature: 'FollowUpItem(text: string) — Single tappable follow-up prompt.',
    maxArgs: 1,
  },
];
