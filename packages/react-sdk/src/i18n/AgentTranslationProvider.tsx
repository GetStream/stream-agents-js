import type { ReactNode } from 'react';

import { AgentTranslationContextProvider } from './TranslationContext.js';
import { useStreami18n, type UseStreami18nParams } from './useStreami18n.js';

export type AgentTranslationProviderProps = UseStreami18nParams & {
  children?: ReactNode;
};

/**
 * Sets the language of the views inside it, and the words they show in it. Put one around the
 * app: without one the views show English.
 *
 * ```tsx
 * <AgentTranslationProvider
 *   language="de"
 *   translations={{ de: { 'composer.send.accessibilityLabel': 'Senden' } }}
 * >
 *   <AgentSessionView state={state} />
 * </AgentTranslationProvider>
 * ```
 *
 * Give it a `Streami18n` as `i18nInstance` to set up its languages yourself, such as to share
 * one instance with views of the app's own.
 */
export const AgentTranslationProvider = ({
  children,
  ...params
}: AgentTranslationProviderProps) => (
  <AgentTranslationContextProvider value={useStreami18n(params)}>
    {children}
  </AgentTranslationContextProvider>
);
