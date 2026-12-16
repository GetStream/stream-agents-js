import { readFile, readdir, stat } from 'node:fs/promises';
import { extname, join, posix, relative, sep } from 'node:path';
import { ConfigurationError } from '../errors/index.js';
import { KNOWLEDGE_URLS_FILE } from './constants.js';
import { insideAgent, missing, skipped, syncedFile } from './files.js';
import { count } from './yaml/tree.js';

/**
 * The extensions a knowledge directory is read from.
 *
 * Anything else in there is left alone: a model looks things up in prose, not in a binary.
 */
const READABLE = new Set(['.md', '.mdx', '.txt', '.rst', '.yaml', '.yml']);

/** What a page in urls.yaml may say. */
const PAGE_KEYS = new Set(['url', 'title', 'description', 'refresh_hours']);

export async function loadKnowledge(
  path: string,
  root: string,
): Promise<{ source: string; text: string }[]> {
  const info = await stat(path).catch(missing);
  if (!info) {
    return [];
  }
  if (!info.isDirectory()) {
    throw new ConfigurationError(`${path} is not a directory`);
  }
  await insideAgent(root, path);

  const documents: { source: string; text: string }[] = [];
  const declaration = join(path, KNOWLEDGE_URLS_FILE);

  const walk = async (directory: string): Promise<void> => {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries.sort((one, other) =>
      one.name.localeCompare(other.name),
    )) {
      const file = join(directory, entry.name);
      if (skipped(entry.name)) {
        continue;
      }
      if (entry.isDirectory()) {
        await walk(file);
        continue;
      }
      if (
        !READABLE.has(extname(entry.name).toLowerCase()) ||
        !(await syncedFile(root, file, entry))
      ) {
        continue;
      }
      // Only the declaration at the root is a declaration; deeper, urls.yaml is a document
      // like any other.
      if (file === declaration) {
        continue;
      }

      const source = await readFile(file, 'utf8');
      if (!source.trim()) {
        continue;
      }
      documents.push({
        source: relative(path, file).split(sep).join(posix.sep),
        text: source,
      });
    }
  };

  await walk(path);
  return documents;
}

/**
 * Reads the pages a knowledge base is kept filled from.
 *
 * A page is a subscription rather than a copy: what a crawler makes of it is what ends up
 * in the knowledge base. It is written either way — the url on its own, or a mapping naming
 * it alongside what it is:
 *
 * ```yaml
 * - https://example.com/pricing
 * - url: https://example.com/plans
 *   title: Plans
 *   description: What each plan includes.
 *   refresh_hours: 24
 * ```
 *
 * `refresh_hours` is how often the backend reads the page again on its own, at least 1;
 * left out it is read when it is synced and never on a schedule.
 *
 * The subset is parsed here rather than with a YAML library, because a dependency for one
 * list of urls would be a dependency in every browser bundle that imports this package.
 * A key it does not recognise is refused rather than dropped into a subscription nobody
 * described, and so is a url that is not http.
 */
export function parsePages(
  content: string,
  where = KNOWLEDGE_URLS_FILE,
): {
  url: string;
  title?: string;
  description?: string;
  refresh_hours?: number;
}[] {
  const pages: {
    url: string;
    title?: string;
    description?: string;
    refresh_hours?: number;
  }[] = [];

  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const item = trimmed.startsWith('- ') || trimmed === '-';
    const body = item ? trimmed.slice(1).trim() : trimmed;

    // A mapping needs whitespace after the colon, which is what tells `title: Plans` from
    // the colon in `https://example.com`.
    const mappingMatch = /^([A-Za-z_][\w-]*):(?:\s+(.*))?$/.exec(body);
    if (!mappingMatch) {
      // A bare scalar is the url, which is the short way of writing a page.
      if (!item) {
        throw new ConfigurationError(
          `${where}: ${JSON.stringify(trimmed)} is not a page`,
        );
      }
      pages.push({ url: body });
      continue;
    }

    const key = mappingMatch[1] as string;
    const value = (mappingMatch[2] ?? '').trim().replace(/^["']|["']$/g, '');
    if (!PAGE_KEYS.has(key)) {
      // Reported rather than dropped into a subscription nobody described.
      throw new ConfigurationError(
        `${where}: ${JSON.stringify(key)} is not something a page says; url, title, description and refresh_hours are`,
      );
    }

    if (item) {
      pages.push({ url: '' });
    }
    const page = pages.at(-1);
    if (!page) {
      throw new ConfigurationError(
        `${where}: ${JSON.stringify(key)} belongs to no page`,
      );
    }
    if (key === 'url') {
      page.url = value;
    } else if (key === 'title') {
      page.title = value;
    } else if (key === 'refresh_hours') {
      page.refresh_hours = count(value, key, where);
    } else {
      page.description = value;
    }
  }

  for (const page of pages) {
    if (!/^https?:\/\//.test(page.url)) {
      throw new ConfigurationError(
        `${where}: ${JSON.stringify(page.url)} is not an http or https url`,
      );
    }
  }
  return pages;
}
