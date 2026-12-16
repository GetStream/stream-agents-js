import { createDefaultTranslatorFunction } from '@stream-io/stream-agents/react';
import { createTranslationContext } from '@stream-io/i18n/react';

import type { StreamTFunction } from './types.js';

/** What the views translate and format with. */
export type AgentTranslationContextValue = {
  /** Translates a key, falling back to the English the call gives. */
  t: StreamTFunction;
  /** The language the views show: what numbers, durations and lists are formatted in too. */
  language: string;
};

const {
  TranslationContext: AgentTranslationContext,
  TranslationProvider: AgentTranslationContextProvider,
  useTranslationContext,
} = createTranslationContext<AgentTranslationContextValue>({
  // Without a provider the views show the English of each call.
  defaultValue: {
    language: 'en',
    t: createDefaultTranslatorFunction() as StreamTFunction,
  },
  displayName: 'AgentTranslationContext',
});

export { AgentTranslationContext, AgentTranslationContextProvider };

/**
 * The `t` the views translate with, and the language they show, for a view of the app's own
 * beside them. English without an `AgentTranslationProvider`.
 *
 * ```tsx
 * const { t } = useAgentTranslation();
 * t(asDynamicKey('myApp.banner.title'), 'Welcome back');
 * ```
 */
export const useAgentTranslation = (): AgentTranslationContextValue =>
  useTranslationContext();
