import { ConfigurationError } from '../errors/index.js';
import { A2UI_BASIC_CATALOG } from '../generated/a2ui.js';
import { A2UI_IDENTIFIER } from './a2ui/constants.js';
import { compileA2UIPrompt } from './a2ui/prompt.js';
import {
  checkBlueprint,
  extractFence,
  uiOpening,
  uiPascalName,
  uiRules,
  UI_BLUEPRINTS_HEADING,
} from './prompt-parts.js';
import { type BuiltinComponent, BUILTINS } from './builtins.js';
import { validateOpenUIProgram } from './openui-validate.js';
import type {
  UIBlueprint,
  UIDeclaration,
  UIPortableComponent,
} from './types.js';

export { uiPascalName } from './prompt-parts.js';

const PORTABLE_NAME = /^[a-z][a-z0-9_]{0,63}$/;

/** Validates portable components and compiles a deterministic, prefix-cache-safe system prompt section. */
export function compileUIPrompt(
  settings: UIDeclaration,
  components: readonly UIPortableComponent[] = [],
  blueprints: readonly UIBlueprint[] = [],
  where = 'ui',
): string {
  if (
    settings.format &&
    settings.format !== 'openui' &&
    settings.format !== 'a2ui'
  ) {
    throw new ConfigurationError(
      `${where}: ui.format must be openui or a2ui, not ${JSON.stringify(settings.format)}`,
    );
  }
  // The router and the apps merge only OpenUI patches; an A2UI reply writes a new surface.
  if (settings.format === 'a2ui' && settings.patchMode) {
    throw new ConfigurationError(
      `${where}: ui.patch_mode is for openui: an A2UI reply writes its UI on a new surface`,
    );
  }
  validatePortableComponents(components, settings.format, where);
  if (settings.format === 'a2ui') {
    return compileA2UIPrompt(settings, components, blueprints, where);
  }

  const byName = new Map(BUILTINS.map((b) => [b.name, b]));
  const customArity = new Map<string, number>();
  for (const comp of components) {
    const order = comp.parameters?.['x-order'] ?? [];
    customArity.set(
      uiPascalName(comp.name),
      order.length + (comp.slots?.length ?? 0),
    );
  }

  const included = new Set<string>(['Card']);
  if (!settings.keep || settings.keep.length === 0) {
    for (const b of BUILTINS) {
      included.add(b.name);
    }
  } else {
    const queue: string[] = [];
    for (const name of settings.keep) {
      if (customArity.has(name)) {
        continue;
      }
      if (!byName.has(name)) {
        throw new ConfigurationError(
          `${where}: ui.keep names unknown component ${JSON.stringify(name)}`,
        );
      }
      if (!included.has(name)) {
        included.add(name);
        queue.push(name);
      }
    }
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const dep of byName.get(current)?.deps ?? []) {
        if (!included.has(dep)) {
          included.add(dep);
          queue.push(dep);
        }
      }
    }
  }

  const knownArity = new Map<string, number>();
  const selected: BuiltinComponent[] = [];
  for (const b of BUILTINS) {
    if (included.has(b.name)) {
      selected.push(b);
      knownArity.set(b.name, b.maxArgs);
    }
  }
  for (const [k, v] of customArity) {
    knownArity.set(k, v);
  }

  for (const bp of blueprints) {
    checkBlueprint(bp, where);
    if (bp.example) {
      const problems = validateOpenUIProgram(
        extractFence(bp.example, 'openui-lang'),
        knownArity,
      );
      if (problems.length > 0) {
        throw new ConfigurationError(
          `${where}: blueprint ${JSON.stringify(bp.name)} example is invalid: ${problems.join('; ')}`,
        );
      }
    }
  }

  const lines = uiOpening('openui-lang', settings.voiceUI);

  lines.push(
    '### Syntax & Streaming Invariants',
    '1. Put `root = Card([...])` on the FIRST line so the card shell streams immediately.',
    '2. Every statement is `identifier = Expression` on its own line; arguments are strictly POSITIONAL (`TypeName(arg1, arg2)` — never `key: value`).',
    '3. Every defined identifier other than `root` and `$state` variables must be referenced from `root`.',
    '4. Never fabricate image URLs; use custom components or icons when no verified URL is in context.',
  );
  if (settings.patchMode) {
    lines.push(
      '5. When refining an existing UI from the immediately preceding turn (e.g. updating a time slot, party size, or filter), emit only the changed statements inside a ```openui-patch fenced block (`$party = 4`, or `oldSection = null` to remove).',
    );
  }

  lines.push('', '### Allowed Component Signatures');
  for (const def of selected) {
    lines.push(`- ${def.signature}`);
  }
  for (const comp of components) {
    lines.push(`- ${portableSignature(comp)}`);
  }

  if (blueprints.length > 0) {
    lines.push(...UI_BLUEPRINTS_HEADING);
    for (const bp of blueprints) {
      const suffix =
        bp.rules && bp.rules.length > 0 ? ` — ${bp.rules.join('; ')}` : '';
      lines.push(
        `- **${bp.name}** (when ${bp.when}): \`Card([${bp.order.join(' -> ')}])\`${suffix}`,
      );
      if (bp.example) {
        lines.push(
          '',
          '```openui-lang',
          extractFence(bp.example, 'openui-lang').trim(),
          '```',
        );
      }
    }
  }

  lines.push(...uiRules(settings.rules));

  return lines.join('\n').trim();
}

