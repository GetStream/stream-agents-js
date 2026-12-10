/**
 * After the Release workflow has published and tagged the packages: creates a
 * GitHub release per new tag, then, as semantic-release does, comments on
 * every pull request the release includes and on the issues those pull
 * requests closed, and labels them `released`.
 *
 *   node scripts/release/github-release.mts <tag>...   # e.g. @stream-io/stream-agents@0.9.2
 *   node scripts/release/github-release.mts --dry-run <tag>...
 *
 * The release notes are the tag's section of the package's CHANGELOG.md. A
 * comment carries a hidden marker per release, so a rerun after a failure
 * skips what it already posted.
 */
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { REPO, workspacePackages } from './format-changelog.mts';

/** The package whose GitHub releases are marked Latest. */
const LATEST_PACKAGE = '@stream-io/stream-agents';

export type Release = {
  tag: string;
  name: string;
  version: string;
  notes: string;
  url: string;
};

/** `@scope/name@1.2.3` -> name and version. */
export const parseTag = (tag: string) => {
  const at = tag.lastIndexOf('@');
  if (at <= 0) throw new Error(`Not a <package>@<version> tag: ${tag}`);
  return { name: tag.slice(0, at), version: tag.slice(at + 1) };
};

/** The section of a changelog for `version`, its `## ` heading included. */
export const notesFor = (changelog: string, version: string) => {
  const lines = changelog.split('\n');
  const start = lines.findIndex(
    (line) =>
      line.startsWith('## ') &&
      new RegExp(`^##\\s+\\[?${version.replaceAll('.', '\\.')}[\\]\\s(]`).test(
        `${line} `,
      ),
  );
  if (start === -1) return undefined;
  let end = lines.findIndex((line, i) => i > start && line.startsWith('## '));
  if (end === -1) end = lines.length;
  return lines.slice(start, end).join('\n').trim();
};

/**
 * The pull requests a release's entries came from. An entry's line ends with
 * the `([#N](…/pull/N))` reference `changelog.mts` adds: the last one there
 * is its own, since the summary before it may end with a link of the same
 * shape. A line under Dependencies names every pull request behind the bump,
 * so all of its trailing references count. An older changelog-github entry
 * starts with `[#N](…/pull/N)` instead.
 */
export const pullRequestsIn = (notes: string, repo = REPO) => {
  const base = `https://github\\.com/${repo.replace('/', '\\/')}`;
  // Any `([text](url))` link; the run of them that ends the line.
  const ref = `\\(\\[[^\\]]+\\]\\([^)\\s]+\\)\\)`;
  const tail = new RegExp(`(?:\\s*${ref})+\\s*$`);
  const pull = new RegExp(`\\(\\[#(\\d+)\\]\\(${base}/pull/\\1\\)\\)`, 'g');
  const leading = new RegExp(`^- \\[#(\\d+)\\]\\(${base}/pull/\\1\\)`);
  const found = new Set<number>();
  let dependencies = false;
  for (const line of notes.split('\n')) {
    if (line.startsWith('### ')) dependencies = line === '### Dependencies';
    if (!line.startsWith('- ')) continue;
    const refs = tail.exec(line)?.[0] ?? '';
    const trailing = [...refs.matchAll(pull)].map((match) => match[1]!);
    const own = dependencies ? trailing : trailing.slice(-1);
    const first = leading.exec(line)?.[1];
    for (const number of own.length ? own : first ? [first] : []) {
      found.add(Number(number));
    }
  }
  return [...found].sort((a, b) => a - b);
};

/** Whether `version` is a later `x.y.z` than `than`. */
export const isNewer = (version: string, than: string) => {
  const parts = (v: string) => v.split(/[-+]/)[0]!.split('.').map(Number);
  const [a, b] = [parts(version), parts(than)];
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return false;
};

/**
 * Whether a release of `tag` should carry the repo's Latest badge: the core's
 * do, unless a later core release already has it, as when a failed run is
 * rerun after the next release went out.
 */
export const shouldBeLatest = (tag: string, latestTag: string | undefined) => {
  const { name, version } = parseTag(tag);
  if (name !== LATEST_PACKAGE) return false;
  if (!latestTag) return true;
  const latest = parseTag(latestTag);
  return latest.name !== LATEST_PACKAGE || isNewer(version, latest.version);
};

export const markerFor = (release: Pick<Release, 'tag'>) =>
  `<!-- released:${release.tag} -->`;

/** The comment for a pull request or issue that `releases` include. */
export const commentBody = (
  releases: Release[],
  kind: 'pull request' | 'issue',
) => {
  const what =
    kind === 'pull request'
      ? 'This pull request is included in'
      : 'This issue has been resolved in';
  const lines = releases.map(
    (release) =>
      `- \`${release.name}@${release.version}\`: [npm](https://www.npmjs.com/package/${release.name}/v/${release.version}) · [release notes](${release.url})`,
  );
  return [
    `:tada: ${what} ${releases.length === 1 ? 'this release' : 'these releases'}:`,
    '',
    ...lines,
    '',
    ...releases.map(markerFor),
  ].join('\n');
};

