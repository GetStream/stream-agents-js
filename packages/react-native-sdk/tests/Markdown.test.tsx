import {
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';
import type { ComponentProps } from 'react';
import {
  Platform,
  Text as RNText,
  View as RNView,
  StyleSheet,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { primitives } from '../src/internal/tokens';
import { AIMarkdown } from '../src/markdown/AIMarkdown';
import {
  type AIMarkdownCodeBlockProps,
  type AIMarkdownPlugin,
  AIMarkdownPluginsProvider,
} from '../src/markdown/plugins';
import { aiChartsPlugin } from '../src/plugins/charts';
import { aiCodePlugin } from '../src/plugins/code';
import zig from 'react-syntax-highlighter/dist/esm/languages/prism/zig';
import { AgentThemeProvider } from '../src/theme/context';

// What the app's clipboard package was given.
const mockCopied: string[] = [];
jest.mock(
  '@react-native-clipboard/clipboard',
  () => ({
    __esModule: true,
    default: { setString: (text: string) => mockCopied.push(text) },
  }),
  { virtual: true },
);

// Android's native text view, standing in as a view that shows what it was given.
jest.mock('../src/native/PerfText', () => {
  const { View } = require('react-native');
  return {
    PerfText: (props: object) => <View testID="perf-text" {...props} />,
  };
});

// victory-native and Skia draw on a native canvas: these stand-ins show what they were given.
jest.mock('@shopify/react-native-skia', () => ({
  LinearGradient: () => null,
  matchFont: () => ({}),
  vec: (x: number, y: number) => ({ x, y }),
}));
jest.mock('victory-native', () => {
  const { Text, View } = require('react-native');
  const Mark = () => null;
  return {
    Area: Mark,
    Bar: ({ barCount }: { barCount?: number }) => (
      <View testID="victory-bar" barCount={barCount} />
    ),
    CartesianChart: ({
      children,
      data,
      domainPadding,
      xAxis,
      yKeys,
    }: {
      children: (args: object) => unknown;
      data: Record<string, unknown>[];
      domainPadding: unknown;
      xAxis: unknown;
      yKeys: string[];
    }) => (
      <View
        testID="victory-cartesian-chart"
        domainPadding={domainPadding}
        xAxis={xAxis}
      >
        {data.map((row) => (
          <Text
            key={String(row.x)}
          >{`${String(row.x)}: ${yKeys.map((key) => row[key]).join(', ')}`}</Text>
        ))}
        {children({
          chartBounds: { bottom: 0, left: 0, right: 0, top: 0 },
          points: Object.fromEntries(yKeys.map((key) => [key, []])),
        })}
      </View>
    ),
    Line: Mark,
    Pie: { Chart: Mark },
    PolarChart: ({ children }: { children: unknown }) => (
      <View testID="victory-polar-chart">{children}</View>
    ),
    Scatter: Mark,
  };
});

// Code blocks and tables scroll sideways with a gesture, as in an app with gesture handler's root.
const renderMarkdown = (
  text: string,
  props: Partial<ComponentProps<typeof AIMarkdown>> = {},
  plugins: readonly AIMarkdownPlugin[] = [],
) =>
  render(
    <GestureHandlerRootView>
      <AIMarkdownPluginsProvider plugins={plugins}>
        <AIMarkdown {...props}>{text}</AIMarkdown>
      </AIMarkdownPluginsProvider>
    </GestureHandlerRootView>,
  );

const CHARTS = [aiChartsPlugin()];

describe('AIMarkdown', () => {
  beforeEach(() => {
    mockCopied.length = 0;
  });

  it('renders headings, emphasis, lists and links, and opens a link pressed', () => {
    const opened: string[] = [];
    renderMarkdown(
      '# Title\n\nSome **bold** and *italic* and ~~gone~~ text.\n\n- one\n- two\n\nthen\n\n1. first\n2. second\n\n[docs](https://getstream.io)',
      { onLink: (url) => void opened.push(url) },
    );

    expect(screen.getByText('Title')).toBeTruthy();
    expect(screen.getByText('bold')).toBeTruthy();
    expect(screen.getByText('italic')).toBeTruthy();
    expect(screen.getByText('one')).toBeTruthy();
    expect(screen.getByText('second')).toBeTruthy();
    expect(screen.getAllByText('\u2022')).toHaveLength(2);
    expect(screen.getByText('2.')).toBeTruthy();

    fireEvent.press(screen.getByText('docs'));
    expect(opened).toEqual(['https://getstream.io']);
  });

  it('opens a link with the onLink it was given last, not the first', () => {
    const opened: string[] = [];
    const { rerender } = renderMarkdown('[docs](https://getstream.io)', {
      onLink: () => void opened.push('first'),
    });
    // Rendered again with the same text: a memo that compared only the text kept the first onLink.
    rerender(
      <GestureHandlerRootView>
        <AIMarkdown onLink={() => void opened.push('second')}>
          [docs](https://getstream.io)
        </AIMarkdown>
      </GestureHandlerRootView>,
    );
    fireEvent.press(screen.getByText('docs'));
    expect(opened).toEqual(['second']);
  });

  it('parses nothing again for a new onLink alone, as an inline handler is on every render', () => {
    let parsed = 0;
    // The default text rule's parse, counting the text it parses.
    const rules = {
      text: {
        parse: (capture: string[]) => (parsed++, { content: capture[0] }),
      },
    };
    const show = (onLink: () => void) => (
      <GestureHandlerRootView>
        <AIMarkdown onLink={onLink} rules={rules}>
          [docs](https://getstream.io)
        </AIMarkdown>
      </GestureHandlerRootView>
    );
    const opened: string[] = [];
    const { rerender } = render(show(() => void opened.push('first')));
    const once = parsed;
    expect(once).toBeGreaterThan(0);

    rerender(show(() => void opened.push('second')));
    // Rules rebuilt for each new handler parsed every reply again on every render.
    expect(parsed).toBe(once);
    fireEvent.press(screen.getByText('docs'));
    expect(opened).toEqual(['second']);
  });

  it('logs a link that fails to open rather than leaving an unhandled rejection', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    const logged: string[] = [];
    const log = console.log;
    console.log = (message: string) => logged.push(message);
    process.on('unhandledRejection', onUnhandled);

    try {
      renderMarkdown('[docs](https://getstream.io)', {
        onLink: () => Promise.reject(new Error('cannot open')),
      });
      fireEvent.press(screen.getByText('docs'));

      await waitFor(() =>
        expect(logged).toEqual([expect.stringContaining('cannot open')]),
      );
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
      console.log = log;
    }
  });

  it('renders tables, block quotes, inline code and horizontal rules', () => {
    renderMarkdown(
      '| a | b |\n|---|---|\n| 1 | 2 |\n\n> quoted\n\nuse `npm i`\n\n---\n\nafter',
    );

    expect(screen.getByText('a')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByText('quoted')).toBeTruthy();
    expect(screen.getByText('npm i')).toBeTruthy();
    expect(screen.getByText('after')).toBeTruthy();
  });

  it('shows inline code as written, with no link or emphasis inside', () => {
    renderMarkdown('open `https://example.com/a` or `**not_bold**`');

    expect(screen.getByText('https://example.com/a')).toBeTruthy();
    expect(screen.getByText('**not_bold**')).toBeTruthy();
    expect(screen.queryByText('not_bold')).toBeNull();
  });

  it('renders a code block with its language, and copies what it holds without the fence', () => {
    renderMarkdown('```js\nconst a = 1;\n```');

    expect(screen.getByText('js')).toBeTruthy();
    expect(screen.getByText(/const/)).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Copy'));
    expect(mockCopied).toEqual(['const a = 1;']);
  });

  it('takes a lone word on the first line of a block without a language as its language', () => {
    renderMarkdown('```\nsql\nSELECT 1;\n```');

    expect(screen.getByText('sql')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Copy'));
    expect(mockCopied).toEqual(['SELECT 1;']);
  });

  it('draws code with and without a language alike on Android, one line per row', () => {
    const os = Platform.OS;
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      get: () => 'android',
    });
    try {
      renderMarkdown('```py\nx = 1\ny = 2\n```\n\n```\nx = 1\ny = 2\n```', {}, [
        aiCodePlugin(),
      ]);

      const [highlighted, plain] = screen.getAllByTestId('perf-text');
      expect(highlighted?.props.text).toBe('x = 1\ny = 2');
      expect(plain?.props.text).toBe('x = 1\ny = 2');
      expect(plain?.props.ranges).toEqual([
        expect.objectContaining({ start: 0, end: 11 }),
      ]);
      expect(plain?.props.fontSize).toBe(highlighted?.props.fontSize);
      expect(plain?.props.lineHeight).toBe(highlighted?.props.lineHeight);
    } finally {
      Object.defineProperty(Platform, 'OS', {
        configurable: true,
        get: () => os,
      });
    }
  });

  it('draws a mermaid pie chart with its legend instead of a code block', () => {
    renderMarkdown('```mermaid\npie\n"Dogs" : 3\n"Cats" : 2\n```', {}, CHARTS);

    expect(screen.getByTestId('victory-polar-chart')).toBeTruthy();
    expect(screen.getByText('Dogs')).toBeTruthy();
    expect(screen.getByText('Cats')).toBeTruthy();
    expect(screen.queryByText('mermaid')).toBeNull();
  });

  it('lays bars out in equal slots of the width the chart is given, keeping long labels readable', () => {
    const chart = JSON.stringify({
      data: {
        values: [
          'Appetizer Pro',
          'Application Hub',
          'AppStream Studio Max',
          'Approve',
        ].map((app, index) => ({ app, downloads: index + 1 })),
      },
      encoding: { x: { field: 'app' }, y: { field: 'downloads' } },
      mark: 'bar',
    });
    renderMarkdown('```json\n' + chart + '\n```', {}, CHARTS);

    const cartesian = screen.getByTestId('victory-cartesian-chart');
    fireEvent(cartesian.parent!, 'layout', {
      nativeEvent: { layout: { height: 260, width: 330 } },
    });

    expect(screen.getByTestId('victory-bar').props.barCount).toBe(4);
    // 300 of the width is the plot: four slots of 75, the outer bars' centres 37.5 in.
    const { domainPadding, xAxis } = screen.getByTestId(
      'victory-cartesian-chart',
    ).props;
    expect(domainPadding).toMatchObject({ left: 50, right: 50 });
    expect(xAxis.labelRotate).toBe(90);
    expect(xAxis.formatXLabel('Application Hub')).toBe('Application Hub');
    expect(xAxis.formatXLabel('AppStream Studio Max')).toBe(
      'AppStream Studi\u2026',
    );
  });

  it('draws a vega-lite chart from a json block, one row a category, and keeps other JSON as code', () => {
    const chart = JSON.stringify({
      data: {
        values: [
          { a: 'A', b: 1 },
          { a: 'B', b: 2 },
        ],
      },
      encoding: { x: { field: 'a' }, y: { field: 'b' } },
      mark: 'bar',
    });
    renderMarkdown('```json\n' + chart + '\n```', {}, CHARTS);
    expect(screen.getByTestId('victory-cartesian-chart')).toBeTruthy();
    expect(screen.getByText('A: 1')).toBeTruthy();
    expect(screen.getByText('B: 2')).toBeTruthy();
    expect(screen.queryByText('json')).toBeNull();

    renderMarkdown('```json\n{ "hello": "world" }\n```', {}, CHARTS);
    expect(screen.getByText('json')).toBeTruthy();
  });

  it('shows code as one plain text without a highlighter, and highlights it with the code plugin', () => {
    renderMarkdown('```js\nconst a = 1;\n```');
    expect(screen.getByText('const a = 1;')).toBeTruthy();
    expect(screen.queryByText('const')).toBeNull();

    renderMarkdown('```js\nconst a = 1;\n```', {}, [aiCodePlugin()]);
    expect(screen.getByText('const')).toBeTruthy();
  });

  it.each([
    ['lua', 'local x = 1', 'local'],
    ['scala', 'val x = 1', 'val'],
    ['hs', 'module Main where', 'module'],
    ['zsh', 'echo hi', 'echo'],
    ['Python', 'def f(): pass', 'def'],
    ['cobol', 'MOVE A TO B.', undefined],
  ])('highlights %s with the code plugin', (language, code, keyword) => {
    renderMarkdown('```' + language + '\n' + code + '\n```', {}, [
      aiCodePlugin(),
    ]);

    if (keyword) {
      expect(screen.getByText(keyword)).toBeTruthy();
    } else {
      expect(screen.getByText(code)).toBeTruthy();
    }
  });

  it('highlights a language the app adds to the code plugin, and none it does not', () => {
    renderMarkdown('```zig\nconst x = 1;\n```', {}, [aiCodePlugin()]);
    expect(screen.getByText('const x = 1;')).toBeTruthy();
    expect(screen.queryByText('const')).toBeNull();

    renderMarkdown('```zig\nconst x = 1;\n```', {}, [
      aiCodePlugin({ languages: [zig] }),
    ]);
    expect(screen.getByText('const')).toBeTruthy();
  });

  it("draws a block in a language an app's plugin names with its view, given the block as code to fall back on", () => {
    const Diagram = ({
      data,
      fallback,
      language,
    }: AIMarkdownCodeBlockProps) => (
      <RNView testID="diagram">
        <RNText>{`${language}: ${data}`}</RNText>
        {fallback}
      </RNView>
    );
    renderMarkdown('```Graph\na -> b\n```', {}, [
      { codeBlocks: { graph: Diagram } },
    ]);

    expect(screen.getByTestId('diagram')).toBeTruthy();
    expect(screen.getByText('Graph: a -> b')).toBeTruthy();
    expect(screen.getByText('a -> b')).toBeTruthy();
  });

  it("takes the last plugin's highlighter, and a later plugin's view of a language over an earlier one's", () => {
    const First = () => <RNText>first</RNText>;
    const Second = () => <RNText>second</RNText>;
    renderMarkdown('```py\nx = 1\n```', {}, [
      { codeBlocks: { py: First }, highlighter: () => <RNText>one</RNText> },
      { codeBlocks: { py: Second } },
    ]);
    expect(screen.getByText('second')).toBeTruthy();
    expect(screen.queryByText('first')).toBeNull();

    renderMarkdown('```sh\nls\n```', {}, [
      { highlighter: () => <RNText>one</RNText> },
      { highlighter: () => <RNText>two</RNText> },
    ]);
    expect(screen.getByText('two')).toBeTruthy();
  });

  it('sizes text from the design tokens, leaving headings and inline code their own size', () => {
    renderMarkdown('## Heading\n\nbody with `code`');

    const fontSizeOf = (text: string) =>
      StyleSheet.flatten(screen.getByText(text).props.style).fontSize;
    expect(fontSizeOf('body with ')).toBe(primitives.typographyFontSizeMd);
    // The size comes from the heading or inline code around the text.
    expect(fontSizeOf('Heading')).toBeUndefined();
    expect(fontSizeOf('code')).toBeUndefined();
  });

  it("takes the theme's markdown styles over its own, keeping the rest of each style", () => {
    render(
      <AgentThemeProvider
        style={{ markdown: { text: { color: 'rgb(1, 2, 3)' } } }}
      >
        <AIMarkdown>{'Themed'}</AIMarkdown>
      </AgentThemeProvider>,
    );

    expect(
      StyleSheet.flatten(screen.getByText('Themed').props.style),
    ).toMatchObject({
      color: 'rgb(1, 2, 3)',
      fontSize: primitives.typographyFontSizeMd,
    });
  });
  // Regression: a few hundred levels overflowed the stack in the parser or in React, past any
  // error boundary, and took the conversation down with them.
  it.each([
    ['quotes', `${'>'.repeat(3000)} deep`],
    ['emphasis', `${'**'.repeat(800)}x${'**'.repeat(800)}`],
  ])('shows Markdown that nests too deep (%s) as plain text', (_, text) => {
    const warn = jest
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);
    try {
      renderMarkdown(text);
      expect(screen.getByText(text)).toBeTruthy();
    } finally {
      warn.mockRestore();
    }
  });

  it('still renders Markdown that nests a few levels', () => {
    renderMarkdown('> outer\n>\n> > inner **bold *both***');
    expect(screen.getByText('outer')).toBeTruthy();
    expect(screen.getByText('both')).toBeTruthy();
    expect(screen.queryByText(/^>/)).toBeNull();
  });
});
