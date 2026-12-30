import type { VoiceChatPrompt } from '@stream-io/stream-agents/voice';

import { IconChatFill, IconChevronRight } from '../icons.js';
import { useAgentTranslation } from '../i18n/index.js';

export type VoiceChatPromptViewProps = {
  /** What waits in the chat: `voice.state`'s `waitingInChat`. */
  readonly prompt: VoiceChatPrompt;
  /** Opens the chat. */
  readonly onPress: () => void;
};

/** Says that the agent put something in the chat for the person to answer, and opens the chat. */
export const VoiceChatPromptView = ({
  onPress,
  prompt: { options },
}: VoiceChatPromptViewProps) => {
  const { t } = useAgentTranslation();
  return (
    <button
      className="str-agents__voice-chat-prompt"
      onClick={onPress}
      type="button"
    >
      <IconChatFill />
      <span className="str-agents__voice-chat-prompt__text">
        {options === undefined
          ? t(
              'voice.chatPrompt.something.label',
              "I've put something in the chat",
            )
          : t('voice.chatPrompt.options.label', {
              count: options,
              defaultValue_one: "I've put {{ count }} option in the chat",
              defaultValue_other: "I've put {{ count }} options in the chat",
            })}
      </span>
      <IconChevronRight />
    </button>
  );
};
