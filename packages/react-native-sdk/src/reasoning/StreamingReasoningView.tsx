import {
  memo,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  I18nManager,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {
  makeMutable,
  runOnJS,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import {
  headingsAsBold,
  type ReasoningStateProps,
  splitReasoningParagraphs,
  useAIThinkingTurn,
  useReasoningState,
  useTextReveal,
} from '@stream-io/stream-agents/react';

import { useAIIcons } from '../icons';
import { FOLD_SPRING } from '../internal/motion';
import { Shimmer } from '../internal/Shimmer';
import { primitives } from '../internal/tokens';
import { AIMarkdown } from '../markdown/AIMarkdown';
import {
  useReplyLinkHandler,
  useReplyMarkdown,
} from '../message/ReplyMarkdown';
import { useAgentTranslation } from '../i18n';
import { type AgentTheme } from '../theme/types';
import { AgentThemeProvider, useAgentTheme } from '../theme/context';
import { type DeepPartial } from '../internal/types';

// Links open, and rules apply, as in the reply's text.
const ReasoningParagraph = memo(({ text }: { text: string }) => {
  const rules = useReplyMarkdown()?.rules;
  const onLink = useReplyLinkHandler();
  return (
    <AIMarkdown onLink={onLink} {...(rules ? { rules } : {})}>
      {headingsAsBold(text)}
    </AIMarkdown>
  );
});
ReasoningParagraph.displayName = 'ReasoningParagraph';

const REASONING_TEXT = {
  fontSize: primitives.typographyFontSizeSm,
  lineHeight: primitives.typographyLineHeightNormal,
};

const ReasoningPanel = ({
  isLive,
  maxHeight,
  text,
}: {
  isLive: boolean;
  maxHeight: number;
  text: string;
}) => {
  const shown = useTextReveal(text, isLive);
  const scrollerRef = useRef<ScrollViewInstance>(null);
  // Whether the reader is at the end, so new thoughts keep it there. A finished trace opens at
  // its start.
  const following = useRef(isLive);
  const { messageParts } = useAgentTheme();

  const onScroll = ({
    nativeEvent,
  }: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;
    following.current =
      contentOffset.y + layoutMeasurement.height >= contentSize.height - 24;
  };

  return (
    <ScrollView
      nestedScrollEnabled
      onContentSizeChange={() => {
        if (following.current)
          scrollerRef.current?.scrollToEnd({ animated: false });
      }}
      onScroll={onScroll}
      ref={scrollerRef}
      scrollEventThrottle={32}
      style={[{ maxHeight }, messageParts?.reasoning?.panel]}
    >
      {splitReasoningParagraphs(shown).map((paragraph, index) => (
        <ReasoningParagraph key={index} text={paragraph} />
      ))}
    </ScrollView>
  );
};

/**
 * A round of the model's thinking, as `ReasoningStateProps` takes it: blank lines in its text
 * separate paragraphs, and Markdown is rendered. `MessageList` passes the message's id with
 * `stepKey`, since `part.id` is only unique within a message.
 */
export type StreamingReasoningViewProps = ReasoningStateProps & {
  /** How tall the reasoning grows, in points, before it scrolls. 260 by default. */
  readonly maxExpandedHeight?: number | undefined;
  /** A note under the open reasoning, such as how long it is kept. */
  readonly footnote?: ReactNode | undefined;
};

// A spring with a response of 0.45 and a damping fraction of 0.95: a stiffness of
// (2π / 0.45)² and a damping of 2 × 0.95 × √stiffness. With Reduce Motion it folds at once.
// The chevron turns with the fold.
const FoldChevron = ({
  children,
  progress,
}: {
  children: ReactNode;
  progress: SharedValue<number>;
}) => {
  const style = useAnimatedStyle(() => ({
    transform: [
      { rotate: `${progress.value * (I18nManager.isRTL ? -90 : 90)}deg` },
    ],
  }));
  return <Animated.View style={style}>{children}</Animated.View>;
};

// The open reasoning, which springs open and folded with `progress`, and says when it has folded.
const Fold = ({
  children,
  expanded,
  onFolded,
  progress,
  step,
}: {
  children: ReactNode;
  expanded: boolean;
  onFolded: (mounted: false) => void;
  progress: SharedValue<number>;
  step: string | undefined;
}) => {
  const panelHeight = useSharedValue(0);
  useEffect(() => {
    progress.value = withSpring(expanded ? 1 : 0, FOLD_SPRING, (finished) => {
      if (finished && !expanded) runOnJS(onFolded)(false);
    });
  }, [expanded, onFolded, progress, step]);
  const style = useAnimatedStyle(() => ({
    height: panelHeight.value * progress.value,
    opacity: progress.value,
  }));
  return (
    <Animated.View
      accessibilityElementsHidden={!expanded}
      importantForAccessibility={expanded ? 'auto' : 'no-hide-descendants'}
      style={[styles.fold, style]}
    >
      <View
        onLayout={({ nativeEvent }) => {
          panelHeight.value = nativeEvent.layout.height;
        }}
        style={styles.panel}
      >
        {children}
      </View>
    </Animated.View>
  );
};

/**
 * A round of the model's thinking: a header that counts the seconds while it thinks ("Thinking…
 * 7s") and says how long it thought once done ("Thought for 12s"), over the thinking itself,
 * which streams into view while the model thinks and folds away when it is done. Pressing the
 * header opens or folds it. In a `MessageList` that showed the agent thinking, the reply's first
 * round takes over that thinking: its seconds count from when the question was asked.
 */
export const StreamingReasoningView = ({
  footnote,
  maxExpandedHeight = 260,
  ...props
}: StreamingReasoningViewProps) => {
  const { language, t } = useAgentTranslation();
  const theme = useAgentTheme();
  const { Chevron, Reasoning } = useAIIcons();
  const { colors, messageParts } = theme;
  const reasoningStyle = messageParts?.reasoning;
  const {
    expanded,
    isNewStep,
    isThinking,
    opensAtFirst,
    showsFootnote,
    step,
    summary,
    text,
    title,
    toggle,
  } = useReasoningState(props, t, language);

  // The panel shrinks in place as it folds, so what is below it glides up rather than jumps, and
  // goes once folded. Live reasoning joins at no height and unfolds; a finished trace that opens
  // with the round shows at once.
  const [mounted, setMounted] = useState(opensAtFirst);
  // How far the fold is open, made the first time the round opens: most rounds, such as those of
  // replies from history, are never opened, and a list that scrolls fast mounts them all the time.
  const [startsOpen, setStartsOpen] = useState(
    () => opensAtFirst && !isThinking,
  );
  const progressRef = useRef<SharedValue<number>>(undefined);

  // Another round, such as another reply's when a list reuses this view: the fold starts again
  // from it, as a view mounted for it would.
  if (isNewStep) {
    setMounted(opensAtFirst);
    setStartsOpen(opensAtFirst && !isThinking);
  }
  useLayoutEffect(() => {
    if (progressRef.current) progressRef.current.value = startsOpen ? 1 : 0;
  }, [step, startsOpen]);

  // Not while this render is for the round shown before: it renders again for the new one at once.
  if (!isNewStep && expanded && !mounted) setMounted(true);
  if (!isNewStep && mounted && !progressRef.current) {
    progressRef.current = makeMutable(startsOpen ? 1 : 0);
  }
  const progress = progressRef.current;

  // The reasoning reads in the secondary colour, a little smaller than an answer.
  const panelStyle = useMemo<DeepPartial<AgentTheme>>(
    () => ({
      markdown: {
        paragraph: { marginBottom: 4, marginTop: 4 },
        listItemBullet: REASONING_TEXT,
        listItemNumber: REASONING_TEXT,
        text: {
          color: colors.textSecondary,
          ...REASONING_TEXT,
        },
      },
    }),
    [colors.textSecondary],
  );

  return (
    <View style={reasoningStyle?.container} testID="ai-reasoning">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={toggle}
        style={[styles.header, reasoningStyle?.header]}
      >
        <Shimmer active={isThinking} style={styles.lead}>
          <Reasoning color={colors.textSecondary} />
          <Text
            style={[
              styles.title,
              { color: colors.textSecondary },
              reasoningStyle?.title,
            ]}
          >
            {title}
          </Text>
        </Shimmer>
        {summary && !isThinking && !expanded ? (
          <Text
            numberOfLines={1}
            style={[
              styles.summary,
              { color: colors.textTertiary },
              reasoningStyle?.summary,
            ]}
          >
            {summary}
          </Text>
        ) : null}
        {progress ? (
          <FoldChevron progress={progress}>
            <Chevron color={colors.textTertiary} />
          </FoldChevron>
        ) : (
          <Chevron color={colors.textTertiary} />
        )}
      </Pressable>
      {progress && mounted && text !== '' ? (
        <Fold
          expanded={expanded}
          onFolded={setMounted}
          progress={progress}
          step={step}
        >
          <AgentThemeProvider style={panelStyle}>
            <View
              style={[
                styles.rule,
                { borderStartColor: colors.borderCoreStrong },
                reasoningStyle?.rule,
              ]}
            >
              <ReasoningPanel
                isLive={isThinking}
                maxHeight={maxExpandedHeight}
                text={text}
              />
            </View>
            {footnote && showsFootnote ? footnote : null}
          </AgentThemeProvider>
        </Fold>
      ) : null}
    </View>
  );
};

export type AIThinkingViewProps = {
  /** When the thinking began (`Date.now()`). In a `MessageList`, when the question was asked. */
  readonly since?: number | undefined;
};

/**
 * The agent thinking before its reply shows anything: a header that counts the seconds. In a
 * `MessageList`, the reply's first round of thinking takes over its seconds.
 */
export const AIThinkingView = ({ since }: AIThinkingViewProps) => {
  const turn = useAIThinkingTurn();
  const start = since ?? (turn ? turn.clock.start(turn.key) : undefined);
  return (
    <StreamingReasoningView
      isThinking
      since={start}
      stepKey={start === undefined ? undefined : `thinking:${start}`}
      text=""
    />
  );
};

const styles = StyleSheet.create({
  fold: { overflow: 'hidden' },
  header: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    flexDirection: 'row',
    gap: primitives.spacingXs,
    maxWidth: '100%',
  },
  lead: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: primitives.spacingXs,
  },
  panel: {
    left: 0,
    paddingTop: primitives.spacingXs,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  rule: { borderStartWidth: 2, paddingStart: primitives.spacingSm },
  summary: { flexShrink: 1, fontSize: primitives.typographyFontSizeSm },
  title: {
    fontSize: primitives.typographyFontSizeSm,
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightNormal,
  },
});
