import type { AgentSessionState } from '@stream-io/stream-agents/chat';
import {
  type SessionFailure,
  sessionFailureText,
  useSessionFooter,
} from '@stream-io/stream-agents/react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useAIIcons } from '../icons';
import { primitives } from '../internal/tokens';
import { AITypingIndicatorView } from '../message/AITypingIndicatorView';
import { useAgentTranslation } from '../i18n';
import { useAgentTheme } from '../theme/context';
import { ToolCallsPanel } from '../tools/ToolCallsPanel';

/** What `AgentSessionView` shows before any message is sent. */
export const DefaultSessionEmptyState = () => {
  const { t } = useAgentTranslation();
  const { colors } = useAgentTheme();
  return (
    <View pointerEvents="none" style={styles.empty} testID="ai-session-empty">
      <Text style={[styles.title, { color: colors.textPrimary }]}>
        {t('session.emptyState.title', 'How can I help?')}
      </Text>
      <Text style={[styles.message, { color: colors.textTertiary }]}>
        {t(
          'session.emptyState.description',
          'Ask anything to start the conversation',
        )}
      </Text>
    </View>
  );
};

/** What `AgentSessionView` shows while the session opens. */
export const DefaultSessionConnectingState = () => {
  const { t } = useAgentTranslation();
  const { colors } = useAgentTheme();
  return (
    <View
      accessibilityLiveRegion="polite"
      accessibilityRole="progressbar"
      style={styles.centered}
    >
      <ActivityIndicator color={colors.textTertiary} />
      <Text style={[styles.message, { color: colors.textTertiary }]}>
        {t('session.connecting.label', 'Connecting…')}
      </Text>
    </View>
  );
};

export type SessionErrorStateProps = {
  readonly failed: SessionFailure;
  readonly onRetry: () => void;
};

