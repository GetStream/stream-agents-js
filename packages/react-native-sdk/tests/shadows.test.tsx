import { render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { Platform, StyleSheet, Text, type ViewStyle } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import type { ReactTestInstance } from 'react-test-renderer';

import { MovingCard } from '../src/composer/suggestions/MovingCard';
import { ConversationMenu } from '../src/history/ConversationMenu';
import { HistoryButton } from '../src/history/HistoryButton';
import type { AIIcon } from '../src/icons';
import { ScrollToLatestButton } from '../src/session/message-list/ScrollToLatestButton';
import { AgentThemeProvider } from '../src/theme/context';
import { darkAgentTheme, defaultAgentTheme } from '../src/theme/create';
import type { AgentTheme } from '../src/theme/types';

const nothing = () => {};
const Icon: AIIcon = () => null;
const box = { height: 100, width: 300, x: 0, y: 0 };

const Card = () => {
  const motion = {
    cover: useSharedValue(box),
    heights: useSharedValue<readonly number[]>([72]),
    listTop: useSharedValue(0),
    progress: useSharedValue(0),
    scrollY: useSharedValue(0),
    stack: useSharedValue(box),
  };
  return (
    <MovingCard
      card={{ prompt: 'Plan a trip', title: 'Plan a trip' }}
      compactWidth={300}
      Content={() => <Text>Plan a trip</Text>}
      contentWidth={300}
      index={0}
      motion={motion}
      onMeasure={nothing}
      onPress={undefined}
    />
  );
};

const RAISED: readonly (readonly [string, ReactElement, number])[] = [
  ['a suggestion card', <Card key="card" />, 0.14],
  [
    'the button back to the latest message',
    <ScrollToLatestButton key="latest" scrollToLatest={nothing} />,
    0.14,
  ],
  [
    "the history's floating button",
    <HistoryButton
      floating
      Icon={Icon}
      key="history"
      label="History"
      onPress={nothing}
    />,
    0.12,
  ],
  [
    "a conversation's menu",
    <ConversationMenu
      anchor={{ bottom: 0, left: 0, right: 0 }}
      isPinned={false}
      key="menu"
      onClose={nothing}
      onDelete={nothing}
      onPin={nothing}
      onRename={nothing}
    />,
    0.16,
  ],
];

const shadowOf = (
  view: ReactElement,
  { style = {}, theme }: { style?: object; theme: AgentTheme },
): ViewStyle => {
  render(
    <AgentThemeProvider style={style} theme={theme}>
      {view}
    </AgentThemeProvider>,
  );
  const styleOf = (node: ReactTestInstance) =>
    StyleSheet.flatten(node.props.style) as ViewStyle | undefined;
  const [raised] = screen.UNSAFE_root.findAll(
    (node) =>
      typeof node.type === 'string' && styleOf(node)?.elevation !== undefined,
  );
  if (!raised) throw new Error('Nothing in it is raised');
  return styleOf(raised) ?? {};
};

afterEach(() => jest.restoreAllMocks());

// Android draws a shadow from its elevation and one color, and ignores its opacity.
describe.each(RAISED)('the shadow of %s', (_, view, opacity) => {
  it("is the design system's lighter one on Android in the light", () => {
    jest.replaceProperty(Platform, 'OS', 'android');

    expect(shadowOf(view, { theme: defaultAgentTheme }).shadowColor).toBe(
      'rgba(0, 0, 0, 0.45)',
    );
  });

  it('stays black on Android in the dark', () => {
    jest.replaceProperty(Platform, 'OS', 'android');

    expect(shadowOf(view, { theme: darkAgentTheme }).shadowColor).toBe(
      '#000000',
    );
  });

  it('keeps its color and opacity on iOS, where the two multiply', () => {
    const shadow = shadowOf(view, { theme: defaultAgentTheme });

    expect(shadow.shadowColor).toBe('#000000');
    expect(shadow.shadowOpacity).toBe(opacity);
  });
});

it("draws the shadows in a style's own shadow color on Android", () => {
  jest.replaceProperty(Platform, 'OS', 'android');

  expect(
    shadowOf(<ScrollToLatestButton scrollToLatest={nothing} />, {
      style: { colors: { shadowColor: '#123456' } },
      theme: defaultAgentTheme,
    }).shadowColor,
  ).toBe('#123456');
});
