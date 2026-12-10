import React, {
  Fragment,
  type PropsWithChildren,
  type ReactNode,
  useMemo,
} from 'react';
import { Platform } from 'react-native';

import './prism-config';

// Imported by file: Metro does not tree-shake, so the package index (every highlighter variant)
// and Prism's full build (every language it knows) would all be bundled.
import SyntaxHighlighterPrism from 'react-syntax-highlighter/dist/esm/prism-light';
import prismDefaultStyle from 'react-syntax-highlighter/dist/esm/styles/prism/prism';

import './languages';

import type {
  NativeSyntaxHighlighterProps,
  SyntaxHighlighterStylesheet,
} from './types';
import {
  DEFAULT_FONT_SIZE,
  generateNewStylesheet,
  nativeRenderer,
} from './utils/renderer';

const Passthrough = ({ children }: { children?: ReactNode }) => (
  <Fragment>{children}</Fragment>
);

export const SyntaxHighlighter = ({
  fontFamily = Platform.OS === 'ios' ? 'Courier' : 'monospace',
  fontSize = DEFAULT_FONT_SIZE,
  children,
  style = prismDefaultStyle,
  PreTag = Passthrough,
  CodeTag = Passthrough,
  ...rest
}: PropsWithChildren<NativeSyntaxHighlighterProps>) => {
  const { transformedStyle, defaultColor } = useMemo(
    () => generateNewStylesheet({ stylesheet: style }),
    [style],
  );
  const renderer = useMemo(
    () =>
      nativeRenderer({
        defaultColor: defaultColor as string,
        fontFamily,
        fontSize,
      }),
    [defaultColor, fontFamily, fontSize],
  );

  return (
    <SyntaxHighlighterPrism
      PreTag={PreTag}
      CodeTag={CodeTag}
      {...rest}
      style={transformedStyle as SyntaxHighlighterStylesheet}
      horizontal={true}
      renderer={renderer}
    >
      {children}
    </SyntaxHighlighterPrism>
  );
};
