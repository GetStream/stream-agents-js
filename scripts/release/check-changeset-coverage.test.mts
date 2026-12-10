import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';

import {
  findUncoveredPackages,
  readWorkspacePackages,
  type WorkspacePackage,
} from './check-changeset-coverage.mts';

const packages: WorkspacePackage[] = [
  { dir: 'packages/core', name: 'core', private: false },
  { dir: 'packages/react-sdk', name: 'react', private: false },
  { dir: 'packages/typescript-config', name: 'ts-config', private: true },
];

const changeset = (...names: string[]) => ({
  id: names.join('-') || 'empty',
  releases: names.map((name) => ({ name })),
});

const names = (found: WorkspacePackage[]) => found.map((pkg) => pkg.name);

describe('findUncoveredPackages', () => {
  it('flags a changed package that no changeset names', () => {
    const found = findUncoveredPackages({
      changedFiles: ['packages/core/src/a.ts', 'packages/react-sdk/src/b.ts'],
      packages,
      plan: { changesets: [changeset('core')] },
    });
    assert.deepEqual(names(found), ['react']);
  });

  it('passes when every changed package is named', () => {
    const found = findUncoveredPackages({
      changedFiles: ['packages/core/src/a.ts', 'packages/react-sdk/src/b.ts'],
      packages,
      plan: { changesets: [changeset('core'), changeset('react')] },
    });
    assert.deepEqual(found, []);
  });

  it('passes on an empty changeset (explicit opt-out)', () => {
    const found = findUncoveredPackages({
      changedFiles: ['packages/core/src/a.ts'],
      packages,
      plan: { changesets: [changeset()] },
    });
    assert.deepEqual(found, []);
  });

  it('ignores private packages and files outside packages/', () => {
    const found = findUncoveredPackages({
      changedFiles: [
        'packages/typescript-config/base.json',
        'README.md',
        '.github/workflows/ci.yml',
      ],
      packages,
      plan: { changesets: [] },
    });
    assert.deepEqual(found, []);
  });

  it('does not match a package whose dir is a prefix of another', () => {
    const found = findUncoveredPackages({
      changedFiles: ['packages/core-extra/src/a.ts'],
      packages,
      plan: { changesets: [] },
    });
    assert.deepEqual(found, []);
  });
});

describe('readWorkspacePackages', () => {
  const dirs: string[] = [];
  after(() => Promise.all(dirs.map((dir) => rm(dir, { recursive: true }))));

  it('reads packages, skips dirs without package.json', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'changeset-coverage-'));
    dirs.push(root);
    await mkdir(path.join(root, 'packages', 'core'), { recursive: true });
    await writeFile(
      path.join(root, 'packages', 'core', 'package.json'),
      JSON.stringify({ name: 'core', version: '0.1.0' }),
    );
    await mkdir(path.join(root, 'packages', 'empty'));

    assert.deepEqual(await readWorkspacePackages(root), [
      { dir: 'packages/core', name: 'core', private: false },
    ]);
  });

  it('throws on an unparsable package.json', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'changeset-coverage-'));
    dirs.push(root);
    await mkdir(path.join(root, 'packages', 'core'), { recursive: true });
    await writeFile(
      path.join(root, 'packages', 'core', 'package.json'),
      '{ <<<<<<< HEAD',
    );
    await assert.rejects(readWorkspacePackages(root));
  });
});