const sleep = (ms: number) =>
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Time between two writes, under GitHub's limit on content creation. */
const WRITE_SPACING_MS = 1_000;
const RETRIES = 3;

/**
 * How long to wait before trying a failed `gh` call again, or undefined when
 * it should not be retried: a rate limit (403 saying so, or 429) waits a
 * minute, as GitHub asks when it sends no `retry-after`; a server error waits
 * 5, 10, then 20 seconds; anything else (a 404, a 422) is final.
 */
export const retryDelay = (stderr: string, attempt: number) => {
  if (attempt >= RETRIES) return undefined;
  const status = Number(/HTTP (\d{3})/.exec(stderr)?.[1]);
  if (status === 429 || (status === 403 && /rate limit/i.test(stderr))) {
    return 60_000;
  }
  if (status >= 500) return 5_000 * 2 ** attempt;
  return undefined;
};

type Options = {
  /**
   * For a write: whether it took effect after all. A gateway error can come
   * back for a request GitHub carried out, so this is asked before a retry,
   * and the write is not sent twice.
   */
  landed?: () => boolean;
};

const stderrOf = (error: unknown) =>
  String((error as { stderr?: unknown }).stderr ?? '');

const gh = (args: string[], input?: string, options: Options = {}): string => {
  for (let attempt = 0; ; attempt++) {
    try {
      return execFileSync('gh', args, {
        encoding: 'utf8',
        ...(input === undefined ? {} : { input }),
        stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      });
    } catch (error) {
      const stderr = stderrOf(error);
      const delay = retryDelay(stderr, attempt);
      // The thrown error's message carries gh's stderr, so a caller that
      // expects this failure (a release not found) can stay quiet about it.
      if (delay === undefined) throw error;
      console.warn(
        `gh ${args.slice(0, 2).join(' ')} failed (${stderr.trim()}); retrying in ${delay / 1000}s`,
      );
      sleep(delay);
      if (options.landed?.()) return '';
    }
  }
};

/** A `gh` call that creates something, spaced from the next one. */
const ghWrite = (args: string[], input?: string, options?: Options) => {
  const output = gh(args, input, options);
  sleep(WRITE_SPACING_MS);
  return output;
};

const ghJson = <T,>(args: string[]) => JSON.parse(gh(args)) as T;

/** One GraphQL query for the issues each of `pulls` closes, aliased `p<number>`. */
export const closingIssuesQuery = (pulls: number[]) =>
  `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){${pulls
    .map(
      (pull) =>
        `p${pull}:pullRequest(number:${pull}){closingIssuesReferences(first:50){nodes{number repository{nameWithOwner}}}}`,
    )
    .join(' ')}}}`;

/**
 * The issues each pull request closes, from its `Fixes #1`-style links: one
 * query per 50 pull requests rather than one per pull request. A batch that
 * fails is reported in `failed` and the others are kept.
 */
const closingIssues = (repo: string, pulls: number[]) => {
  const [owner, name] = repo.split('/');
  const closes = new Map<number, number[]>();
  const failed: string[] = [];
  for (let i = 0; i < pulls.length; i += 50) {
    const chunk = pulls.slice(i, i + 50);
    let result: {
      data: {
        repository: Record<
          string,
          {
            closingIssuesReferences: {
              nodes: {
                number: number;
                repository: { nameWithOwner: string };
              }[];
            };
          } | null
        >;
      };
    };
    try {
      result = ghJson<typeof result>([
        'api',
        'graphql',
        '-f',
        `query=${closingIssuesQuery(chunk)}`,
        '-F',
        `owner=${owner}`,
        '-F',
        `name=${name}`,
      ]);
    } catch (error) {
      const what = `the issues closed by ${chunk.map((n) => `#${n}`).join(', ')}`;
      console.error(`${what}: ${(error as Error).message.trim()}`);
      failed.push(what);
      continue;
    }
    for (const pull of chunk) {
      const nodes =
        result.data.repository[`p${pull}`]?.closingIssuesReferences.nodes ?? [];
      closes.set(
        pull,
        nodes
          .filter((issue) => issue.repository.nameWithOwner === repo)
          .map((issue) => issue.number),
      );
    }
  }
  return { closes, failed };
};

/** The bodies of every comment on `number`. */
const commentsOn = (repo: string, number: number) =>
  gh([
    'api',
    '--paginate',
    `repos/${repo}/issues/${number}/comments`,
    '--jq',
    '.[].body',
  ]);

/**
 * Labels `number` `released`, then comments with what it was not yet told
 * about. The label goes first and on every run, so a rerun after a failed
 * label still applies it once the comment is there.
 */
