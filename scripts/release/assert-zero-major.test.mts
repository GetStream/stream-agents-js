import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';

import {
  entriesFromReleasePlan,
  entriesFromWorkspace,
  findNonZeroMajor,
} from './assert-zero-major.mts';

describe('findNonZeroMajor', () => {
  it('accepts 0.x.y versions', () => {
    assert.deepEqual(
      findNonZeroMajor([
        { name: 'a', version: '0.0.1' },
        { name: 'b', version: '0.10.3' },
      ]),
      [],
    );
  });

  it('rejects 1.0.0 and above', () => {
    const offending = findNonZeroMajor([
      { name: 'a', version: '0.9.0' },
      { name: 'b', version: '1.0.0' },
      { name: 'c', version: '2.3.4' },
    ]);
    assert.deepEqual(
      offending.map((entry) => entry.name),
      ['b', 'c'],
    );
  });

  it('rejects a 1.0.0 prerelease', () => {
    assert.equal(
      findNonZeroMajor([{ name: 'a', version: '1.0.0-beta.0' }]).length,
      1,
    );
  });

  it('throws on a version that is not semver', () => {
    assert.throws(() => findNonZeroMajor([{ name: 'a', version: 'next' }]));
  });
});

describe('entriesFromReleasePlan', () => {
  it('flags a major changeset on a 0.x package', () => {
    const entries = entriesFromReleasePlan({
      releases: [
        { name: 'core', type: 'major', newVersion: '1.0.0' },
        { name: 'react', type: 'patch', newVersion: '0.9.1' },
      ],
    });
    assert.deepEqual(findNonZeroMajor(entries), [
      { name: 'core', version: '1.0.0', source: 'major bump' },
    ]);
  });

  it('accepts minor and patch bumps', () => {
    const entries = entriesFromReleasePlan({
      releases: [
        { name: 'core', type: 'minor', newVersion: '0.10.0' },
        { name: 'react', type: 'patch', newVersion: '0.9.1' },
      ],
    });
    assert.deepEqual(findNonZeroMajor(entries), []);
  });

  it('skips releases of type none', () => {
    const entries = entriesFromReleasePlan({
      releases: [{ name: 'core', type: 'none', newVersion: '1.0.0' }],
    });
    assert.deepEqual(entries, []);
  });
});

describe('entriesFromWorkspace', () => {
  const dirs: string[] = [];
  after(() => Promise.all(dirs.map((dir) => rm(dir, { recursive: true }))));

  it('reads public packages and skips private ones', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'assert-zero-major-'));
    dirs.push(root);
    const write = async (dir: string, pkg: object) => {
      await mkdir(path.join(root, 'packages', dir), { recursive: true });
      await writeFile(
        path.join(root, 'packages', dir, 'package.json'),
        JSON.stringify(pkg),
      );
    };
    await write('core', { name: 'core', version: '1.0.0' });
    await write('config', { name: 'config', version: '1.0.0', private: true });
    await mkdir(path.join(root, 'packages', 'empty'));

    assert.deepEqual(await entriesFromWorkspace(root), [
      { name: 'core', version: '1.0.0' },
    ]);
  });
});
