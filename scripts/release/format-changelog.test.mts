import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import changelogFunctions, {
  kindOf,
  marker,
  originOf,
  releaseLine,
} from './changelog.mts';
import { formatChangelog } from './format-changelog.mts';

const REPO = 'GetStream/stream-agents-js';

describe('kindOf', () => {
  it('reads the Conventional Commits type', () => {
    assert.equal(kindOf('feat(core): rename Client'), 'feat');
    assert.equal(kindOf('fix: a bug'), 'fix');
    assert.equal(kindOf('Docs(core): x'), 'docs');
  });

  it('treats `!` as breaking', () => {
    assert.equal(kindOf('feat(core)!: drop Client'), 'breaking');
  });

  it('falls back to other', () => {
    assert.equal(kindOf('Rename the client'), 'other');
    assert.equal(kindOf(undefined), 'other');
  });
});

describe('originOf', () => {
  it('reads a squash merge: the title, then (#number)', () => {
    assert.deepEqual(
      originOf('feat(core): rename Client to StreamAgents (#3)\n\nBody.\n'),
      { title: 'feat(core): rename Client to StreamAgents', number: 3 },
    );
  });

  it('reads a merge commit: the number, then the title on the next line', () => {
    assert.deepEqual(
      originOf(
        'Merge pull request #12 from GetStream/fix/token\n\nfix(core): refresh the token\n',
      ),
      { title: 'fix(core): refresh the token', number: 12 },
    );
  });

  it('keeps the subject of a commit made without a pull request', () => {
    assert.deepEqual(originOf('fix: hotfix on main\n'), {
      title: 'fix: hotfix on main',
    });
  });

  it('takes only a trailing (#number) as the pull request', () => {
    assert.deepEqual(originOf('fix: handle (#3) in text'), {
      title: 'fix: handle (#3) in text',
    });
  });
});

describe('getDependencyReleaseLine', () => {
  it('names the pull requests behind the dependency bump', async (t) => {
    // A repository of its own with one squash-merge commit, so the test needs
    // none of this one's history (CI checks out one commit deep).
    const dir = await mkdtemp(path.join(tmpdir(), 'changelog-test-'));
    const git = (...args: string[]) =>
      execFileSync(
        'git',
        [
          '-c',
          'user.name=test',
          '-c',
          'user.email=test@example.com',
          '-c',
          'commit.gpgsign=false',
          ...args,
        ],
        { cwd: dir, encoding: 'utf8' },
      ).trim();
    git('init', '--quiet');
    git('commit', '--quiet', '--allow-empty', '-m', 'feat(core): rename (#3)');
    const commit = git('rev-parse', 'HEAD');
    const cwd = process.cwd();
    process.chdir(dir);
    t.after(async () => {
      process.chdir(cwd);
      await rm(dir, { recursive: true, force: true });
    });

    const line = await changelogFunctions.getDependencyReleaseLine(
      [{ id: 'a', summary: 's', releases: [], commit }],
      [
        {
          name: '@stream-io/stream-agents',
          type: 'minor',
          oldVersion: '0.9.2',
          newVersion: '0.10.0',
          changesets: ['a'],
          packageJson: { name: '@stream-io/stream-agents', version: '0.10.0' },
          dir: '.',
        },
      ],
      { repo: REPO },
    );
    assert.equal(
      line,
      `- ${marker('deps')} **@stream-io/stream-agents** upgraded to 0.10.0 ([#3](https://github.com/${REPO}/pull/3))`,
    );
  });
});

describe('releaseLine', () => {
  it('links the pull request and the commit, semantic-release style', () => {
    const line = releaseLine('Rename `Client`.', {
      repo: REPO,
      commit: 'f3d371dd93a9ce2d3dfa34541754c37d6b04b94f',
      origin: { title: 'feat(core): rename', number: 3 },
    });
    assert.equal(
      line.trim(),
      `- ${marker('feat')} Rename \`Client\`. ([#3](https://github.com/${REPO}/pull/3)) ([f3d371d](https://github.com/${REPO}/commit/f3d371dd93a9ce2d3dfa34541754c37d6b04b94f))`,
    );
  });

  it('links only the commit when no pull request is named', () => {
    const line = releaseLine('Hotfix.', {
      repo: REPO,
      commit: 'aaaaaaabbbbbbb',
      origin: { title: 'fix: hotfix' },
    });
    assert.equal(
      line.trim(),
      `- ${marker('fix')} Hotfix. ([aaaaaaa](https://github.com/${REPO}/commit/aaaaaaabbbbbbb))`,
    );
  });

  it('indents the lines after the first', () => {
    const line = releaseLine('First.\n\nMore detail.', { repo: REPO });
    assert.match(line, /First\.\n\n {2}More detail\.$/);
  });
});

const raw = (sections: string) => `# @stream-io/stream-agents

${sections}
## 0.9.1

### Patch Changes

- Old entry.
`;

