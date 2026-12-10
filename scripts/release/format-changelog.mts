/**
 * Rewrites the section `changeset version` just added to each package's
 * CHANGELOG.md in the style of semantic-release:
 *
 *   ## 0.9.2 ([compare](…/compare/<pkg>@0.9.1...<pkg>@0.9.2)) (2026-12-10)
 *
 *   ### Features
 *
 *   - Summary ([#3](…)) ([f3d371d](…))
 *
 * `changelog.mts` marks every line with its kind; this regroups the lines by
 * that kind and drops the markers. In 0.x a `minor` is a breaking change, so
 * the lines under `### Minor Changes` go under BREAKING CHANGES.
 *
 * The version stays plain text at the start of the heading: `changeset
 * version` finds the newest entry with `^#{1,6}\s+\d+\.\d+` and adds the next
 * one above it, so `## [0.9.2](…)` would get the next release written below.
 *
 * Runs after `changeset version` (no arguments): only a section whose version
 * is the package's current one and that still has markers is rewritten, so
 * running it twice changes nothing.
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const REPO = 'GetStream/stream-agents-js';

/** Section headings in the order they are shown. */
const GROUPS: [kind: string, heading: string][] = [
  ['breaking', '⚠ BREAKING CHANGES'],
  ['feat', 'Features'],
  ['fix', 'Bug Fixes'],
  ['perf', 'Performance Improvements'],
  ['revert', 'Reverts'],
  ['other', 'Other Changes'],
  ['deps', 'Dependencies'],
];

const MARKER = /<!-- release:([\w-]+) -->\s*/;

/** The kind a line is shown under. */
const groupOf = (kind: string, bump: string) => {
  if (bump === 'major' || bump === 'minor') return 'breaking';
  if (GROUPS.some(([k]) => k === kind)) return kind;
  return 'other';
};

const tagOf = (name: string, version: string) => `${name}@${version}`;

const versionOf = (heading: string) =>
  /^##\s+\[?([^\]\s(]+)/.exec(heading)?.[1];

export type Section = { start: number; end: number; version: string };

/** The first `## ` section of a changelog, by line index. */
export const firstSection = (lines: string[]): Section | undefined => {
  const start = lines.findIndex((line) => line.startsWith('## '));
  if (start === -1) return undefined;
  const version = versionOf(lines[start]!);
  if (!version) return undefined;
  let end = lines.findIndex((line, i) => i > start && line.startsWith('## '));
  if (end === -1) end = lines.length;
  return { start, end, version };
};

/** Rewrites the first section, or returns the changelog unchanged. */
export const formatChangelog = (
  changelog: string,
  {
    name,
    version,
    date,
    repo = REPO,
  }: { name: string; version: string; date: string; repo?: string },
): string => {
  const lines = changelog.split('\n');
  const section = firstSection(lines);
  if (!section || section.version !== version) return changelog;
  const body = lines.slice(section.start + 1, section.end);
  if (!body.some((line) => MARKER.test(line))) return changelog;

  const groups = new Map<string, string[][]>();
  let bump = 'patch';
  let item: string[] | undefined;
  for (const [i, line] of body.entries()) {
    const heading = /^### (Major|Minor|Patch) Changes/.exec(line);
    if (heading) {
      bump = heading[1]!.toLowerCase();
      item = undefined;
      continue;
    }
    const bullet = /^- (.*)$/.exec(line);
    if (bullet) {
      const kind = MARKER.exec(bullet[1]!)?.[1] ?? 'other';
      item = [`- ${bullet[1]!.replace(MARKER, '')}`];
      const group = groupOf(kind, kind === 'deps' ? 'patch' : bump);
      groups.set(group, [...(groups.get(group) ?? []), item]);
    } else if (item && /^\s+\S/.test(line)) {
      item.push(line);
    } else if (
      item &&
      line.trim() === '' &&
      /^\s+\S/.test(body.slice(i + 1).find((next) => next.trim()) ?? '')
    ) {
      // A blank line between paragraphs of the same entry.
      item.push('');
    } else {
      item = undefined;
    }
  }

  const previous = firstSection(lines.slice(section.end))?.version;
  const compare = previous
    ? ` ([compare](https://github.com/${repo}/compare/${encodeURIComponent(tagOf(name, previous))}...${encodeURIComponent(tagOf(name, version))}))`
    : '';
  const rendered = [`## ${version}${compare} (${date})`];
  for (const [kind, heading] of GROUPS) {
    const items = groups.get(kind);
    if (!items?.length) continue;
    rendered.push('', `### ${heading}`, '', ...items.flat());
  }
  rendered.push('');

  return [
    ...lines.slice(0, section.start),
    ...rendered,
    ...lines.slice(section.end),
  ].join('\n');
};

/** The public packages under `packages/`, with their directories. */
export const workspacePackages = async (root: string) => {
  const dir = path.join(root, 'packages');
  const found: { name: string; version: string; dir: string }[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const pkgDir = path.join(dir, entry.name);
    const pkg = JSON.parse(
      await readFile(path.join(pkgDir, 'package.json'), 'utf8').catch(
        () => '{}',
      ),
    ) as { name?: string; version?: string; private?: boolean };
    if (pkg.private || !pkg.name || !pkg.version) continue;
    found.push({ name: pkg.name, version: pkg.version, dir: pkgDir });
  }
  return found;
};

if (import.meta.main) {
  const date = new Date().toISOString().slice(0, 10);
  for (const pkg of await workspacePackages(process.cwd())) {
    const file = path.join(pkg.dir, 'CHANGELOG.md');
    const before = await readFile(file, 'utf8').catch(() => undefined);
    if (before === undefined) continue;
    const after = formatChangelog(before, { ...pkg, date });
    if (after !== before) {
      await writeFile(file, after);
      console.log(`Formatted ${path.relative(process.cwd(), file)}`);
    }
  }
}
