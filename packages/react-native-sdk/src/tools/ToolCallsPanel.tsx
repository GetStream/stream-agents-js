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
  /** Dismisses a connector sign-in that expired or failed. */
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
      {shown.map((call) =>
        call.authorization?.canRetry && onRetryAuthorization ? (
          <ToolAuthorization
            authorization={call.authorization}
            call={call}
            key={call.id}
            onConnect={() => onRetryAuthorization(call)}
            onDecline={() => onDeclineAuthorization?.(call.id)}
          />
        ) : (
          <AIToolCallView key={call.id} part={call} />
        ),
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  panel: { gap: primitives.spacingXs },
});
