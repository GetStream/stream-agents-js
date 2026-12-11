import { render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Platform, StyleSheet, Text } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import type { RendererNode } from 'react-syntax-highlighter';

import { SyntaxHighlighter } from '../src/plugins/code/SyntaxHighlighter';
import { cssToRNTextStyle } from '../src/plugins/code/utils/converter';
import { flattenRowsToTextAndColorRanges } from '../src/plugins/code/utils/flatten-nodes';
import { generateNewStylesheet } from '../src/plugins/code/utils/renderer';

// Android's native text view, standing in as a view that shows what it was given.
jest.mock('../src/native/PerfText', () => {
  const { View } = require('react-native');
  return {
    PerfText: (props: object) => <View testID="perf-text" {...props} />,
  };
});

const setPlatform = (os: typeof Platform.OS) =>
  Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os });

// The code scrolls sideways with a gesture, as in an app with gesture handler's root.
const renderInGestureRoot = (children: ReactNode) =>
  render(<GestureHandlerRootView>{children}</GestureHandlerRootView>);

describe('SyntaxHighlighter', () => {
  const originalOS = Platform.OS;

  afterEach(() => {
    setPlatform(originalOS);
  });

  it('converts web CSS, the font shorthand and em units included, into React Native text styles', () => {
    expect(
      cssToRNTextStyle({
        color: '#fff',
        font: 'italic bold 14px/20px "Fira Code", monospace',
        letterSpacing: '0.5em',
        overflow: 'auto',
      }),
    ).toEqual({
      color: '#fff',
      fontFamily: 'Fira Code',
      fontSize: 14,
      fontStyle: 'italic',
      fontWeight: 'bold',
      letterSpacing: 8,
      lineHeight: 20,
      overflow: 'scroll',
    });
    expect(
      cssToRNTextStyle(
        { fontSize: '1.5em', lineHeight: 'nope' },
        { baseFontSize: 10 },
      ),
    ).toEqual({
      fontSize: 15,
    });
  });

  it('flattens highlighted rows into one text, merging neighbouring runs of one colour into one range', () => {
    const { defaultColor, transformedStyle } = generateNewStylesheet({
      stylesheet: {
        'pre[class*="language-"]': { color: '#111111' },
        keyword: { color: '#ff0000' },
      },
    });
    expect(defaultColor).toBe('#111111');

    const rows = [
      [
        {
          children: [{ type: 'text', value: 'const' }],
          properties: { className: ['token', 'keyword'] },
          tagName: 'span',
          type: 'element',
        },
        { type: 'text', value: ' a' },
        { type: 'text', value: ' = 1;' },
      ],
      [{ type: 'text', value: 'next' }],
    ] as unknown as RendererNode[];

    const { ranges, text } = flattenRowsToTextAndColorRanges(rows, {
      // A color string, as the highlighter's themes give it.
      defaultColor: defaultColor as string,
      // The renderer passes the converted stylesheet through react-syntax-highlighter untyped.
      stylesheet: transformedStyle as unknown as Parameters<
        typeof flattenRowsToTextAndColorRanges
      >[1]['stylesheet'],
    });

    expect(text).toBe('const a = 1;\nnext');
    // Colours are the ints the native view takes: 0xAARRGGBB.
    expect(ranges).toEqual([
      { color: 0xffff0000, end: 5, start: 0 },
      { color: 0xff111111, end: 12, start: 5 },
      { color: 0xff111111, end: 17, start: 13 },
    ]);
  });

  it("joins rows that end with their own newline, as Prism's do, without a blank line between", () => {
    const rows = [
      [{ type: 'text', value: 'x = 1\n' }],
      [{ type: 'text', value: 'y = 2' }],
    ] as unknown as RendererNode[];

    const { text } = flattenRowsToTextAndColorRanges(rows, {
      defaultColor: '#000000',
      stylesheet: {},
    });

    expect(text).toBe('x = 1\ny = 2');
  });

  it('renders each token as its own nested Text on iOS', () => {
    setPlatform('ios');
    renderInGestureRoot(
      <SyntaxHighlighter language="javascript">
        {'const a = 1;'}
      </SyntaxHighlighter>,
    );

    expect(screen.getByText('const')).toBeTruthy();
    expect(screen.queryByTestId('perf-text')).toBeNull();
  });

  it.each(['ts', 'py', 'sh', 'kt', 'yml'])(
    'highlights a language named by its alias, %s',
    (language) => {
      setPlatform('ios');
      renderInGestureRoot(
        <SyntaxHighlighter language={language}>
          {'const answer = 42'}
        </SyntaxHighlighter>,
      );

      expect(
        screen
          .UNSAFE_getAllByType(Text)
          .some((node) => StyleSheet.flatten(node.props.style)?.color),
      ).toBe(true);
      expect(screen.UNSAFE_getAllByType(Text).length).toBeGreaterThan(2);
    },
  );

  it('shows a language it does not highlight as its text, in one run', () => {
    setPlatform('ios');
    renderInGestureRoot(
      <SyntaxHighlighter language="cobol">{'MOVE A TO B.'}</SyntaxHighlighter>,
    );

    expect(screen.getByText('MOVE A TO B.')).toBeTruthy();
  });

  it('renders the whole block as one native text on Android, with its colours', () => {
    setPlatform('android');
    renderInGestureRoot(
      <SyntaxHighlighter language="javascript">
        {'const a = 1;'}
      </SyntaxHighlighter>,
    );

    const perfText = screen.getByTestId('perf-text');
    expect(perfText.props.text).toBe('const a = 1;');
    expect(perfText.props.ranges.length).toBeGreaterThan(1);
    expect(screen.queryByText('const')).toBeNull();
  });
});