describe('formatChangelog', () => {
  const options = {
    name: '@stream-io/stream-agents',
    version: '0.9.2',
    date: '2026-12-10',
  };

  it('groups lines by kind under a compare link and the date', () => {
    const input = raw(`## 0.9.2

### Minor Changes

- ${marker('feat')} Rename \`Client\` to \`StreamAgents\`. ([#3](u3)) ([f3d371d](c3))

### Patch Changes

- ${marker('fix')} Fix the token refresh. ([#5](u5)) ([aaaaaaa](c5))
- ${marker('docs')} A shorter README. ([#4](u4)) ([bbbbbbb](c4))
  It links to the docs.
- ${marker('feat')} Add \`useAgent\`. ([#6](u6)) ([ccccccc](c6))
- ${marker('deps')} **@stream-io/stream-agents** upgraded to 0.9.2
`);
    assert.equal(
      formatChangelog(input, options),
      raw(`## 0.9.2 ([compare](https://github.com/${REPO}/compare/%40stream-io%2Fstream-agents%400.9.1...%40stream-io%2Fstream-agents%400.9.2)) (2026-12-10)

### ⚠ BREAKING CHANGES

- Rename \`Client\` to \`StreamAgents\`. ([#3](u3)) ([f3d371d](c3))

### Features

- Add \`useAgent\`. ([#6](u6)) ([ccccccc](c6))

### Bug Fixes

- Fix the token refresh. ([#5](u5)) ([aaaaaaa](c5))

### Other Changes

- A shorter README. ([#4](u4)) ([bbbbbbb](c4))
  It links to the docs.

### Dependencies

- **@stream-io/stream-agents** upgraded to 0.9.2
`),
    );
  });

  it('leaves a section without markers alone', () => {
    const input = raw(`## 0.9.2

### Patch Changes

- Already formatted, or written by another generator.
`);
    assert.equal(formatChangelog(input, options), input);
  });

  it('leaves a changelog whose top section is another version alone', () => {
    const input = raw('');
    assert.equal(formatChangelog(input, options), input);
  });

  it('omits the compare link on the first release', () => {
    const input = `# pkg\n\n## 0.1.0\n\n### Patch Changes\n\n- ${marker('fix')} First.\n`;
    assert.equal(
      formatChangelog(input, { name: 'pkg', version: '0.1.0', date: 'd' }),
      `# pkg\n\n## 0.1.0 (d)\n\n### Bug Fixes\n\n- First.\n`,
    );
  });

  it('keeps every paragraph of a multi-paragraph summary', () => {
    const line = releaseLine('First para.\n\nSecond para.\n\n- a list item', {
      repo: REPO,
      origin: { title: 'fix: x', number: 1 },
    });
    const input = `# pkg\n\n## 0.1.0\n\n### Patch Changes${line}\n`;
    assert.equal(
      formatChangelog(input, { name: 'pkg', version: '0.1.0', date: 'd' }),
      `# pkg\n\n## 0.1.0 (d)\n\n### Bug Fixes\n\n- First para. ([#1](https://github.com/${REPO}/pull/1))\n\n  Second para.\n\n  - a list item\n`,
    );
  });

  it('leaves the next release above this one', () => {
    // What `changeset version` does: the new entry goes before the first
    // heading that matches this pattern, or after the title if none does.
    const insert = (changelog: string, entry: string) => {
      const at = changelog.search(/^#{1,6}\s+\d+\.\d+/m);
      assert.ok(at > 0, 'changesets must recognize the formatted heading');
      return `${changelog.slice(0, at)}${entry}\n\n${changelog.slice(at)}`;
    };
    let changelog = `# pkg\n\n## 0.1.0\n\n- First.\n`;
    for (const version of ['0.1.1', '0.1.2']) {
      changelog = insert(
        changelog,
        `## ${version}\n\n### Patch Changes\n\n- ${marker('fix')} In ${version}.`,
      );
      changelog = formatChangelog(changelog, {
        name: 'pkg',
        version,
        date: 'd',
      });
    }
    assert.deepEqual(
      changelog.split('\n').filter((line) => line.startsWith('## ')),
      [
        '## 0.1.2 ([compare](https://github.com/GetStream/stream-agents-js/compare/pkg%400.1.1...pkg%400.1.2)) (d)',
        '## 0.1.1 ([compare](https://github.com/GetStream/stream-agents-js/compare/pkg%400.1.0...pkg%400.1.1)) (d)',
        '## 0.1.0',
      ],
    );
    assert.ok(!changelog.includes('<!-- release:'));
  });

  it('is idempotent', () => {
    const input = raw(`## 0.9.2

### Patch Changes

- ${marker('fix')} Fix. ([#5](u5))
`);
    const once = formatChangelog(input, options);
    assert.equal(formatChangelog(once, options), once);
  });
});
