import {
  type ChatOption,
  thinkHarderChatOptionWith,
} from '@stream-io/stream-agents/react';

import { useAIIcons } from '../../icons';
import type { StreamTFunction } from '../../i18n/index';
import { useAgentTheme } from '../../theme/context';

// The bulb of "Think harder", in the colour of the chip it shows on.
const ThinkHarderIcon = () => {
  const { ThinkHarder } = useAIIcons();
  const { chatOptions, colors } = useAgentTheme();
  return (
    <ThinkHarder
      color={chatOptions?.chipText ?? colors.accentPrimary}
      size={20}
    />
  );
};

/**
 * "Think harder": a way to ask with a higher `reasoningEffort`, `high` unless told otherwise. Its
 * title and description are translated with `t`, the one `useAgentTranslation()` gives.
 */
export const thinkHarderChatOption: (
  t: StreamTFunction,
  reasoningEffort?: string,
) => ChatOption = thinkHarderChatOptionWith(<ThinkHarderIcon />);
