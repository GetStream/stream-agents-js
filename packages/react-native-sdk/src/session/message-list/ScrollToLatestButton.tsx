import { Pressable, StyleSheet } from 'react-native';

import { useAgentTranslation } from '../../i18n';
import { useAIIcons } from '../../icons';
import { shadowColorOf } from '../../internal/shadow';
import { useAgentTheme } from '../../theme/context';
import type { ScrollToLatestButtonParams } from '../component-factory/types';

/** The round button back to the latest message: the default `ScrollToLatestButton`. */
export const ScrollToLatestButton = ({
  scrollToLatest,
}: ScrollToLatestButtonParams) => {
  const { t } = useAgentTranslation();
  const { colors, conversation } = useAgentTheme();
  const { ArrowDown } = useAIIcons();
  return (
    <Pressable
      accessibilityLabel={t(
        'session.messageList.scrollToLatest.accessibilityLabel',
        'Scroll to bottom',
      )}
      accessibilityRole="button"
      hitSlop={2}
      onPress={() => scrollToLatest()}
      style={({ pressed }) => [
        styles.scrollButton,
        {
          backgroundColor:
            conversation?.scrollButtonBackground ??
            colors.backgroundCoreElevation1,
          borderColor:
            conversation?.scrollButtonBorder ?? colors.borderCoreDefault,
          opacity: pressed ? 0.7 : 1,
          shadowColor: shadowColorOf(colors),
        },
        conversation?.scrollButton,
      ]}
    >
      <ArrowDown
        color={conversation?.scrollButtonIcon ?? colors.textPrimary}
        size={20}
      />
    </Pressable>
  );
};

const styles = StyleSheet.create({
  scrollButton: {
    alignItems: 'center',
    borderRadius: 22,
    borderWidth: 1,
    elevation: 2,
    height: 44,
    justifyContent: 'center',
    shadowOffset: { height: 2, width: 0 },
    shadowOpacity: 0.14,
    shadowRadius: 3,
    width: 44,
  },
});
