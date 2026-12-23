import type { AIToolCall } from '@stream-io/stream-agents/chat';
import { StyleSheet, View } from 'react-native';

import { primitives } from '../internal/tokens';
import { useComponentOverrides } from '../session/component-factory/context';
import { AIToolCallView } from './AIToolCallView';
import { ToolAuthorizationCard } from './ToolAuthorizationCard';

export type ToolCallsPanelProps = {
  readonly toolCalls: readonly AIToolCall[];
  /** Whether the rows show. A sign-in to retry shows either way. True by default. */
  readonly showToolCalls?: boolean | undefined;
  /** Retries a connector sign-in that expired or failed, offered in place of its row. */
  readonly onRetryAuthorization?: ((call: AIToolCall) => void) | undefined;
  /**
   * Dismisses a connector sign-in that expired or failed. Without it, the sign-in shows on the
   * default card with no Not now, as the `ToolAuthorization` slot always has a way to decline.
   */
  readonly onDeclineAuthorization?: ((toolCallId: string) => void) | undefined;
};

/** Tool calls as rows, and a sign-in that expired or failed as a card that offers to try again. */
export const ToolCallsPanel = ({
  onDeclineAuthorization,
  onRetryAuthorization,
  showToolCalls = true,
  toolCalls,
}: ToolCallsPanelProps) => {
  const { ToolAuthorization = ToolAuthorizationCard } = useComponentOverrides();
  const shown = showToolCalls
    ? toolCalls
    : toolCalls.filter((call) => call.authorization?.canRetry);
  if (!shown.length) {
    return null;
  }
  return (
    <View style={styles.panel}>
      {shown.map((call) => {
        const { authorization, id } = call;
        if (!authorization?.canRetry || !onRetryAuthorization) {
          return <AIToolCallView key={id} part={call} />;
        }
        const retry = () => onRetryAuthorization(call);
        return onDeclineAuthorization ? (
          <ToolAuthorization
            authorization={authorization}
            call={call}
            key={id}
            onConnect={retry}
            onDecline={() => onDeclineAuthorization(id)}
          />
        ) : (
          <ToolAuthorizationCard
            authorization={authorization}
            key={id}
            onConnect={retry}
          />
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  panel: { gap: primitives.spacingXs },
});
