import { Streami18n } from '@stream-io/i18n';

import {
  asCoreT,
  createDefaultTranslatorFunction,
  type CoreTFunction,
} from '../src/react.js';

/** The `t` the views have before any language is set up: each call's own English. */
export const english: CoreTFunction = createDefaultTranslatorFunction();

/** A `t` for `language` with `dictionary`, from a real `Streami18n`, English for the rest. */
export async function translator(
  language: string,
  dictionary: Record<string, string>,
): Promise<CoreTFunction> {
  const i18n = new Streami18n({ language });
  i18n.registerTranslation(language, dictionary);
  await i18n.init();
  return asCoreT(i18n.t);
}
