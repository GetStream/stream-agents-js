// Regenerates src/react/i18n/keys.ts: the type-only catalog of every key the shared view logic
// translates, mapped to its English, read from the `t()` calls under src/react. Each view package
// adds its own catalog to this one.
//
// `yarn build-translations` runs it from the package root; `yarn validate-translations` fails
// when the committed catalog is out of date.
import ts from 'typescript';
import { generateI18nKeys } from '@stream-io/i18n/codegen';

const jsonFlag = process.argv.indexOf('--json');
const jsonOut = jsonFlag === -1 ? undefined : process.argv[jsonFlag + 1];

if (jsonFlag !== -1 && (!jsonOut || jsonOut.startsWith('--'))) {
  console.error('--json requires an output path');
  process.exit(1);
}

try {
  generateI18nKeys({
    emitBundledKeyUnion: false,
    // Outside `src`, so it is never built or published.
    fixtureOut: 'tests/i18n/catalog.fixture.json',
    json: jsonOut
      ? { includeFormats: process.argv.includes('--all'), out: jsonOut }
      : undefined,
    keysOut: 'src/react/i18n/keys.ts',
    runtimeDefaultsPath: 'src/react/i18n/runtimeDefaults.ts',
    srcRoot: 'src/react',
    ts,
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
