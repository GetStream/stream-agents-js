import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { useAgentTranslation } from '../../i18n';
import { primitives } from '../../internal/tokens';
import { useAgentTheme } from '../../theme/context';

/** The spinner above the messages while older ones load: the default `OlderMessagesLoadingView`. */
export const OlderMessagesLoadingView = () => {
  const { t } = useAgentTranslation();
  const { colors, conversation } = useAgentTheme();
  return (
    <View
      accessibilityLabel={t(
        'session.messageList.loadingOlder.accessibilityLabel',
        'Loading older messages',
      )}
      accessibilityRole="progressbar"
      accessible
      style={[styles.loadingOlder, conversation?.loadingOlder]}
    >
      <ActivityIndicator
        color={conversation?.loadingIndicator ?? colors.textTertiary}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  loadingOlder: { alignItems: 'center', paddingTop: primitives.spacingMd },
});
