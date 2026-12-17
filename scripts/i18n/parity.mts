// The React and React Native views translate the same words under the same keys, so one dictionary
// translates both. Each package generates its catalog from its own `t()` calls, which can't see the
// other's, so this compares the three generated catalogs (the shared core's and the two views').
import { readFileSync } from 'node:fs';

/** A generated catalog: each key and its English. */
export type Catalog = Readonly<Record<string, string>>;

/** A key whose English differs between catalogs, with each catalog's English. */
export interface Conflict {
  key: string;
  copies: Record<string, string>;
}

const ROOT = new URL('../../', import.meta.url);

/** The catalogs as generated: `tests/i18n/catalog.fixture.json` in each package. */
export const CATALOG_PATHS = {
  core: 'packages/core/tests/i18n/catalog.fixture.json',
  react: 'packages/react-sdk/tests/i18n/catalog.fixture.json',
  reactNative: 'packages/react-native-sdk/tests/i18n/catalog.fixture.json',
} as const;

export function readCatalog(relative: string): Catalog {
  return JSON.parse(readFileSync(new URL(relative, ROOT), 'utf8')) as Catalog;
}

/** Keys that two catalogs give different English. */
export function findConflicts(
  catalogs: Readonly<Record<string, Catalog>>,
): Conflict[] {
  const seen = new Map<string, Record<string, string>>();
  for (const [name, catalog] of Object.entries(catalogs)) {
    for (const [key, copy] of Object.entries(catalog)) {
      const copies = seen.get(key) ?? {};
      copies[name] = copy;
      seen.set(key, copies);
    }
  }
  return [...seen]
    .filter(([, copies]) => new Set(Object.values(copies)).size > 1)
    .map(([key, copies]) => ({ key, copies }))
    .sort((a, b) => a.key.localeCompare(b.key));
}

/** Keys in `catalog` that `other` lacks, sorted. */
export function keysOnlyIn(catalog: Catalog, other: Catalog): string[] {
  return Object.keys(catalog)
    .filter((key) => !(key in other))
    .sort();
}
