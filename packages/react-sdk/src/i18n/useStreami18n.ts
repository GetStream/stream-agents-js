import { useStreami18nState } from '@stream-io/i18n/react';
import { useEffect, useMemo, useState } from 'react';

import { Streami18n } from './Streami18n.js';
import type { AgentTranslationContextValue } from './TranslationContext.js';
import type { LooseTranslationDictionary } from './types.js';

export type UseStreami18nParams = {
  /** An instance the app set up. One is made when there is none. */
  i18nInstance?: Streami18n | undefined;
  /** The language the views show. Changing it switches them over in place. */
  language?: string | undefined;
  /** Dictionaries by language code. One may leave keys out: those show their English. */
  translations?: Record<string, LooseTranslationDictionary> | undefined;
};

/**
 * The translation context's value: makes or adopts a {@link Streami18n}, registers the
 * dictionaries, starts it, and keeps `t` current as the language changes.
 */
export const useStreami18n = ({
  i18nInstance,
  language,
  translations,
}: UseStreami18nParams): AgentTranslationContextValue => {
  // Made once: a later `i18nInstance` or `translations` is not picked up, as in Chat and Video.
  // The dictionaries go in before `useStreami18nState` starts the instance, so the first start
  // already has them.
  const [i18n] = useState(() => {
    const instance =
      i18nInstance ?? new Streami18n(language ? { language } : {});
    for (const [code, dictionary] of Object.entries(translations ?? {})) {
      instance.registerTranslation(code, dictionary);
    }
    return instance;
  });

  const { t } = useStreami18nState(i18n);

  // Before the instance has started, `setLanguage` only records the language: i18next still starts
  // in the one it was made with. So the language is set once the start is over, and again each time
  // it changes, against the language i18next is really in.
  useEffect(() => {
    if (!language) {
      return;
    }
    let current = true;
    i18n.init().then(
      () => {
        if (current && i18n.i18nInstance.language !== language) {
          void i18n.setLanguage(language);
        }
      },
      // `useStreami18nState` reports a start that failed.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [i18n, language]);

  // Changing the language makes a new `t`, so the language is read again with it.
  return useMemo(() => ({ language: i18n.currentLanguage, t }), [i18n, t]);
};
