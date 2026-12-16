import { readFile, realpath, stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { ConfigurationError } from '../errors/index.js';
import { compileUIPrompt } from '../ui/prompt.js';
import {
  type UIBlueprint,
  type UIDeclaration,
  type UIPortableComponent,
} from '../ui/types.js';
import { AGENT_FILE } from './constants.js';
import { leaves, missing } from './files.js';
import { block, listItem, ownsLine } from './yaml/block.js';
import { flowList } from './yaml/flow.js';
import { scalar, uncomment } from './yaml/scalars.js';
import { refuseUnknown } from './yaml/tree.js';

const DEFAULT_UI_COMPONENTS = 'ui/components.json';

const DEFAULT_UI_BLUEPRINTS = 'ui/blueprints.yaml';

const MAX_UI_FILE_BYTES = 512 << 10;

/** What ui/components.json may say, as Go reads it; anything else is refused there too. */
const UI_COMPONENT_KEYS = new Set([
  'name',
  'description',
  'parameters',
  'events',
  'slots',
]);

const UI_PARAMETERS_KEYS = new Set([
  'type',
  'properties',
  'required',
  'x-order',
]);

const UI_PROPERTY_KEYS = new Set([
  'type',
  'format',
  'description',
  'enum',
  'items',
]);

const UI_EVENT_KEYS = new Set(['name', 'description']);

export async function loadUIPrompt(
  root: string,
  ui: UIDeclaration,
): Promise<string> {
  let components: UIPortableComponent[] = [];
  const compRel =
    ui.components ||
    ((await existsInside(root, DEFAULT_UI_COMPONENTS))
      ? DEFAULT_UI_COMPONENTS
      : '');
  if (compRel) {
    const { text: componentText, full } = await readInsideFolder(root, compRel);
    let parsed: unknown;
    try {
      parsed = JSON.parse(componentText);
    } catch (cause) {
      throw new ConfigurationError(
        `${full}: invalid JSON: ${cause instanceof Error ? cause.message : String(cause)}`,
      );
    }
    if (!Array.isArray(parsed)) {
      throw new ConfigurationError(
        `${full}: expected an array of portable UI components`,
      );
    }
    components = parsed as UIPortableComponent[];
    for (const comp of components) {
      const named = `component ${JSON.stringify(comp?.name)}`;
      refuseUnknown(Object.keys(comp ?? {}), UI_COMPONENT_KEYS, named, full);
      refuseUnknown(
        Object.keys(comp?.parameters ?? {}),
        UI_PARAMETERS_KEYS,
        `${named} parameters`,
        full,
      );
      for (const [key, prop] of Object.entries(
        comp?.parameters?.properties ?? {},
      )) {
        refuseUnknown(
          Object.keys(prop ?? {}),
          UI_PROPERTY_KEYS,
          `${named} property ${JSON.stringify(key)}`,
          full,
        );
      }
      for (const event of comp?.events ?? []) {
        refuseUnknown(
          Object.keys(event ?? {}),
          UI_EVENT_KEYS,
          `${named} event`,
          full,
        );
      }
    }
  }

  let blueprints: UIBlueprint[] = [];
  const bpRel =
    ui.blueprints ||
    ((await existsInside(root, DEFAULT_UI_BLUEPRINTS))
      ? DEFAULT_UI_BLUEPRINTS
      : '');
  if (bpRel) {
    const { text: blueprintText, full } = await readInsideFolder(root, bpRel);
    blueprints = parseBlueprints(blueprintText, full);
  }

  return compileUIPrompt(ui, components, blueprints, join(root, AGENT_FILE));
}

async function readInsideFolder(
  root: string,
  rel: string,
): Promise<{ text: string; full: string }> {
  if (isAbsolute(rel)) {
    throw new ConfigurationError(
      `ui path ${JSON.stringify(rel)} must be relative to the agent directory`,
    );
  }
  const rootReal = await realpath(root);
  const full = join(root, ...rel.split('/'));
  const targetReal = await realpath(full).catch(missing);
  if (!targetReal) {
    throw new ConfigurationError(`${full} does not exist`);
  }
  if (leaves(rootReal, targetReal)) {
    throw new ConfigurationError(
      `ui path ${JSON.stringify(rel)} leaves the agent directory`,
    );
  }
  const info = await stat(targetReal);
  if (info.size > MAX_UI_FILE_BYTES) {
    throw new ConfigurationError(`${full} exceeds ${MAX_UI_FILE_BYTES} bytes`);
  }
  return { text: await readFile(targetReal, 'utf8'), full };
}

async function existsInside(root: string, rel: string): Promise<boolean> {
  try {
    await readInsideFolder(root, rel);
    return true;
  } catch {
    return false;
  }
}

export function parseBlueprints(
  content: string,
  where = DEFAULT_UI_BLUEPRINTS,
): UIBlueprint[] {
  const lines = content.split('\n').map((l) => l.replace(/\r$/, ''));
  const out: UIBlueprint[] = [];
  const seen = new Set<string>();
  let current: Partial<UIBlueprint> | undefined;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    let body = trimmed;
    let column = line.length - line.trimStart().length;
    if (trimmed === '-' || trimmed.startsWith('- ')) {
      current = {};
      out.push(current as UIBlueprint);
      body = trimmed.slice(1).trim();
      column += trimmed.length - body.length;
      if (!body) {
        continue;
      }
    }
    if (!current) {
      throw new ConfigurationError(
        `${where}: blueprints must be a YAML list starting with "- "`,
      );
    }
    const entry = /^([A-Za-z_][\w-]*):(?:\s+(.*))?$/.exec(body);
    if (!entry) {
      throw new ConfigurationError(
        `${where}: ${JSON.stringify(trimmed)} is not a key and value`,
      );
    }
    const key = entry[1]!;
    const inline = uncomment(entry[2] ?? '').trim();
    const nested: string[] = [];
    while (i + 1 < lines.length) {
      const next = lines[i + 1]!;
      if (next.trim() && !ownsLine(next, column, inline)) {
        break;
      }
      nested.push(next);
      i++;
    }
    const written = nested
      .map((n) => n.trim())
      .filter((n) => n && !n.startsWith('#'));

    switch (key) {
      case 'name':
        current.name = scalar(inline) ?? '';
        break;
      case 'when':
        current.when = /^[|>]-?$/.test(inline)
          ? block(nested, inline).trim()
          : (scalar(inline) ?? '');
        break;
      case 'example':
        current.example = /^[|>]-?$/.test(inline)
          ? block(nested, inline).trim()
          : (scalar(inline) ?? '');
        break;
      case 'order':
        current.order = inline
          ? flowList(inline, 'order', where)
          : written.map((w) => listItem(w, 'order', where));
        break;
      case 'rules':
        current.rules = inline
          ? flowList(inline, 'rules', where)
          : written.map((w) => listItem(w, 'rules', where));
        break;
      default:
        throw new ConfigurationError(
          `${where}: unknown blueprint key ${JSON.stringify(key)}`,
        );
    }
  }

  return out.map((bp) => {
    if (!bp.name) {
      throw new ConfigurationError(`${where}: a blueprint needs a name`);
    }
    if (seen.has(bp.name)) {
      throw new ConfigurationError(
        `${where}: duplicate blueprint ${JSON.stringify(bp.name)}`,
      );
    }
    seen.add(bp.name);
    if (!bp.when) {
      throw new ConfigurationError(
        `${where}: blueprint ${JSON.stringify(bp.name)} needs a when condition`,
      );
    }
    if (!bp.order || bp.order.length === 0) {
      throw new ConfigurationError(
        `${where}: blueprint ${JSON.stringify(bp.name)} needs an order list`,
      );
    }
    return bp as UIBlueprint;
  });
}
