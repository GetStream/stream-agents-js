import { Streami18n as CoreStreami18n } from '@stream-io/i18n';
import type { Streami18nOptions as CoreStreami18nOptions } from '@stream-io/i18n';

import { runtimeDefaults } from './runtimeDefaults.js';
import type { BundledKey, TranslationCatalog } from './types.js';

/** Options for {@link Streami18n}: those of `@stream-io/i18n`'s, for this package's keys. */
export type Streami18nOptions = CoreStreami18nOptions<TranslationCatalog>;

/**
 * The views' translations: an [i18next](https://www.i18next.com/) instance from `@stream-io/i18n`,
 * the runtime Stream's Chat and Video SDKs translate with. Hand one to `AgentTranslationProvider`
 * to set up languages once for the app, or let the provider make one.
 *
 * ```ts
 * const i18n = new Streami18n({ language: 'de' });
 * i18n.registerTranslation('de', { 'composer.send.accessibilityLabel': 'Senden' });
 * ```
 *
 * A dictionary may leave keys out: those show their English.
 */
export class Streami18n extends CoreStreami18n<TranslationCatalog, BundledKey> {
  constructor(options: Streami18nOptions = {}) {
    const log = options.logger ?? ((message?: string) => console.warn(message));
    super({
      // The views write no dates, so a language needs no dayjs locale and they say nothing of it.
      disableDateTimeTranslations: true,
      ...options,
      logger: (message) => {
        if (!message?.includes('dayjs locale')) {
          log(message);
        }
      },
      runtimeDefaults: { ...runtimeDefaults, ...options.runtimeDefaults },
    });
  }
}
