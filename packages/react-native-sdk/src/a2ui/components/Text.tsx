import { useContext } from 'react';
import { Text as NativeText, StyleSheet, type TextStyle } from 'react-native';
import { textOf } from '@stream-io/stream-agents/react/a2ui';

import type { A2UIComponentProps } from './types';

import { primitives } from '../../internal/tokens';
import { AIMarkdown } from '../../markdown/AIMarkdown';
import { useNativeA2UIEngine } from '../surface/context';
import { A2UILabelContext, useA2UITheme, usePalette } from './shared';

const HEADINGS: Record<string, TextStyle> = {
  h1: { fontSize: 28, fontWeight: '700', lineHeight: 34 },
  h2: { fontSize: 22, fontWeight: '700', lineHeight: 28 },
  h3: { fontSize: 20, fontWeight: '600', lineHeight: 25 },
  h4: {
    fontSize: primitives.typographyFontSizeLg,
    fontWeight: '700',
    lineHeight: 23,
  },
  h5: {
    fontSize: primitives.typographyFontSizeMd,
    fontWeight: '600',
    lineHeight: 21,
  },
};

export const Text = ({ props }: A2UIComponentProps) => {
  const theme = useA2UITheme();
  const engine = useNativeA2UIEngine();
  const label = useContext(A2UILabelContext);
  const palette = usePalette();
  const text = textOf(props.text);
  const variant = textOf(props.variant);
  if (label) return <NativeText style={label}>{text}</NativeText>;
  if (HEADINGS[variant]) {
    return (
      <NativeText
        accessibilityRole="header"
        style={[HEADINGS[variant], { color: palette.text }]}
      >
        {text}
      </NativeText>
    );
  }
  if (variant === 'caption') {
    return (
      <NativeText
        style={[
          styles.caption,
          { color: palette.secondaryText },
          theme.caption,
        ]}
      >
        {text}
      </NativeText>
    );
  }
  return (
    <AIMarkdown onLink={(url) => engine?.host.open(url)}>{text}</AIMarkdown>
  );
};

const styles = StyleSheet.create({
  caption: { fontSize: primitives.typographyFontSizeXs },
});
