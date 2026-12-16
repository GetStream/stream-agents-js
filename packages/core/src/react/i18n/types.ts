import type {
  StreamTFunctionFor,
  TranslationDictionaryOf,
  TranslationKeyOf,
} from '@stream-io/i18n';

import type { TranslationCatalog } from './keys.js';

/**
 * The words the views' shared logic shows, generated from the `t()` calls under `src/react`:
 * each key mapped to its English. Each view package adds its own catalog to this one.
 */
export type CoreTranslationCatalog = TranslationCatalog;

/** A key of {@link CoreTranslationCatalog}. */
export type CoreTranslationKey = TranslationKeyOf<CoreTranslationCatalog>;

/** A dictionary of the shared words. */
export type CoreTranslationDictionary =
  TranslationDictionaryOf<CoreTranslationCatalog>;

/**
 * The `t` the shared helpers take: a view's own `t`, which knows these keys and its own, goes in
 * through {@link asCoreT}.
 */
export type CoreTFunction = StreamTFunctionFor<CoreTranslationCatalog>;

/**
 * A view's `t` as the `t` the shared helpers take. A view's catalog holds every key of
 * {@link CoreTranslationCatalog}, so its `t` translates them all; TypeScript can't tell two
 * overloaded generic functions apart that way, so this says it once.
 */
export const asCoreT = (t: unknown): CoreTFunction => t as CoreTFunction;
