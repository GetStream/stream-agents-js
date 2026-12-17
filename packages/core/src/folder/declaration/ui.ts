import { ConfigurationError } from '../../errors/index.js';
import type { UIDeclaration } from '../../ui/types.js';
import { listItem, ownsLine } from '../yaml/block.js';
import { flowList } from '../yaml/flow.js';
import { scalar, uncomment } from '../yaml/scalars.js';

const UI_KEYS = new Set([
  'format',
  'keep',
  'components',
  'blueprints',
  'patch_mode',
  'voice_ui',
  'rules',
]);

export function parseUIDeclaration(
  indented: string[],
  inline: string,
  where: string,
): UIDeclaration | undefined {
  // `ui:` with nothing under it is null, which turns no catalog on; `ui: {}` turns on all of it.
  if (!indented.some((line) => line.trim() && !line.trim().startsWith('#'))) {
    if (scalar(inline) === undefined) {
      return undefined;
    }
    if (/^\{\s*\}$/.test(inline)) {
      return {};
    }
  }
  if (inline) {
    throw new ConfigurationError(`${where}: ui should be a mapping`);
  }
  const out: UIDeclaration = {};
  const lines = indented.map((line) => line.replace(/\r$/, ''));

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const column = raw.length - raw.trimStart().length;
    const entry = /^([A-Za-z_][\w-]*):(?:\s+(.*))?$/.exec(trimmed);
    if (!entry) {
      throw new ConfigurationError(
        `${where}: ${JSON.stringify(trimmed)} is not a ui setting`,
      );
    }
    const key = entry[1]!;
    const val = uncomment(entry[2] ?? '').trim();
    if (!UI_KEYS.has(key)) {
      throw new ConfigurationError(
        `${where}: ${JSON.stringify(key)} is not something ui says; ${[...UI_KEYS].join(', ')} are`,
      );
    }
    const children: string[] = [];
    while (i + 1 < lines.length) {
      const next = lines[i + 1]!;
      if (next.trim() && !ownsLine(next, column, val)) {
        break;
      }
      children.push(next.trim());
      i++;
    }
    const items = children.filter((c) => c && !c.startsWith('#'));

    switch (key) {
      case 'format': {
        const fmt = scalar(val);
        if (fmt) {
          if (fmt !== 'openui' && fmt !== 'a2ui') {
            throw new ConfigurationError(
              `${where}: ui.format must be openui or a2ui, not ${JSON.stringify(fmt)}`,
            );
          }
          out.format = fmt;
        }
        break;
      }
      case 'components': {
        const comp = scalar(val);
        if (comp !== undefined) {
          out.components = comp;
        }
        break;
      }
      case 'blueprints': {
        const bp = scalar(val);
        if (bp !== undefined) {
          out.blueprints = bp;
        }
        break;
      }
      case 'patch_mode':
        out.patchMode = uiBool(val, 'ui.patch_mode', where);
        break;
      case 'voice_ui':
        out.voiceUI = uiBool(val, 'ui.voice_ui', where);
        break;
      case 'keep': {
        const list = val
          ? flowList(val, 'ui.keep', where)
          : items.map((c) => listItem(c, 'ui.keep', where));
        out.keep = list.filter(Boolean);
        break;
      }
      case 'rules': {
        const list = val
          ? flowList(val, 'ui.rules', where)
          : items.map((c) => listItem(c, 'ui.rules', where));
        out.rules = list.filter(Boolean);
        break;
      }
    }
  }
  // The router and the apps merge only OpenUI patches; an A2UI reply writes a new surface.
  if (out.format === 'a2ui' && out.patchMode) {
    throw new ConfigurationError(
      `${where}: ui.patch_mode is for openui: an A2UI reply writes its UI on a new surface`,
    );
  }
  return out;
}

function uiBool(raw: string, key: string, where: string): boolean {
  const val = scalar(raw);
  if (val !== 'true' && val !== 'false') {
    throw new ConfigurationError(`${where}: ${key} must be true or false`);
  }
  return val === 'true';
}
