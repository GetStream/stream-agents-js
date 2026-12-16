import { readFile, readdir, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { Schemas } from '../client/client.js';
import { ConfigurationError } from '../errors/index.js';
import { SIMULATIONS_DIR } from './constants.js';
import { insideAgent, missing, skipped, syncedFile } from './files.js';
import { block, mapping } from './yaml/block.js';
import { scalar, uncomment } from './yaml/scalars.js';
import { count } from './yaml/tree.js';

/** What a simulation may say, as text and as a count. Anything else is refused. */
const SIMULATION_TEXT = new Set([
  'name',
  'scenario',
  'assertion',
  'mode',
  'caller_target',
  'judge_target',
  'caller_stt',
  'caller_tts',
  'caller_voice',
]);

const SIMULATION_COUNTS = new Set(['variations', 'max_turns']);

/**
 * Reads every .yaml and .yml file in simulations/, by file name, each a list of simulations.
 *
 * Undefined when there is no simulations/, which is different from one that declares none:
 * the first leaves what is stored alone and the second deletes it. A name two simulations
 * share is refused, since a sync finds a simulation by its name.
 */
export async function loadSimulations(
  path: string,
  root: string,
): Promise<Schemas['SimulationDeclaration'][] | undefined> {
  const info = await stat(path).catch(missing);
  if (!info) {
    return undefined;
  }
  if (!info.isDirectory()) {
    throw new ConfigurationError(`${path} is not a directory`);
  }
  await insideAgent(root, path);

  const simulations: Schemas['SimulationDeclaration'][] = [];
  const named = new Map<string, string>();
  const entries = await readdir(path, { withFileTypes: true });
  for (const entry of entries.sort((one, other) =>
    one.name.localeCompare(other.name),
  )) {
    const extension = extname(entry.name).toLowerCase();
    const file = join(path, entry.name);
    if (
      skipped(entry.name) ||
      (!entry.isFile() && !entry.isSymbolicLink()) ||
      (extension !== '.yaml' && extension !== '.yml') ||
      !(await syncedFile(root, file, entry))
    ) {
      continue;
    }
    for (const simulation of parseSimulations(
      await readFile(file, 'utf8'),
      file,
    )) {
      const first = named.get(simulation.name);
      if (first) {
        throw new ConfigurationError(
          `${file}: simulation ${JSON.stringify(simulation.name)} is also declared in ${first}`,
        );
      }
      named.set(simulation.name, entry.name);
      simulations.push(simulation);
    }
  }
  return simulations;
}

/**
 * Reads one simulations/*.yaml file: a list of conversations to run against the agent.
 *
 * ```yaml
 * - name: lunch order with a change
 *   scenario: >
 *     Order a turkey club, then swap it
 *     for a veggie wrap.
 *   assertion: The final order is one veggie wrap.
 *   variations: 3
 *   tags:
 *     area: orders
 * ```
 *
 * Parsed by hand for the same reason agent.yaml is. A scenario is prose, so a value may be
 * a `|` or `>` block as well as one line. A key nobody knows is refused, as in agent.yaml,
 * and so is a simulation missing its name, scenario or assertion.
 */
export function parseSimulations(
  content: string,
  where = SIMULATIONS_DIR,
): Schemas['SimulationDeclaration'][] {
  const lines = content.split('\n').map((line) => line.replace(/\r$/, ''));
  const items: Record<string, string | number | Record<string, string>>[] = [];
  let current:
    Record<string, string | number | Record<string, string>> | undefined;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] as string;
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    let body = trimmed;
    let column = line.length - line.trimStart().length;
    if (trimmed === '-' || trimmed.startsWith('- ')) {
      current = {};
      items.push(current);
      body = trimmed.slice(1).trim();
      column += trimmed.length - body.length;
      if (!body) {
        continue;
      }
    }
    if (!current) {
      throw new ConfigurationError(
        `${where}: a simulations file is a list, each item starting "- "`,
      );
    }

    const entry = /^([A-Za-z_][\w-]*):(?:\s+(.*))?$/.exec(body);
    if (!entry) {
      throw new ConfigurationError(
        `${where}: ${JSON.stringify(trimmed)} is not a key and a value`,
      );
    }
    const key = entry[1] as string;
    const inline = (entry[2] ?? '').trim();

    // What is indented deeper than the key belongs to it: a block of prose, or the tags.
    const nested: string[] = [];
    while (index + 1 < lines.length) {
      const next = lines[index + 1] as string;
      if (next.trim() && next.length - next.trimStart().length <= column) {
        break;
      }
      nested.push(next);
      index++;
    }
    const written = nested.filter((one) => one.trim());

    if (SIMULATION_TEXT.has(key)) {
      if (/^[|>]-?$/.test(inline)) {
        current[key] = block(nested, inline);
      } else if (written.length > 0) {
        throw new ConfigurationError(
          `${where}: ${key} is one value, not a list`,
        );
      } else {
        current[key] = scalar(uncomment(inline)) ?? '';
      }
    } else if (SIMULATION_COUNTS.has(key)) {
      current[key] = count(scalar(inline) ?? '', key, where);
    } else if (key === 'tags') {
      current[key] = mapping(
        written.map((one) => one.trim()),
        inline,
        key,
        where,
      );
    } else {
      throw new ConfigurationError(
        `${where}: ${JSON.stringify(key)} is not something a simulation says`,
      );
    }
  }

  return items.map((fields) => {
    const name = fields['name'];
    if (!name) {
      throw new ConfigurationError(`${where}: a simulation needs a name`);
    }
    for (const required of ['scenario', 'assertion']) {
      if (!fields[required]) {
        throw new ConfigurationError(
          `${where}: simulation ${JSON.stringify(name)} needs a ${required}`,
        );
      }
    }
    const mode = fields['mode'];
    if (mode !== undefined && mode !== 'text' && mode !== 'audio') {
      throw new ConfigurationError(
        `${where}: simulation ${JSON.stringify(name)} is text or audio, not ${JSON.stringify(mode)}`,
      );
    }
    return fields as Schemas['SimulationDeclaration'];
  });
}