const Button = ({
  label,
  onPress,
  primary,
}: {
  label: string;
  onPress: () => void;
  primary?: boolean;
}) => {
  const { colors } = useAgentTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        primary
          ? { backgroundColor: colors.accentPrimary }
          : { borderColor: colors.borderCoreDefault, borderWidth: 1 },
        { opacity: pressed ? 0.7 : 1 },
      ]}
    >
      <Text
        style={[
          styles.buttonText,
          { color: primary ? colors.textOnAccent : colors.textPrimary },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
};

/** Says why the session could not be opened, offline or not, with a button that tries again. */
export const SessionErrorState = ({
  failed,
  onRetry,
}: SessionErrorStateProps) => {
  const { t } = useAgentTranslation();
  const { colors } = useAgentTheme();
  const { Failed } = useAIIcons();
  const { message, title } = sessionFailureText(failed, t);
  return (
    <View accessibilityRole="alert" style={styles.centered}>
      <Failed color={colors.accentError} size={24} />
      <Text style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>
      <Text style={[styles.message, { color: colors.textTertiary }]}>
        {message}
      </Text>
      <Button
        label={t('common.retry.label', 'Retry')}
        onPress={onRetry}
        primary
      />
    </View>
  );
};

type BannerProps = {
  readonly liveRegion: 'assertive' | 'polite';
  readonly onRetry: () => void;
  readonly text: string;
};

/** A line over the conversation, with a button that tries again. */
const Banner = ({ liveRegion, onRetry, text }: BannerProps) => {
  const { t } = useAgentTranslation();
  const { colors, shapes } = useAgentTheme();
  return (
    <View
      accessibilityLiveRegion={liveRegion}
      style={[
        styles.banner,
        {
          backgroundColor: colors.backgroundCoreSurfaceSubtle,
          borderRadius: shapes.banner,
        },
      ]}
    >
      <Text style={[styles.bannerText, { color: colors.textPrimary }]}>
        {text}
      </Text>
      <Pressable accessibilityRole="button" hitSlop={8} onPress={onRetry}>
        <Text style={[styles.buttonText, { color: colors.accentPrimary }]}>
          {t('common.retry.label', 'Retry')}
        </Text>
      </Pressable>
    </View>
  );
};

/** A line over the conversation saying why its session could not open, with a button that tries again. */
export const ConnectionFailedBanner = ({
  failed,
  onRetry,
}: SessionErrorStateProps) => {
  const { t } = useAgentTranslation();
  return (
    <Banner
      liveRegion="assertive"
      onRetry={onRetry}
      text={sessionFailureText(failed, t).message}
    />
  );
};

export type OfflineBannerProps = {
  readonly onRetry: () => void;
};

/** A line over the conversation while the device is offline, with a button that tries again. */
export const OfflineBanner = ({ onRetry }: OfflineBannerProps) => {
  const { t } = useAgentTranslation();
  return (
    <Banner
      liveRegion="polite"
      onRetry={onRetry}
      text={t(
        'session.offlineBanner.text',
        "You're offline. Messages will send when you're back.",
      )}
    />
  );
};

export type DefaultSessionFooterProps = {
  readonly state: AgentSessionState;
  /** Whether passive tool call rows show. True by default. */
  readonly showToolCalls?: boolean | undefined;
};

/**
 * What shows under the latest turn: what the agent is working on, its tool calls not yet on its
 * reply, and an error with a way to retry or dismiss it.
 */
export const DefaultSessionFooter = ({
  showToolCalls = true,
  state,
}: DefaultSessionFooterProps) => {
  const { t } = useAgentTranslation();
  const { colors } = useAgentTheme();
  const footer = useSessionFooter(state, showToolCalls);
  if (!footer) {
    return null;
  }
  const { error, label, toolCalls } = footer;
  return (
    <View style={styles.footer} testID="ai-session-footer">
      {label ? <AITypingIndicatorView text={label} /> : null}
      <ToolCallsPanel
        onDeclineAuthorization={(id) => state.declineToolAuthorization(id)}
        onRetryAuthorization={(call) => state.retryToolAuthorization(call)}
        showToolCalls
        toolCalls={toolCalls}
      />
      {error ? (
        <View accessibilityRole="alert" style={styles.error}>
          <Text
            style={[
              styles.message,
              styles.errorText,
              { color: colors.accentError },
            ]}
          >
            {error.message}
          </Text>
          <View style={styles.buttons}>
            {error.canRetry ? (
              <Button
                label={t('common.retry.label', 'Retry')}
                onPress={() => state.retry()}
                primary
              />
            ) : null}
            <Button
              label={t('common.dismiss.label', 'Dismiss')}
              onPress={() => state.clearError()}
            />
          </View>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  banner: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: primitives.spacingSm,
    justifyContent: 'space-between',
    paddingHorizontal: primitives.spacingMd,
    paddingVertical: primitives.spacingXs,
  },
  bannerText: { flexShrink: 1, fontSize: primitives.typographyFontSizeSm },
  button: {
    alignItems: 'center',
    borderRadius: 9999,
    justifyContent: 'center',
    minHeight: 36,
    paddingHorizontal: 14,
  },
  buttonText: { fontSize: primitives.typographyFontSizeSm, fontWeight: '600' },
  buttons: { flexDirection: 'row', gap: primitives.spacingXs },
  centered: {
    alignItems: 'center',
    flex: 1,
    gap: primitives.spacingXs,
    justifyContent: 'center',
    padding: primitives.spacingXl,
  },
  empty: {
    alignItems: 'center',
    gap: primitives.spacingXs,
    paddingHorizontal: primitives.spacingXl,
  },
  error: { gap: primitives.spacingXs },
  errorText: { textAlign: 'auto' },
  footer: { gap: primitives.spacingXs },
  message: {
    fontSize: primitives.typographyFontSizeSm,
    lineHeight: primitives.typographyLineHeightNormal,
    textAlign: 'center',
  },
  title: {
    fontSize: primitives.typographyFontSizeLg,
    fontWeight: '600',
    textAlign: 'center',
  },
});