const announce = (
  repo: string,
  number: number,
  kind: 'pull request' | 'issue',
  releases: Release[],
  dryRun: boolean,
) => {
  if (!dryRun) {
    ghWrite(
      ['api', `repos/${repo}/issues/${number}/labels`, '--input', '-'],
      JSON.stringify({ labels: ['released'] }),
    );
  }
  const existing = dryRun ? '' : commentsOn(repo, number);
  const fresh = releases.filter(
    (release) => !existing.includes(markerFor(release)),
  );
  if (fresh.length === 0) {
    console.log(`#${number}: already announced`);
    return;
  }
  const body = commentBody(fresh, kind);
  if (dryRun) {
    console.log(`--- would comment on ${kind} #${number}:\n${body}\n`);
    return;
  }
  ghWrite(
    ['api', `repos/${repo}/issues/${number}/comments`, '--input', '-'],
    JSON.stringify({ body }),
    {
      landed: () => {
        const now = commentsOn(repo, number);
        return fresh.every((release) => now.includes(markerFor(release)));
      },
    },
  );
  console.log(`#${number}: announced ${fresh.map((r) => r.tag).join(', ')}`);
};

/** The tag of the release marked Latest, if there is one. */
const latestReleaseTag = (repo: string) => {
  try {
    return ghJson<{ tagName: string }>([
      'release',
      'view',
      '--repo',
      repo,
      '--json',
      'tagName',
    ]).tagName;
  } catch (error) {
    if (/release not found/i.test(stderrOf(error))) return undefined;
    throw error;
  }
};

const main = async () => {
  const { values, positionals: tags } = parseArgs({
    options: { 'dry-run': { type: 'boolean', default: false } },
    allowPositionals: true,
  });
  const dryRun = values['dry-run'];
  const repo = process.env.GITHUB_REPOSITORY ?? REPO;

  const packages = await workspacePackages(process.cwd());
  // The tag of the release marked Latest, read once: '' when there is none.
  let latestTag: string | undefined;
  const releases: Release[] = [];
  for (const tag of tags) {
    const { name, version } = parseTag(tag);
    const dir = packages.find((pkg) => pkg.name === name)?.dir;
    if (!dir) throw new Error(`No package named ${name} under packages/`);
    const changelog = await readFile(
      path.join(dir, 'CHANGELOG.md'),
      'utf8',
    ).catch(() => '');
    const notes = notesFor(changelog, version) ?? `Release ${tag}`;
    const url = `https://github.com/${repo}/releases/tag/${encodeURIComponent(tag)}`;
    releases.push({ tag, name, version, notes, url });

    if (dryRun) {
      console.log(`--- would create release ${tag}:\n${notes}\n`);
    } else {
      const exists = () => {
        try {
          gh(['release', 'view', tag, '--repo', repo, '--json', 'tagName']);
          return true;
        } catch (error) {
          // Only "not found" means absent; an auth or network failure is
          // reported as itself rather than as a failed create.
          if (/release not found/i.test(stderrOf(error))) return false;
          throw error;
        }
      };
      if (exists()) {
        console.log(`${tag}: release already exists`);
      } else {
        latestTag ??= latestReleaseTag(repo) ?? '';
        const promote = shouldBeLatest(tag, latestTag || undefined);
        ghWrite(
          [
            'release',
            'create',
            tag,
            '--repo',
            repo,
            '--title',
            tag,
            '--notes-file',
            '-',
            `--latest=${promote}`,
          ],
          notes,
          { landed: exists },
        );
        if (promote) latestTag = tag;
        console.log(`${tag}: release created${promote ? ' (Latest)' : ''}`);
      }
    }
  }

  const byPull = new Map<number, Release[]>();
  for (const release of releases) {
    for (const pull of pullRequestsIn(release.notes, repo)) {
      byPull.set(pull, [...(byPull.get(pull) ?? []), release]);
    }
  }
  const { closes, failed } = closingIssues(repo, [...byPull.keys()]);
  const byIssue = new Map<number, Release[]>();
  for (const [pull, included] of byPull) {
    for (const issue of closes.get(pull) ?? []) {
      const known = byIssue.get(issue) ?? [];
      byIssue.set(issue, [
        ...known,
        ...included.filter((r) => !known.includes(r)),
      ]);
    }
  }

  // One failed announcement must not cost the rest theirs: carry on, then
  // fail the step naming what was missed, so a rerun posts only that.
  const targets = [
    ...[...byPull].map(([n, r]) => [n, 'pull request', r] as const),
    ...[...byIssue].map(([n, r]) => [n, 'issue', r] as const),
  ];
  for (const [number, kind, included] of targets) {
    try {
      announce(repo, number, kind, included, dryRun);
    } catch (error) {
      console.error(`${kind} #${number}: ${(error as Error).message.trim()}`);
      failed.push(`${kind} #${number}`);
    }
  }
  if (failed.length > 0) {
    console.error(`Could not announce the release on: ${failed.join(', ')}`);
    process.exitCode = 1;
  }
};

if (import.meta.main) {
  await main();
}
