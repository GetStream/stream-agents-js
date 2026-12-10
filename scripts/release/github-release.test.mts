import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  closingIssuesQuery,
  commentBody,
  isNewer,
  markerFor,
  notesFor,
  parseTag,
  pullRequestsIn,
  retryDelay,
  shouldBeLatest,
} from './github-release.mts';

const REPO = 'GetStream/stream-agents-js';

describe('parseTag', () => {
  it('splits a scoped package tag at the last @', () => {
    assert.deepEqual(parseTag('@stream-io/stream-agents@0.9.2'), {
      name: '@stream-io/stream-agents',
      version: '0.9.2',
    });
  });

  it('rejects a tag without a version', () => {
    assert.throws(() => parseTag('@stream-io/stream-agents'));
  });
});

const changelog = `# @stream-io/stream-agents

## 0.9.3 ([compare](https://github.com/${REPO}/compare/a...b)) (2026-12-11)

### Bug Fixes

- Fix. ([#7](https://github.com/${REPO}/pull/7)) ([aaaaaaa](c))
- Also. ([#5](https://github.com/${REPO}/pull/5)) ([bbbbbbb](c))

## 0.9.2

### Patch Changes

- [#3](https://github.com/${REPO}/pull/3) Old style.
`;

describe('notesFor', () => {
  it('finds a semantic-release style section, heading included', () => {
    const notes = notesFor(changelog, '0.9.3');
    assert.ok(notes?.startsWith('## 0.9.3 ([compare]('));
    assert.ok(notes?.endsWith('([bbbbbbb](c))'));
  });

  it('finds an old-style section', () => {
    assert.equal(
      notesFor(changelog, '0.9.2'),
      `## 0.9.2\n\n### Patch Changes\n\n- [#3](https://github.com/${REPO}/pull/3) Old style.`,
    );
  });

  it('does not match a version that only starts the same', () => {
    assert.equal(notesFor(changelog, '0.9'), undefined);
  });
});

describe('pullRequestsIn', () => {
  it('lists each linked pull request once, in order', () => {
    assert.deepEqual(
      pullRequestsIn(notesFor(changelog, '0.9.3')!, REPO),
      [5, 7],
    );
  });

  it('ignores pull request links written inside a summary', () => {
    const notes = [
      `- Reverts https://github.com/${REPO}/pull/40, see [#41](https://github.com/${REPO}/pull/41). ([#7](https://github.com/${REPO}/pull/7)) ([aaaaaaa](c))`,
      `  Also [#42](https://github.com/${REPO}/pull/42).`,
    ].join('\n');
    assert.deepEqual(pullRequestsIn(notes, REPO), [7]);
  });

  it("takes only the entry's own reference when the summary ends with one", () => {
    const notes = `### Bug Fixes\n\n- Follows up on ([#3](https://github.com/${REPO}/pull/3)) ([#12](https://github.com/${REPO}/pull/12)) ([aaaaaaa](c))`;
    assert.deepEqual(pullRequestsIn(notes, REPO), [12]);
  });

  it('lists every pull request behind a dependency update', () => {
    const notes = `### Dependencies\n\n- **@stream-io/stream-agents** upgraded to 0.10.0 ([#8](https://github.com/${REPO}/pull/8)) ([#9](https://github.com/${REPO}/pull/9))`;
    assert.deepEqual(pullRequestsIn(notes, REPO), [8, 9]);
  });

  it('reads an older changelog-github entry', () => {
    assert.deepEqual(pullRequestsIn(notesFor(changelog, '0.9.2')!, REPO), [3]);
  });

  it('ignores other repositories', () => {
    assert.deepEqual(
      pullRequestsIn('https://github.com/other/repo/pull/1', REPO),
      [],
    );
  });
});

describe('commentBody', () => {
  const release = {
    tag: '@stream-io/stream-agents@0.9.2',
    name: '@stream-io/stream-agents',
    version: '0.9.2',
    notes: '',
    url: 'https://example.test/release',
  };

  it('links npm and the release, and carries a marker per release', () => {
    const body = commentBody([release], 'pull request');
    assert.match(body, /This pull request is included in this release/);
    assert.match(
      body,
      /\[npm\]\(https:\/\/www\.npmjs\.com\/package\/@stream-io\/stream-agents\/v\/0\.9\.2\)/,
    );
    assert.ok(body.includes(markerFor(release)));
  });

  it('words an issue differently', () => {
    assert.match(
      commentBody([release, { ...release, tag: 'x@1' }], 'issue'),
      /This issue has been resolved in these releases/,
    );
  });
});

describe('retryDelay', () => {
  it('waits a minute on a rate limit', () => {
    assert.equal(retryDelay('HTTP 429: Too Many Requests', 0), 60_000);
    assert.equal(
      retryDelay('HTTP 403: You have exceeded a secondary rate limit', 1),
      60_000,
    );
  });

  it('backs off on a server error', () => {
    assert.equal(retryDelay('gh: Server Error (HTTP 502)', 0), 5_000);
    assert.equal(retryDelay('gh: Server Error (HTTP 502)', 2), 20_000);
  });

  it('gives up after three retries', () => {
    assert.equal(retryDelay('gh: Server Error (HTTP 502)', 3), undefined);
  });

  it('does not retry what another try cannot fix', () => {
    assert.equal(retryDelay('HTTP 403: Resource not accessible', 0), undefined);
    assert.equal(retryDelay('HTTP 404: Not Found', 0), undefined);
    assert.equal(retryDelay('release not found', 0), undefined);
  });
});

describe('closingIssuesQuery', () => {
  it('asks for every pull request in one query, aliased by number', () => {
    const query = closingIssuesQuery([3, 12]);
    assert.match(query, /p3:pullRequest\(number:3\)/);
    assert.match(query, /p12:pullRequest\(number:12\)/);
    assert.equal(query.match(/repository\(owner/g)?.length, 1);
  });
});

describe('isNewer', () => {
  it('compares x.y.z numerically', () => {
    assert.equal(isNewer('0.10.0', '0.9.4'), true);
    assert.equal(isNewer('0.9.3', '0.9.4'), false);
    assert.equal(isNewer('0.9.4', '0.9.4'), false);
  });
});

describe('shouldBeLatest', () => {
  const core = (version: string) => `@stream-io/stream-agents@${version}`;

  it('marks a core release Latest', () => {
    assert.equal(shouldBeLatest(core('0.9.4'), core('0.9.3')), true);
    assert.equal(shouldBeLatest(core('0.9.4'), undefined), true);
  });

  it('never marks a view package Latest', () => {
    assert.equal(
      shouldBeLatest('@stream-io/stream-agents-react@0.9.4', undefined),
      false,
    );
  });

  it('keeps Latest on a later core release when an older one is recovered', () => {
    assert.equal(shouldBeLatest(core('0.9.3'), core('0.9.4')), false);
  });

  it('takes Latest from a release that is not the core', () => {
    assert.equal(
      shouldBeLatest(core('0.9.3'), '@stream-io/stream-agents-react@0.9.9'),
      true,
    );
  });
});
