import type { VoiceChatPrompt } from '@stream-io/stream-agents/voice';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { FadeIn, FadeOut } from 'react-native-reanimated';
import Animated from 'react-native-reanimated';

import { useAgentTranslation } from '../i18n';
import { useAIIcons } from '../icons';
import { ChatFillIcon } from '../internal/icons/CallIcons';
import { primitives } from '../internal/tokens';
import { useAgentTheme } from '../theme/context';

export type VoiceChatPromptViewProps = {
  /** What waits in the chat: `voice.state`'s `waitingInChat`. */
  readonly prompt: VoiceChatPrompt;
  /** Opens the chat. */
  readonly onPress: () => void;
};

const IN = FadeIn.duration(200);
const OUT = FadeOut.duration(200);

/** Says that the agent put something in the chat for the person to answer, and opens the chat. */
export const VoiceChatPromptView = ({
  onPress,
  prompt: { options },
}: VoiceChatPromptViewProps) => {
  const { t } = useAgentTranslation();
  const { colors, voice } = useAgentTheme();
  const { Chevron } = useAIIcons();
  return (
    <Animated.View entering={IN} exiting={OUT}>
      <Pressable
        accessibilityLiveRegion="polite"
        accessibilityRole="button"
        onPress={onPress}
        style={[
          styles.container,
          { backgroundColor: colors.backgroundCoreSurfaceSubtle },
          voice?.chatPrompt,
        ]}
        testID="ai-voice-chat-prompt"
      >
        {({ pressed }) => (
          <>
            {pressed ? (
              <View
                style={[
                  StyleSheet.absoluteFill,
                  { backgroundColor: colors.backgroundUtilityPressed },
                ]}
              />
            ) : null}
            <ChatFillIcon color={colors.accentPrimary} />
            <Text
              style={[
                styles.text,
                { color: colors.textPrimary },
                voice?.chatPromptText,
              ]}
            >
              {options === undefined
                ? t(
                    'voice.chatPrompt.something.label',
                    "I've put something in the chat",
                  )
                : t('voice.chatPrompt.options.label', {
                    count: options,
                    defaultValue_one: "I've put {{ count }} option in the chat",
                    defaultValue_other:
                      "I've put {{ count }} options in the chat",
                  })}
            </Text>
            <Chevron color={colors.textSecondary} size={20} />
          </>
        )}
      </Pressable>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    borderRadius: primitives.radiusXl,
    flexDirection: 'row',
    gap: primitives.spacingXs,
    minHeight: 48,
    overflow: 'hidden',
    paddingHorizontal: primitives.spacingMd,
    paddingVertical: primitives.spacingSm,
  },
  text: {
    flex: 1,
    fontSize: primitives.typographyFontSizeMd,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightNormal,
  },
});
