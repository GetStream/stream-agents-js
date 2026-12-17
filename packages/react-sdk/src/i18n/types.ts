import type {
  CoreTranslationCatalog,
  LooseTranslationDictionaryOf,
  RelativeTimeCatalog,
  StreamTFunctionFor,
  TranslationDictionaryOf,
  TranslationKeyOf,
} from '@stream-io/stream-agents/react';
import type { Streami18nState as CoreStreami18nState } from '@stream-io/i18n';

import type { TranslationCatalog as GeneratedCatalog } from './keys.js';

/**
 * Every key the views translate, each mapped to its English: the keys generated from this
 * package's `t()` calls, the shared ones from `@stream-io/stream-agents/react`, and the
 * `relativeTime.*` ones `@stream-io/i18n`'s date formatter renders.
 */
export type TranslationCatalog = GeneratedCatalog &
  CoreTranslationCatalog &
  RelativeTimeCatalog;

/**
 * Keys resolved from bundled copy rather than from an English default at the call: none. It must
 * never become `string`, which would turn off checking every key.
 */
export type BundledKey = never;

/** A key the views translate. */
export type TranslationKey = TranslationKeyOf<TranslationCatalog>;

/** A dictionary of the views' keys: a typo or a key that's gone fails to compile. */
export type TranslationDictionary = TranslationDictionaryOf<TranslationCatalog>;

/** A dictionary that may also hold an app's own keys, beside the views'. */
export type LooseTranslationDictionary =
  LooseTranslationDictionaryOf<TranslationCatalog>;

/** The views' `t`: a key, its English, and the values its `{{ placeholders }}` take. */
export type StreamTFunction = StreamTFunctionFor<
  TranslationCatalog,
  BundledKey
>;

/** What `Streami18n.state` holds, for this package's keys. */
export type Streami18nState = CoreStreami18nState<
  TranslationCatalog,
  BundledKey
>;

export type {
  DateTimeParserModule,
  DayjsLocaleConfig,
  DynamicTranslationKey,
  TDateTimeParser,
} from '@stream-io/i18n';
