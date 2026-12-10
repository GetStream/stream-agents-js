/**
 * The changelog lines `changeset version` writes, in the style of
 * semantic-release: the summary, then the pull request and the commit.
 *
 * The pull request and its title come from the commit that added the
 * changeset, read with `git log`: a squash merge's subject is the pull
 * request's title followed by `(#123)`. No GitHub API call is made, so a
 * release with any number of changesets costs nothing in rate limits.
 *
 * Changesets groups lines under fixed `### Patch Changes`-style headings, so
 * each line carries a marker naming its kind (from the Conventional Commits
 * title), and `format-changelog.mts` regroups them into Features, Bug Fixes
 * and so on once `changeset version` has run.
 *
 * Configured in `.changeset/config.json`:
 * `"changelog": ["../scripts/release/changelog.mts", { "repo": "owner/name" }]`
 */
import { execFileSync } from 'node:child_process';

import type {
  ChangelogFunctions,
  NewChangesetWithCommit,
} from '@changesets/types';

type Options = { repo?: string } | null;

/** What a commit message says about the change it brought in. */
export type Origin = {
  /** The pull request's title, or the commit's subject without one. */
  title: string;
  /** The pull request's number, when the message names one. */
  number?: number;
};

/** The marker `format-changelog.mts` reads a line's kind from. */
export const marker = (kind: string) => `<!-- release:${kind} -->`;

/** The Conventional Commits type of a title, `other` when it has none. */
export const kindOf = (title: string | undefined): string => {
  const match = /^(\w+)(?:\([^)]*\))?(!)?:\s/.exec(title ?? '');
  if (!match) return 'other';
  if (match[2]) return 'breaking';
  return match[1]!.toLowerCase();
};

/**
 * The pull request a commit message names: a squash merge
 * (`feat(core): rename Client (#3)`) or a merge commit
 * (`Merge pull request #3 from owner/branch`, the title on the next line).
 * A commit pushed without a pull request has only its subject.
 */
export const originOf = (message: string): Origin => {
  const [subject = '', ...body] = message.trim().split('\n');
  const merge = /^Merge pull request #(\d+) from \S+/.exec(subject);
  if (merge) {
    const title = body.map((line) => line.trim()).find(Boolean) ?? subject;
    return { title, number: Number(merge[1]) };
  }
  const squash = /^(.*\S)\s+\(#(\d+)\)$/.exec(subject.trim());
  if (squash) return { title: squash[1]!, number: Number(squash[2]) };
  return { title: subject.trim() };
};

const messages = new Map<string, string>();

/**
 * A commit's message. Changesets asks once per changeset for each package it
 * releases, so a changeset that touches three packages reads its commit once.
 */
const messageOf = (commit: string) => {
  let message = messages.get(commit);
  if (message === undefined) {
    message = execFileSync('git', ['log', '-1', '--format=%B', commit], {
      encoding: 'utf8',
    });
    messages.set(commit, message);
  }
  return message;
};

const repoOf = (options: Options) => {
  const repo = options?.repo ?? process.env.GITHUB_REPOSITORY;
  if (!repo) {
    throw new Error(
      'Name the repository: ["../scripts/release/changelog.mts", { "repo": "owner/name" }]',
    );
  }
  return repo;
};

/** `([#N](…/pull/N))` for a pull request. */
const pullRef = (repo: string, number: number) =>
  `([#${number}](https://github.com/${repo}/pull/${number}))`;

/**
 * One changelog line: its marker, the summary, then the pull request and
 * commit links. Further lines of the summary are indented under it.
 */
export const releaseLine = (
  summary: string,
  { repo, commit, origin }: { repo: string; commit?: string; origin?: Origin },
) => {
  const [first = '', ...rest] = summary.trim().split('\n');
  const refs = [
    origin?.number ? pullRef(repo, origin.number) : '',
    commit
      ? `([${commit.slice(0, 7)}](https://github.com/${repo}/commit/${commit}))`
      : '',
  ]
    .filter(Boolean)
    .join(' ');
  const more = rest.map((line) => (line ? `  ${line}` : '')).join('\n');
  return `\n\n- ${marker(kindOf(origin?.title))} ${first.trim()}${refs ? ` ${refs}` : ''}\n${more}`;
};

const changelog: ChangelogFunctions = {
  getReleaseLine: async (changeset: NewChangesetWithCommit, _type, options) => {
    const repo = repoOf(options as Options);
    const { commit } = changeset;
    return releaseLine(changeset.summary, {
      repo,
      ...(commit ? { commit, origin: originOf(messageOf(commit)) } : {}),
    });
  },

  // A release made only by a dependency's bump still names the pull requests
  // behind it, so they are told about this package's release too.
  getDependencyReleaseLine: async (changesets, dependencies, options) => {
    if (dependencies.length === 0) return '';
    const repo = repoOf(options as Options);
    const pulls = [
      ...new Set(
        changesets.flatMap(({ commit }) => {
          const number = commit
            ? originOf(messageOf(commit)).number
            : undefined;
          return number ? [number] : [];
        }),
      ),
    ].sort((a, b) => a - b);
    const refs = pulls.map((number) => ` ${pullRef(repo, number)}`).join('');
    return dependencies
      .map(
        (dependency) =>
          `- ${marker('deps')} **${dependency.name}** upgraded to ${dependency.newVersion}${refs}`,
      )
      .join('\n');
  },
};

export default changelog;
