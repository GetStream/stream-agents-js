import { createDefaultTranslatorFunction } from '@stream-io/stream-agents/react';
import { createTranslationContext } from '@stream-io/i18n/react';

import type { StreamTFunction } from './types';

/** What the views translate and format with. */
export type AgentTranslationContextValue = {
  /** Translates a key, falling back to the English the call gives. */
  t: StreamTFunction;
  /** The language the views show: what numbers, durations and lists are formatted in too. */
  language: string;
};

// The device's locale, as the person reads numbers and durations elsewhere.
const deviceLocale = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale || 'en-US';
  } catch {
    return 'en-US';
  }
};

const {
  TranslationContext: AgentTranslationContext,
  TranslationProvider: AgentTranslationContextProvider,
  useTranslationContext,
} = createTranslationContext<AgentTranslationContextValue>({
  // Without a provider the views show the English of each call, and format numbers and durations
  // in the device's locale.
  defaultValue: {
    language: deviceLocale(),
    t: createDefaultTranslatorFunction() as StreamTFunction,
  },
  displayName: 'AgentTranslationContext',
});

export { AgentTranslationContext, AgentTranslationContextProvider };

/**
 * The `t` the views translate with, and the language they show, for a view of the app's own
 * beside them. Without an `AgentTranslationProvider`: English, with the device's locale as `language`.
 *
 * ```tsx
 * const { t } = useAgentTranslation();
 * t(asDynamicKey('myApp.banner.title'), 'Welcome back');
 * ```
 */
export const useAgentTranslation = (): AgentTranslationContextValue =>
  useTranslationContext();
