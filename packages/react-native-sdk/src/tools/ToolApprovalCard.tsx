import { useState } from 'react';
import {
  I18nManager,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { AIToolApproval } from '@stream-io/stream-agents/chat';
import {
  approvalLines,
  isLongToolArguments,
  toolArgumentsText,
} from '@stream-io/stream-agents/react';

import { useAIIcons } from '../icons';
import { primitives } from '../internal/tokens';
import { useAgentTranslation } from '../i18n';
import { useAgentTheme } from '../theme/context';
import { ToolCard, ToolCardButton } from './ToolCard';

export type ToolApprovalCardProps = {
  readonly approval: AIToolApproval;
  /** Called with the person's answer. */
  readonly onDecide: (allowed: boolean) => void;
};

/**
 * What a call will send, as JSON: in full under "What it sends" when short, else folded under a
 * "What it sends" button, which the person presses to read it.
 */
const ToolArguments = ({ text }: { readonly text: string }) => {
  const { t } = useAgentTranslation();
  const { colors, messageParts } = useAgentTheme();
  const { Chevron } = useAIIcons();
  const card = messageParts?.approvalCard;
  const foldable = isLongToolArguments(text);
  const [expanded, setExpanded] = useState(false);
  const label = (
    <Text
      style={[
        styles.label,
        { color: colors.textTertiary },
        card?.argumentsLabel,
      ]}
    >
      {t('toolCall.approval.whatItSends.label', 'What it sends')}
    </Text>
  );
  return (
    <View style={styles.arguments}>
      {foldable ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={() => setExpanded((open) => !open)}
          style={[styles.toggle, card?.argumentsToggle]}
        >
          {label}
          <View
            style={
              expanded
                ? {
                    transform: [
                      { rotate: I18nManager.isRTL ? '-90deg' : '90deg' },
                    ],
                  }
                : undefined
            }
          >
            <Chevron color={colors.textTertiary} size={12} />
          </View>
        </Pressable>
      ) : (
        label
      )}
      {foldable && !expanded ? null : (
        <ScrollView
          contentContainerStyle={styles.panelContent}
          nestedScrollEnabled
          style={[
            styles.panel,
            { backgroundColor: colors.backgroundCoreSurfaceSubtle },
            card?.argumentsPanel,
          ]}
        >
          <Text
            selectable
            style={[
              styles.code,
              { color: colors.textPrimary },
              card?.argumentsText,
            ]}
          >
            {text}
          </Text>
        </ScrollView>
      )}
    </View>
  );
};

/**
 * Asks the person a tool call's question, such as "Share your location?", with the agent's reason,
 * what allowing it shares and what the call will send (`arguments`), and a Don't Allow and an Allow
 * button. The buttons wait while the answer is on its way (`isSending`), and one that could not be
 * sent (`failed`) can be given again.
 */
export const ToolApprovalCard = ({
  approval,
  onDecide,
}: ToolApprovalCardProps) => {
  const { t } = useAgentTranslation();
  const { colors, messageParts } = useAgentTheme();
  const { HandRaised } = useAIIcons();
  const card = messageParts?.approvalCard;
  const busy = approval.isSending;
  const args = toolArgumentsText(approval.arguments);
  const decide = (allowed: boolean) => {
    if (!busy) {
      onDecide(allowed);
    }
  };
  return (
    <ToolCard
      actions={
        <>
          <ToolCardButton
            disabled={busy}
            label={
              approval.declineTitle ??
              t('toolCall.approval.dontAllow.label', "Don't Allow")
            }
            onPress={() => decide(false)}
            style={card?.declineButton}
            textStyle={card?.declineButtonText}
          />
          <ToolCardButton
            disabled={busy}
            label={
              approval.allowTitle ?? t('toolCall.approval.allow.label', 'Allow')
            }
            onPress={() => decide(true)}
            primary
            style={card?.allowButton}
            textStyle={card?.allowButtonText}
          />
        </>
      }
      busy={busy}
      failure={
        approval.failed
          ? t(
              'toolCall.approval.answerNotSent.error',
              "Your answer couldn't be sent. Try again.",
            )
          : undefined
      }
      icon={<HandRaised color={colors.accentPrimary} size={20} />}
      lines={approvalLines(approval)}
      style={card}
      testID="ai-tool-approval-card"
      title={approval.title}
    >
      {args === undefined ? null : <ToolArguments text={args} />}
    </ToolCard>
  );
};

const styles = StyleSheet.create({
  arguments: { gap: 4 },
  code: {
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontSize: primitives.typographyFontSizeXs,
    lineHeight: primitives.typographyLineHeightTight,
  },
  label: { fontSize: primitives.typographyFontSizeXs, fontWeight: '600' },
  panel: { borderRadius: 8, flexGrow: 0, maxHeight: 192 },
  panelContent: { padding: 8 },
  toggle: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    flexDirection: 'row',
    gap: 6,
  },
});
