import { previewMessage } from '@stream-io/stream-agents/chat';
import { render, renderHook, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import type { ReactTestInstance } from 'react-test-renderer';

import { UserMessageItem } from '../src/message/UserMessageItem';
import { AgentThemeProvider, useAgentTheme } from '../src/theme/context';
import { darkAgentTheme, defaultAgentTheme } from '../src/theme/create';
import { mergeAgentTheme } from '../src/theme/merge';

// The colors an app changes for dark mode.
const dark = {
  colors: {
    backgroundCoreElevation1: '#050509',
    messageBubbleBgOutgoing: '#27272F',
    messageBubbleTextOutgoing: '#FFFFFF',
  },
};

// The first color drawn behind a piece of text, from the views around it.
const backgroundOf = (node: ReactTestInstance) => {
  for (let at: ReactTestInstance | null = node; at; at = at.parent) {
    const color = StyleSheet.flatten(at.props.style)?.backgroundColor;
    if (color !== undefined) return color;
  }
  return undefined;
};

describe('theme', () => {
  it('is the default theme without a provider', () => {
    const { result } = renderHook(() => useAgentTheme());

    expect(result.current).toBe(defaultAgentTheme);
  });

  it('merges a style deep, without changing the default theme', () => {
    const merged = mergeAgentTheme({
      colors: { accentPrimary: 'red' },
      composer: { secondaryButtonBackground: '#123456' },
    });

    expect(merged.colors.accentPrimary).toBe('red');
    expect(merged.colors.textPrimary).toBe('#1a1b25');
    expect(merged.composer.secondaryButtonBackground).toBe('#123456');
    // A part drawn in a palette color follows it.
    expect(merged.composer.primaryButtonBackground).toBe('red');
    // The section's other parts stay.
    expect(merged.composer.textInput).toEqual(
      defaultAgentTheme.composer.textInput,
    );
    expect(defaultAgentTheme.colors.accentPrimary).toBe('#005fff');
    expect(defaultAgentTheme.composer.secondaryButtonBackground).toBe(
      '#ebeef1',
    );
  });

  it("merges a provider's style over the provider around it", () => {
    const { result } = renderHook(() => useAgentTheme(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <AgentThemeProvider style={{ colors: { textTertiary: 'blue' } }}>
          <AgentThemeProvider style={{ colors: { accentError: 'pink' } }}>
            {children}
          </AgentThemeProvider>
        </AgentThemeProvider>
      ),
    });

    expect(result.current.colors.textTertiary).toBe('blue');
    expect(result.current.colors.accentError).toBe('pink');
  });

  it('starts from a whole theme instead of the provider around it, with the style over it', () => {
    const whole = mergeAgentTheme({ colors: { textTertiary: 'green' } });
    const { result } = renderHook(() => useAgentTheme(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <AgentThemeProvider
          style={{ colors: { textTertiary: 'blue', accentError: 'pink' } }}
        >
          <AgentThemeProvider
            style={{ colors: { textPrimary: '#111111' } }}
            theme={whole}
          >
            {children}
          </AgentThemeProvider>
        </AgentThemeProvider>
      ),
    });

    expect(result.current.colors.textTertiary).toBe('green');
    expect(result.current.colors.accentError).toBe('#d90d10');
    expect(result.current.colors.textPrimary).toBe('#111111');
  });

  it("draws the conversation's parts in the app's palette when it changes it, as for dark mode", () => {
    const merged = mergeAgentTheme({
      ...dark,
      suggestions: { title: '#FF0000' },
    });

    expect(merged.message?.userMessageBackground).toBe('#27272F');
    expect(merged.message?.userMessageText).toBe('#FFFFFF');
    expect(merged.conversation?.scrollButtonBackground).toBe('#050509');
    // A part the style sets keeps its own; one drawn in a color it left alone keeps the design's.
    expect(merged.suggestions?.title).toBe('#FF0000');
    expect(merged.chatOptions?.chipText).toBe('#005fff');
    // Without palette changes, the design's own colors stay, not the palette's.
    expect(
      mergeAgentTheme({ conversation: {} }).message?.userMessageBackground,
    ).toBe('#e3edff');
  });

  it("draws the person's bubble in the theme's colors", () => {
    const question = previewMessage({ id: 'q1', role: 'user', text: 'Hi' });
    render(
      <AgentThemeProvider style={dark}>
        <UserMessageItem attachments={[]} message={question} text="Hi" />
      </AgentThemeProvider>,
    );

    const text = screen.getByText('Hi');
    expect(StyleSheet.flatten(text.props.style).color).toBe('#FFFFFF');
    expect(backgroundOf(text)).toBe('#27272F');
  });

  it('draws every part of the dark theme in the dark palette', () => {
    expect(darkAgentTheme.colors.textPrimary).toBe('#f8f8f8');
    expect(darkAgentTheme.composer.background).toBe('#1c1c1c');
    expect(darkAgentTheme.composer.primaryButtonIcon).toBe('#ffffff');
    expect(darkAgentTheme.composer.removeControlBackground).toBe('#ffffff');
    expect(darkAgentTheme.message?.userMessageBackground).toBe('#142f63');
    expect(darkAgentTheme.message?.userMessageText).toBe('#f3f7ff');
    expect(darkAgentTheme.suggestions?.iconBackground).toBe('#142f63');
    expect(darkAgentTheme.voiceVisualization?.colors).toEqual(['#4586ff']);
    // The light theme keeps its own.
    expect(defaultAgentTheme.composer.background).toBe('#ffffff');
  });

  it("rounds the person's bubble as the theme's shapes say", () => {
    const question = previewMessage({ id: 'q2', role: 'user', text: 'Hey' });
    render(
      <AgentThemeProvider style={{ shapes: { userBubble: 0 } }}>
        <UserMessageItem attachments={[]} message={question} text="Hey" />
      </AgentThemeProvider>,
    );

    const bubble = screen.getByText('Hey').parent?.parent;
    expect(StyleSheet.flatten(bubble?.props.style).borderRadius).toBe(0);
    expect(defaultAgentTheme.shapes.userBubble).toBe(20);
  });
});