function validatePortableComponents(
  components: readonly UIPortableComponent[],
  format: UIDeclaration['format'],
  where: string,
): void {
  // A2UI reserves Surface for the surface itself.
  const builtins = new Set(
    format === 'a2ui'
      ? [...Object.keys(A2UI_BASIC_CATALOG.components), 'Surface']
      : BUILTINS.map((b) => b.name),
  );
  const seen = new Set<string>();
  for (const comp of components) {
    if (!PORTABLE_NAME.test(comp.name)) {
      throw new ConfigurationError(
        `${where}: component ${JSON.stringify(comp.name)} must be snake_case`,
      );
    }
    const pascal = uiPascalName(comp.name);
    if (builtins.has(pascal)) {
      throw new ConfigurationError(
        `${where}: component ${JSON.stringify(comp.name)} (${pascal}) collides with a built-in component`,
      );
    }
    if (seen.has(pascal)) {
      throw new ConfigurationError(
        `${where}: duplicate component ${JSON.stringify(comp.name)}`,
      );
    }
    seen.add(pascal);
    if (!comp.description?.trim()) {
      throw new ConfigurationError(
        `${where}: component ${JSON.stringify(comp.name)} needs a description`,
      );
    }
    const props = comp.parameters?.properties ?? {};
    const propKeys = Object.keys(props);
    const order = comp.parameters?.['x-order'] ?? [];
    if (propKeys.length > 0 && order.length !== propKeys.length) {
      throw new ConfigurationError(
        `${where}: component ${JSON.stringify(comp.name)} parameters.x-order must list all ${propKeys.length} properties`,
      );
    }
    for (const key of order) {
      if (!Object.hasOwn(props, key)) {
        throw new ConfigurationError(
          `${where}: component ${JSON.stringify(comp.name)} x-order names unknown property ${JSON.stringify(key)}`,
        );
      }
    }
    // An A2UI property is a key of the component's JSON object, which the renderers refuse
    // unless it is an identifier.
    if (format === 'a2ui') {
      for (const key of order) {
        if (!A2UI_IDENTIFIER.test(key)) {
          throw new ConfigurationError(
            `${where}: component ${JSON.stringify(comp.name)} property ${JSON.stringify(key)} must be an identifier: letters, digits and _, not starting with a digit`,
          );
        }
      }
    }
  }
}

function portableSignature(comp: UIPortableComponent): string {
  const required = new Set(comp.parameters?.required ?? []);
  const props = comp.parameters?.properties ?? {};
  const order = comp.parameters?.['x-order'] ?? [];
  const params: string[] = [];
  for (const key of order) {
    const prop = props[key];
    if (!prop) {
      continue;
    }
    const opt = required.has(key) ? '' : '?';
    const typ =
      prop.enum && prop.enum.length > 0
        ? prop.enum.map((e) => JSON.stringify(e)).join(' | ')
        : prop.type;
    params.push(`${key}${opt}: ${typ}`);
  }
  for (const slot of comp.slots ?? []) {
    params.push(`${slot}?: Component[]`);
  }
  const details = [comp.description.trim()];
  for (const ev of comp.events ?? []) {
    if (ev.description?.trim()) {
      details.push(ev.description.trim());
    }
  }
  return `${uiPascalName(comp.name)}(${params.join(', ')}) — ${details.join(' ')}`;
}
