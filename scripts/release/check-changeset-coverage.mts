/**
 * Fails a PR that changes a published package without a changeset naming it.
 *
 * `changeset status --since` only fails when packages changed and the PR has
 * no changeset at all, so a changeset for one package lets changes to another
 * through. This compares the PR's changed files against the packages its
 * changesets name. An empty changeset (`yarn changeset --empty`) is the
 * explicit opt-out: the PR releases nothing.
 *
 * Usage: check-changeset-coverage.mts --plan <file> --since <ref>
 * where <file> is the output of `changeset status --since <ref> --output`.
 */
import { execFileSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

export type WorkspacePackage = {
  /** Path relative to the repository root, with forward slashes. */
  dir: string;
  name: string;
  private: boolean;
};

type ReleasePlan = {
  changesets: { id: string; releases: { name: string }[] }[];
};

/** The packages under `packages/`, public and private. */
export const readWorkspacePackages = async (
  rootDir: string,
): Promise<WorkspacePackage[]> => {
  const dirs = await readdir(path.join(rootDir, 'packages'), {
    withFileTypes: true,
  });
  const packages: WorkspacePackage[] = [];
  for (const dir of dirs) {
    if (!dir.isDirectory()) continue;
    const file = path.join(rootDir, 'packages', dir.name, 'package.json');
    let raw: string;
    try {
      raw = await readFile(file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
    const pkg = JSON.parse(raw) as { name?: string; private?: boolean };
    if (!pkg.name) continue;
    packages.push({
      dir: `packages/${dir.name}`,
      name: pkg.name,
      private: pkg.private === true,
    });
  }
  return packages;
};

/** The public packages the PR changed that no changeset names. */
export const findUncoveredPackages = ({
  changedFiles,
  packages,
  plan,
}: {
  changedFiles: string[];
  packages: WorkspacePackage[];
  plan: ReleasePlan;
}): WorkspacePackage[] => {
  if (plan.changesets.some((changeset) => changeset.releases.length === 0)) {
    return [];
  }
  const named = new Set(
    plan.changesets.flatMap((changeset) =>
      changeset.releases.map((release) => release.name),
    ),
  );
  return packages.filter(
    (pkg) =>
      !pkg.private &&
      !named.has(pkg.name) &&
      changedFiles.some((file) => file.startsWith(`${pkg.dir}/`)),
  );
};

const main = async () => {
  const { values } = parseArgs({
    options: {
      plan: { type: 'string' },
      since: { type: 'string' },
    },
  });
  if (!values.plan || !values.since) {
    throw new Error('Usage: --plan <file> --since <ref>');
  }

  const rootDir = process.cwd();
  // Same range `changeset status --since` uses: from the merge base to HEAD.
  const changedFiles = execFileSync(
    'git',
    ['diff', '--name-only', `${values.since}...HEAD`],
    { cwd: rootDir, encoding: 'utf8' },
  )
    .split('\n')
    .filter(Boolean);

  const uncovered = findUncoveredPackages({
    changedFiles,
    packages: await readWorkspacePackages(rootDir),
    plan: JSON.parse(await readFile(values.plan, 'utf8')) as ReleasePlan,
  });

  if (uncovered.length === 0) {
    console.log('OK: every changed package has a changeset.');
    return;
  }

  console.error('These packages changed but no changeset names them:');
  for (const pkg of uncovered) {
    console.error(`  - ${pkg.name} (${pkg.dir})`);
  }
  console.error(
    '\nRun `yarn changeset` and select them, or `yarn changeset --empty` ' +
      'if this PR needs no release.',
  );
  process.exitCode = 1;
};

if (import.meta.main) {
  await main();
}
