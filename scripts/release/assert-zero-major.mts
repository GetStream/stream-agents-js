/**
 * Keeps every published package on 0.x.y.
 *
 * Changesets has no built-in way to stop a release at 1.0.0, so this runs:
 * - on PRs, against the release plan from
 *   `changeset status --output=<file>`: `--plan <file>`
 * - after `changeset version`, against the package.json files it wrote
 *   (no arguments).
 *
 * In 0.x a breaking change is released as a `minor`, everything else as a
 * `patch`. A `major` changeset would move the package to 1.0.0.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

export type VersionEntry = {
  name: string;
  version: string;
  /** Why the entry is checked, e.g. the bump type of a planned release. */
  source?: string;
};

type PackageJson = { name?: string; version?: string; private?: boolean };

type ReleasePlan = {
  releases: { name: string; type: string; newVersion: string }[];
};

const majorOf = (version: string) => {
  const major = Number.parseInt(version.split('.')[0] ?? '', 10);
  if (Number.isNaN(major)) {
    throw new Error(`Not a semver version: "${version}"`);
  }
  return major;
};

/** The entries whose version would leave the 0.x range. */
export const findNonZeroMajor = (entries: VersionEntry[]) =>
  entries.filter((entry) => majorOf(entry.version) !== 0);

/** The versions the release plan of `changeset status --output` would produce. */
export const entriesFromReleasePlan = (plan: ReleasePlan): VersionEntry[] =>
  plan.releases
    .filter((release) => release.type !== 'none')
    .map((release) => ({
      name: release.name,
      version: release.newVersion,
      source: `${release.type} bump`,
    }));

/** The current versions of the public packages under `packages/`. */
export const entriesFromWorkspace = async (
  rootDir: string,
): Promise<VersionEntry[]> => {
  const packagesDir = path.join(rootDir, 'packages');
  const dirs = await readdir(packagesDir, { withFileTypes: true });
  const entries: VersionEntry[] = [];
  for (const dir of dirs) {
    if (!dir.isDirectory()) continue;
    let pkg: PackageJson;
    try {
      const file = path.join(packagesDir, dir.name, 'package.json');
      pkg = JSON.parse(await readFile(file, 'utf8')) as PackageJson;
    } catch {
      continue;
    }
    if (pkg.private || !pkg.name || !pkg.version) continue;
    entries.push({ name: pkg.name, version: pkg.version });
  }
  return entries;
};

const main = async () => {
  const { values } = parseArgs({
    options: { plan: { type: 'string' } },
  });

  const entries = values.plan
    ? entriesFromReleasePlan(
        JSON.parse(await readFile(values.plan, 'utf8')) as ReleasePlan,
      )
    : await entriesFromWorkspace(process.cwd());

  const offending = findNonZeroMajor(entries);
  if (offending.length === 0) {
    console.log(`OK: ${entries.length} package version(s) stay on 0.x.y.`);
    return;
  }

  console.error('These packages would leave the 0.x.y range:');
  for (const entry of offending) {
    const source = entry.source ? ` (${entry.source})` : '';
    console.error(`  - ${entry.name}@${entry.version}${source}`);
  }
  console.error(
    '\nAll packages stay on 0.x.y: release a breaking change as a `minor`, ' +
      'not a `major`. Edit the changeset in .changeset/ and try again.',
  );
  process.exitCode = 1;
};

if (import.meta.main) {
  await main();
}
