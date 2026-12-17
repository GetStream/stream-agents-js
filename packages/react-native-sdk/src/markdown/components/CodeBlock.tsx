import React, { useCallback, useMemo } from 'react';
import {
  Platform,
  Pressable,
  type PressableProps,
  processColor,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useStableCallback } from '@stream-io/stream-agents/react';

import { setClipboardString } from '../../internal/clipboard';
import { androidCodeLineHeight, CODE_FONT_SIZE } from '../../internal/codeText';
import { primitives } from '../../internal/tokens';
import { PerfText } from '../../native/PerfText';
import { useAgentTranslation } from '../../i18n';
import { MarkdownReactiveScrollView } from '../MarkdownReactiveScrollView';
import { useMarkdownPlugins } from '../plugins';
import type { MarkdownComponentProps, RuleRenderFunction } from '../types';

export const CodeBlockCopyButton = ({
  onPress,
}: {
  onPress?: PressableProps['onPress'];
}) => {
  const { t } = useAgentTranslation();
  return (
    <Pressable
      accessibilityLabel={t('common.copy.label', 'Copy')}
      accessibilityRole="button"
      style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}
      onPress={onPress}
    >
      <Text style={{ fontSize: primitives.typographyFontSizeSm }}>
        {'\u29C9'}
      </Text>
    </Pressable>
  );
};

/**
 * Code with no highlighting. On Android it is drawn by the same native view as highlighted code,
 * so every block in a reply has the same line spacing.
 */
const PlainCode = ({ code, color }: { code: string; color: unknown }) =>
  Platform.OS === 'android' ? (
    <PerfText
      text={code}
      ranges={[
        {
          start: 0,
          end: code.length,
          color: processColor(color as string) as number,
        },
      ]}
      fontSize={CODE_FONT_SIZE}
      lineHeight={androidCodeLineHeight(CODE_FONT_SIZE)}
    />
  ) : (
    code
  );

const areEqual = (prev: MarkdownComponentProps, next: MarkdownComponentProps) =>
  prev.node.content === next.node.content;

export const CodeBlock = React.memo(function CodeBlockView({
  styles,
  node,
}: MarkdownComponentProps) {
  const text = useMemo(() => node.content?.trim() ?? '', [node.content]);
  const language = node.lang ?? '';
  const { codeBlocks, highlighter: Highlighter } = useMarkdownPlugins();

  const copyText = useStableCallback(() => {
    if (setClipboardString) {
      setClipboardString(text);
    }
  });

  // Copied with the app's clipboard package; without one, there is nothing to offer.
  const CodeBlockHeader = useCallback(
    () => (
      <View style={styles.codeBlockHeaderContainer}>
        <Text style={styles.codeBlockHeaderTitle}>{node.lang}</Text>
        {setClipboardString ? <CodeBlockCopyButton onPress={copyText} /> : null}
      </View>
    ),
    [styles, node.lang, copyText],
  );

  const code = (
    <View style={styles.codeBlockWrapper}>
      <CodeBlockHeader />
      <MarkdownReactiveScrollView>
        <View style={styles.codeBlockContainer}>
          <Text style={styles.codeBlock}>
            {Highlighter && language ? (
              <Highlighter code={text} language={language} />
            ) : (
              <PlainCode
                code={text}
                color={StyleSheet.flatten(styles.codeBlock)?.color}
              />
            )}
          </Text>
        </View>
      </MarkdownReactiveScrollView>
    </View>
  );

  // A block in a language a plugin draws, such as a chart, is drawn by it, with the code to fall
  // back on when it can't.
  const BlockView = language ? codeBlocks[language.toLowerCase()] : undefined;
  if (BlockView) {
    return <BlockView data={text} fallback={code} language={language} />;
  }

  return code;
}, areEqual);

export const renderCodeBlock: RuleRenderFunction = ({
  node,
  output,
  state,
  styles,
}) => (
  <CodeBlock
    key={state.key}
    node={node}
    output={output}
    state={state}
    styles={styles}
  />
);
