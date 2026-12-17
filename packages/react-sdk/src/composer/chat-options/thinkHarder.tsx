import {
  type ChatOption,
  thinkHarderChatOptionWith,
} from '@stream-io/stream-agents/react';

import { IconAIReasoning } from '../../icons.js';
import type { StreamTFunction } from '../../i18n/index.js';

/**
 * "Think harder": a way to ask with a higher `reasoningEffort`, `high` unless told otherwise. Its
 * words come from `t`, the one `useAgentTranslation()` gives:
 *
 * ```tsx
 * const { t } = useAgentTranslation();
 * const chatOptions = useMemo(() => [thinkHarderChatOption(t)], [t]);
 * ```
 */
export const thinkHarderChatOption: (
  t: StreamTFunction,
  reasoningEffort?: string,
) => ChatOption = thinkHarderChatOptionWith(<IconAIReasoning />);
