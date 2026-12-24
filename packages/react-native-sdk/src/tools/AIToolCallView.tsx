import type { AIToolCall } from '@stream-io/stream-agents/chat';
import { StyleSheet, Text, View } from 'react-native';
import {
  formatCallDuration,
  isToolCallWaiting,
  toolCallDetail,
  useToolCallElapsed,
} from '@stream-io/stream-agents/react';

import { useAIIcons } from '../icons';
import { Shimmer } from '../internal/Shimmer';
import { Spinner } from '../internal/Spinner';
import { primitives } from '../internal/tokens';
import { useAgentTranslation } from '../i18n';
import { useAgentTheme } from '../theme/context';

export type AIToolCallViewProps = {
  readonly part: AIToolCall;
};

/**
 * One tool call of a reply, as a card: what it is doing, how it is going, and how long it has run,
 * ticking while it runs and fixed once it is done. One the person declined only says so.
 */
export const AIToolCallView = ({ part }: AIToolCallViewProps) => {
  const { language, t } = useAgentTranslation();
  const { colors, messageParts } = useAgentTheme();
  const { Cancelled, Check, Declined, Failed, HandRaised, Key } = useAIIcons();
  const elapsedMs = useToolCallElapsed(part);
  const style = messageParts?.toolCall;

  if (
    part.approval?.decision === 'declined' ||
    part.authorization?.status === 'declined'
  ) {
    return (
      <View
        style={[
          styles.declined,
          {
            backgroundColor: colors.backgroundCoreSurfaceSubtle,
            borderColor: colors.borderCoreSubtle,
          },
          style?.declined,
        ]}
        testID="ai-tool-call"
      >
        <Declined color={colors.textSecondary} />
        <Text
          style={[
            styles.detail,
            { color: colors.textSecondary },
            style?.declinedText,
          ]}
        >
          {t('toolCall.status.declined.label', 'Declined')}
        </Text>
      </View>
    );
  }

  // A status this package doesn't know reads as still in progress.
  const [icon, status] = (() => {
    switch (part.status) {
      case 'awaiting_approval':
        return [<HandRaised color={colors.accentPrimary} key="" size={20} />];
      case 'awaiting_authorization':
        return [<Key color={colors.accentPrimary} key="" size={20} />];
      case 'completed':
        return [
          <Check
            color={messageParts?.successColor ?? colors.accentSuccess}
            key=""
            size={20}
          />,
          t('toolCall.status.completed.label', 'Done'),
        ];
      case 'failed':
        return [<Failed color={colors.accentError} key="" size={20} />];
      case 'cancelled':
        return [<Cancelled color={colors.textTertiary} key="" size={20} />];
      default:
        return [
          <Spinner
            color={messageParts?.spinnerColor ?? colors.accentPrimary}
            key=""
            track={colors.borderCoreDefault}
          />,
          t('toolCall.status.running.label', 'Running'),
        ];
    }
  })();

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.backgroundCoreElevation1,
          borderColor: colors.borderCoreSubtle,
        },
        style?.container,
      ]}
      testID="ai-tool-call"
    >
      <View style={styles.icon}>{icon}</View>
      <View style={styles.text}>
        <Shimmer
          active={isToolCallWaiting(part)}
          background={colors.backgroundCoreElevation1}
          style={styles.titleShimmer}
        >
          <Text
            style={[styles.title, { color: colors.textPrimary }, style?.title]}
          >
            {part.title}
          </Text>
        </Shimmer>
        <Text
          numberOfLines={2}
          style={[
            styles.detail,
            {
              color:
                part.status === 'failed'
                  ? colors.accentError
                  : colors.textSecondary,
            },
            style?.detail,
          ]}
        >
          {toolCallDetail(part, t) ?? status}
          {status !== undefined && elapsedMs !== undefined ? (
            <Text style={style?.duration}>
              {` · ${formatCallDuration(elapsedMs / 1000, language)}`}
            </Text>
          ) : null}
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'flex-start',
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    gap: primitives.spacingSm,
    paddingHorizontal: primitives.spacingMd,
    paddingVertical: primitives.spacingSm,
  },
  declined: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    gap: primitives.spacingXs,
    height: 34,
    paddingHorizontal: primitives.spacingMd,
  },
  detail: {
    fontSize: primitives.typographyFontSizeXs,
    fontVariant: ['tabular-nums'],
    lineHeight: primitives.typographyLineHeightTight,
  },
  icon: {
    alignItems: 'center',
    height: 24,
    justifyContent: 'center',
    width: 24,
  },
  text: { flex: 1, gap: primitives.spacingXxs, minWidth: 0 },
  title: {
    fontSize: primitives.typographyFontSizeMd,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightNormal,
  },
  titleShimmer: { alignSelf: 'flex-start' },
});
