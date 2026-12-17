import { readFile, readdir } from 'node:fs/promises';
import { extname, join, posix, relative, sep } from 'node:path';

import type { Skill } from '../agent/types.js';
import { ConfigurationError } from '../errors/index.js';
import { SKILL_FILE } from './constants.js';
import { insideAgent, missing, skipped, syncedFile } from './files.js';
import { parseDeadline } from './yaml/tree.js';

/**
 * Reads skills/: a skill is either a markdown file, or a folder holding a SKILL.md and
 * whatever files it comes with, nested as deep as they are.
 */
export async function loadSkills(path: string, root: string): Promise<Skill[]> {
  await insideAgent(root, path);
  const entries =
    (await readdir(path, { withFileTypes: true }).catch(missing)) ?? [];
  const skills: Skill[] = [];
  const declared = new Map<string, string>();

  for (const entry of entries.sort((one, other) =>
    one.name.localeCompare(other.name),
  )) {
    if (skipped(entry.name)) {
      continue;
    }
    let name = entry.name;
    let file = join(path, name);
    if (entry.isDirectory()) {
      file = join(file, SKILL_FILE);
    } else if (
      (entry.isFile() || entry.isSymbolicLink()) &&
      extname(name) === '.md' &&
      (await syncedFile(root, file, entry))
    ) {
      name = name.replace(/\.md$/, '');
    } else {
      continue;
    }

    // A skill folder's SKILL.md may itself be a link, which a walk of its other files never sees.
    await insideAgent(root, file);
    const content = await readFile(file, 'utf8').catch(missing);
    if (content === undefined) {
      throw new ConfigurationError(
        `${join(path, entry.name)} has no ${SKILL_FILE}, so it is not a skill`,
      );
    }
    const first = declared.get(name);
    if (first) {
      throw new ConfigurationError(
        `skill ${JSON.stringify(name)} is both ${first} and ${entry.name}`,
      );
    }
    declared.set(name, entry.name);

    const skill = parseSkill(name, content, file);
    if (entry.isDirectory()) {
      const files = await loadSkillFiles(join(path, entry.name), root);
      if (Object.keys(files).length > 0) {
        skill.files = files;
      }
    }
    skills.push(skill);
  }
  return skills;
}

/**
 * Reads every file in a skill folder but its SKILL.md, by slash path relative to the folder.
 * `root` is the agent directory's real path, which no file read here may be outside of.
 */
async function loadSkillFiles(
  path: string,
  root: string,
): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  const decoder = new TextDecoder('utf-8', { fatal: true });

  const walk = async (directory: string): Promise<void> => {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries.sort((one, other) =>
      one.name.localeCompare(other.name),
    )) {
      const file = join(directory, entry.name);
      if (skipped(entry.name) || file === join(path, SKILL_FILE)) {
        continue;
      }
      if (entry.isDirectory()) {
        await walk(file);
        continue;
      }
      if (!(await syncedFile(root, file, entry))) {
        continue;
      }
      const raw = await readFile(file);
      let content: string;
      try {
        content = decoder.decode(raw);
      } catch {
        throw new ConfigurationError(
          `${file} is not text, and a skill brings only text files`,
        );
      }
      files[relative(path, file).split(sep).join(posix.sep)] = content;
    }
  };

  await walk(path);
  return files;
}

/**
 * Reads a skill file: frontmatter between `---` lines, then the instructions.
 *
 * The recognised keys are name, description, capture_video and deadline. A
 * deadline is a Go duration, so `30s` and `2m` both read the way they look, and a bare
 * number is seconds.
 */
export function parseSkill(name: string, content: string, where = name): Skill {
  const [frontmatter, body] = cutFrontmatter(content);
  const skill: Skill = { name, description: '', instructions: body.trim() };

  for (const line of frontmatter.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const at = trimmed.indexOf(':');
    if (at < 0) {
      throw new ConfigurationError(
        `${where}: ${JSON.stringify(trimmed)} is not a key and a value`,
      );
    }

    const key = trimmed.slice(0, at).trim();
    const value = trimmed
      .slice(at + 1)
      .trim()
      .replace(/^["']|["']$/g, '');
    switch (key) {
      case 'name':
        skill.name = value;
        break;
      case 'description':
        skill.description = value;
        break;
      case 'capture_video':
        if (value !== 'true' && value !== 'false') {
          throw new ConfigurationError(
            `${where}: capture_video must be true or false`,
          );
        }
        skill.captureVideo = value === 'true';
        break;
      case 'deadline':
        skill.deadlineMs = parseDeadline(value, where);
        break;
      default:
        break;
    }
  }

  if (!skill.description) {
    throw new ConfigurationError(
      `${where}: a skill needs a description, since it is all the fast model sees`,
    );
  }
  if (!skill.instructions) {
    throw new ConfigurationError(
      `${where}: a skill needs instructions, since they are what the subagent answers under`,
    );
  }
  return skill;
}

/** Separates a leading `---` block from the body. */
function cutFrontmatter(content: string): [frontmatter: string, body: string] {
  const trimmed = content.replace(/^[\uFEFF \t\r\n]+/, '');
  if (!trimmed.startsWith('---')) {
    return ['', content];
  }

  const rest = trimmed.slice(3).replace(/^[\r\n]+/, '');
  const end = rest.indexOf('\n---');
  if (end < 0) {
    return ['', content];
  }
  return [rest.slice(0, end), rest.slice(end + 4).replace(/^[-\r\n]+/, '')];
}
