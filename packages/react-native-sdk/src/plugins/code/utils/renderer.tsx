import React from 'react';
import { Platform, Text } from 'react-native';

import type {
  RendererNode,
  RendererProps,
  SyntaxHighlighterProps,
} from 'react-syntax-highlighter';
import { createStyleObject } from 'react-syntax-highlighter/dist/esm/create-element';

import { cssToRNTextStyle } from './converter';

import {
  CODE_FONT_SIZE,
  androidCodeLineHeight,
} from '../../../internal/codeText';
import { AndroidNativeRenderer } from '../AndroidNativeRenderer';
import type { RNSheet, RNStyle, SyntaxHighlighterStylesheet } from '../types';

// Code reads at the footnote size.
export const DEFAULT_FONT_SIZE = CODE_FONT_SIZE;

export const generateNewStylesheet = ({
  stylesheet,
}: {
  stylesheet: SyntaxHighlighterStylesheet;
}) => {
  const sheet = Array.isArray(stylesheet) ? stylesheet[0] : stylesheet;

  const transformedStyle = Object.entries(sheet ?? {}).reduce<RNSheet>(
    (newStylesheet, [className, style]) => {
      const rn = cssToRNTextStyle(style);

      newStylesheet[className] = rn as RNStyle;
      return newStylesheet;
    },
    {},
  );

  const topLevel = transformedStyle['pre[class*="language-"]'] as RNStyle;

  const defaultColor = (topLevel && topLevel.color) || '#000';

  return { transformedStyle, defaultColor };
};

export const createChildren = ({
  stylesheet,
  fontSize,
  fontFamily,
}: {
  stylesheet: RendererProps['stylesheet'];
  fontSize?: number | undefined;
  fontFamily?: string | undefined;
}) => {
  let childrenCount = 0;
  return (children: RendererNode['children'], defaultColor: string) => {
    childrenCount += 1;
    return (children ?? []).map((child, i) =>
      createNativeElement({
        node: child,
        stylesheet,
        key: `code-segment-${childrenCount}-${i}`,
        defaultColor,
        fontSize,
        fontFamily,
      }),
    );
  };
};

export const createNativeElement = ({
  node,
  stylesheet,
  key,
  defaultColor,
  fontFamily,
  fontSize = DEFAULT_FONT_SIZE,
}: {
  node: RendererNode;
  stylesheet: RendererProps['stylesheet'];
  key: string;
  defaultColor: string;
  fontFamily?: string | undefined;
  fontSize?: number | undefined;
}) => {
  const { properties, type, tagName: TagName, value } = node;
  const startingStyle = { fontFamily, fontSize };
  if (type === 'text') {
    return (
      <Text
        key={key}
        style={Object.assign({ color: defaultColor }, startingStyle)}
      >
        {value}
      </Text>
    );
  } else if (TagName) {
    const childrenFactory = createChildren({
      stylesheet,
      fontSize,
      fontFamily,
    });
    const style = properties
      ? createStyleObject(
          properties.className,
          Object.assign(
            { color: defaultColor },
            properties.style,
            startingStyle,
          ),
          stylesheet,
        )
      : {};
    const children = childrenFactory(
      node.children,
      style.color || defaultColor,
    );
    return (
      <Text key={key} style={style}>
        {children}
      </Text>
    );
  }
  return null;
};

export const nativeRenderer = ({
  defaultColor,
  fontFamily,
  fontSize = DEFAULT_FONT_SIZE,
}: {
  defaultColor: string;
  fontFamily?: string | undefined;
  fontSize?: number | undefined;
}): SyntaxHighlighterProps['renderer'] => {
  return function NativeRenderer({ rows, stylesheet }) {
    return Platform.OS === 'android' ? (
      <AndroidNativeRenderer
        rows={rows}
        stylesheet={stylesheet}
        defaultColor={defaultColor}
        fontFamily={fontFamily}
        fontSize={fontSize}
        lineHeight={androidCodeLineHeight(fontSize)}
      />
    ) : (
      rows.map((node, i) =>
        createNativeElement({
          node,
          stylesheet,
          key: `code-segment-${i}`,
          defaultColor,
          fontFamily,
          fontSize,
        }),
      )
    );
  };
};
