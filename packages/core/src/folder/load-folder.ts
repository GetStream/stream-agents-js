import { realpath, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';

import type { Folder } from '../agent/types.js';
import { ConfigurationError } from '../errors/index.js';
import { trimEnd } from '../internal/trim.js';
import {
  AGENT_FILE,
  AGENT_STAMP,
  GUARDRAIL_FILE,
  INSTRUCTIONS_FILE,
  KNOWLEDGE_DIR,
  KNOWLEDGE_URLS_FILE,
  SIMULATIONS_DIR,
  SKILLS_DIR,
} from './constants.js';
import { parseDeclaration } from './declaration/declaration.js';
import { missing, readInside } from './files.js';
import { loadKnowledge, parsePages } from './knowledge.js';
import { loadSimulations } from './simulations.js';
import { loadSkills } from './skills.js';
import { stampAt } from './stamp.js';
import { loadUIPrompt } from './ui.js';

/**
 * Reads an agent directory.
 *
 * ```
 * agents/jean/
 *   agent.yaml
 *   instructions.md
 *   guardrail.md
 *   skills/think.md
 *   skills/pdf/SKILL.md
 *   skills/pdf/scripts/fill.py
 *   knowledge/pricing.md
 *   knowledge/urls.yaml
 *   simulations/lunch.yaml
 * ```
 *
 * agent.yaml is what makes a directory an agent, so it is required. Everything else is
 * optional: a directory with only instructions.md beside it is a valid agent, and so is one
 * with only skills. A skill is a markdown file with frontmatter naming what the fast model
 * sees; the body is the prompt only the subagent sees.
 */
export async function loadFolder(path: string): Promise<Folder> {
  const info = await stat(path).catch(missing);
  if (!info?.isDirectory()) {
    throw new ConfigurationError(`${path} is not an agent directory`);
  }
  // What is loaded is what the directory holds: a link out of it is refused wherever it is.
  const root = await realpath(path);
  const declaration = await readInside(root, join(path, AGENT_FILE));
  if (declaration === undefined) {
    throw new ConfigurationError(
      `${path} has no ${AGENT_FILE}, so it is not an agent directory`,
    );
  }
  const settings = parseDeclaration(declaration, join(path, AGENT_FILE));
  const simulations = await loadSimulations(join(path, SIMULATIONS_DIR), root);
  const instructions = (
    (await readInside(root, join(path, INSTRUCTIONS_FILE))) ?? ''
  ).trim();
  // Kept apart from instructions.md, so a session opened with `ui: false` is not told it.
  const uiInstructions = settings.ui
    ? await loadUIPrompt(path, settings.ui)
    : '';

  return {
    path,
    name: settings.name || basename(trimEnd(path, '/\\')),
    settings,
    stamp: stampAt(join(path, AGENT_STAMP)),
    instructions,
    ...(uiInstructions ? { uiInstructions } : {}),
    guardrail: (
      (await readInside(root, join(path, GUARDRAIL_FILE))) ?? ''
    ).trim(),
    skills: await loadSkills(join(path, SKILLS_DIR), root),
    knowledge: await loadKnowledge(join(path, KNOWLEDGE_DIR), root),
    knowledgeURLs: parsePages(
      (await readInside(
        root,
        join(path, KNOWLEDGE_DIR, KNOWLEDGE_URLS_FILE),
      )) ?? '',
      join(path, KNOWLEDGE_DIR, KNOWLEDGE_URLS_FILE),
    ),
    ...(simulations ? { simulations } : {}),
  };
}
