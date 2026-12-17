import { ConfigurationError } from '../../errors/index.js';
import {
  A2UI_BASIC_CATALOG,
  A2UI_PROTOCOL,
  A2UI_WRITING,
  type A2UISchema,
} from '../../generated/a2ui.js';
import type {
  UIBlueprint,
  UIDeclaration,
  UIPortableComponent,
} from '../types.js';
import {
  checkBlueprint,
  extractFence,
  uiOpening,
  uiPascalName,
  uiRules,
  UI_BLUEPRINTS_HEADING,
} from '../prompt-parts.js';
import { checkA2UIProgram } from './check.js';
import { A2UI_CATALOG_ID, A2UI_FENCE } from './constants.js';
import { isRecord } from '../../internal/guards.js';

/**
 * What the model is told to write UI in A2UI with: the renderer's protocol and guidelines, then the
 * catalog it draws with, the basic catalog's components and functions that keep names beside the
 * app's own, as the renderer serializes it.
 */
export function compileA2UIPrompt(
  settings: UIDeclaration,
  components: readonly UIPortableComponent[],
  blueprints: readonly UIBlueprint[],
  where: string,
): string {
  const custom = new Map<string, A2UISchema>();
  for (const comp of components) {
    custom.set(uiPascalName(comp.name), a2uiComponentSchema(comp));
  }

  const basicComponents = new Map(
    Object.entries(A2UI_BASIC_CATALOG.components),
  );
  const basicFunctions = new Map(Object.entries(A2UI_BASIC_CATALOG.functions));
  const catalogComponents = new Map<string, A2UISchema>();
  const catalogFunctions = new Map<string, A2UISchema>();
  if (!settings.keep || settings.keep.length === 0) {
    basicComponents.forEach((schema, name) =>
      catalogComponents.set(name, schema),
    );
    basicFunctions.forEach((schema, name) =>
      catalogFunctions.set(name, schema),
    );
  }
  for (const name of settings.keep ?? []) {
    const component = basicComponents.get(name);
    const fn = basicFunctions.get(name);
    if (component) {
      catalogComponents.set(name, component);
    } else if (fn) {
      catalogFunctions.set(name, fn);
    } else if (!custom.has(name)) {
      throw new ConfigurationError(
        `${where}: ui.keep names ${JSON.stringify(name)}, which is neither a component nor a function of the A2UI basic catalog`,
      );
    }
  }
  custom.forEach((schema, name) => catalogComponents.set(name, schema));

  for (const bp of blueprints) {
    checkBlueprint(bp, where);
    if (!bp.example) {
      continue;
    }
    const problems = checkA2UIProgram(
      extractFence(bp.example, A2UI_FENCE),
      catalogComponents,
    );
    if (problems.length > 0) {
      throw new ConfigurationError(
        `${where}: blueprint ${JSON.stringify(bp.name)} example is invalid: ${problems.join('; ')}`,
      );
    }
  }

  let out = `${uiOpening(A2UI_FENCE, settings.voiceUI).join('\n')}\n`;
  out += `${A2UI_WRITING.trim()}\n\n`;
  out += `${a2uiSubsection(A2UI_PROTOCOL)}\n\n`;
  out += `${a2uiSubsection(A2UI_BASIC_CATALOG.instructions)}\n\n`;
  out += `### The catalog \`${A2UI_CATALOG_ID}\`\n\n\`\`\`json\n${a2uiCatalogDocument(catalogComponents, catalogFunctions)}\n\`\`\`\n`;

  if (blueprints.length > 0) {
    out += `${UI_BLUEPRINTS_HEADING.join('\n')}\n`;
    for (const bp of blueprints) {
      out += `- **${bp.name}** (when ${bp.when.trim()}): a Column of \`${bp.order.join(' -> ')}\``;
      if (bp.rules && bp.rules.length > 0) {
        out += ` — ${bp.rules.join('; ')}`;
      }
      out += '\n';
      if (bp.example) {
        out += `\n\`\`\`${A2UI_FENCE}\n${extractFence(bp.example, A2UI_FENCE).trim()}\n\`\`\`\n`;
      }
    }
  }

  out += uiRules(settings.rules).join('\n');

  return out.trim();
}

/** Nests the renderer's text under the section's own heading. */
function a2uiSubsection(text: string): string {
  return text
    .trim()
    .split('\n')
    .map((line) => {
      if (line.startsWith('## ')) {
        return `### ${line.slice(3)}`;
      }
      if (line.startsWith('# ')) {
        return `### ${line.slice(2)}`;
      }
      return line;
    })
    .join('\n');
}

/**
 * An app component as the renderer has it in its catalog (PortableComponent in stream-chat-swift):
 * its parameters are its properties, and what its events do joins its description, as the
 * component reports them itself.
 */
function a2uiComponentSchema(comp: UIPortableComponent): A2UISchema {
  const properties: Record<string, unknown> = {
    component: { const: uiPascalName(comp.name) },
  };
  for (const [key, prop] of Object.entries(comp.parameters?.properties ?? {})) {
    const schema: Record<string, unknown> = {};
    if (prop.type) {
      schema.type = prop.type;
    }
    if (prop.format) {
      schema.format = prop.format;
    }
    if (prop.description) {
      schema.description = prop.description;
    }
    if (prop.enum && prop.enum.length > 0) {
      schema.enum = prop.enum;
    }
    // Go writes the numbers in items as they were written (1.0 stays 1.0); JSON.parse has already
    // read them as numbers, so 1.0 is written 1.
    if (prop.items !== undefined) {
      schema.items = prop.items;
    }
    properties[key] = schema;
  }
  const required = ['component', ...(comp.parameters?.required ?? [])].sort();

  const notes = [
    comp.description,
    ...(comp.events ?? []).map((event) => event.description ?? ''),
  ]
    .map(a2uiSentence)
    .filter(Boolean);
  return { description: notes.join(' '), properties, required, type: 'object' };
}

function a2uiSentence(text: string): string {
  const trimmed = text.trim();
  if (trimmed === '' || '.!?'.includes(trimmed.at(-1)!)) {
    return trimmed;
  }
  return `${trimmed}.`;
}

/** The catalog as the renderer serializes it, keys sorted, on one line. */
function a2uiCatalogDocument(
  components: ReadonlyMap<string, A2UISchema>,
  functions: ReadonlyMap<string, A2UISchema>,
): string {
  const document: Record<string, unknown> = {
    $defs: {
      anyComponent: {
        discriminator: { propertyName: 'component' },
        oneOf: [...components.keys()]
          .sort()
          .map((name) => ({ $ref: `#/components/${name}` })),
      },
      anyFunction: {
        oneOf: [...functions.keys()]
          .sort()
          .map((name) => ({ $ref: `#/functions/${name}` })),
      },
    },
    $id: A2UI_CATALOG_ID,
    $schema: A2UI_BASIC_CATALOG.$schema,
    catalogId: A2UI_CATALOG_ID,
    description: A2UI_BASIC_CATALOG.description,
    protocolVersion: '1.0',
    title: A2UI_BASIC_CATALOG.title,
  };
  if (components.size > 0) {
    document.components = Object.fromEntries(components);
  }
  if (functions.size > 0) {
    document.functions = Object.fromEntries(functions);
  }
  return stringifySorted(document);
}

/**
 * JSON on one line with every object's keys sorted, as Go writes a map. Go also reads a lone
 * surrogate as U+FFFD and escapes U+2028 and U+2029, which JSON.stringify writes as they are.
 */
function stringifySorted(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (typeof item === 'string') {
      return wellFormed(item);
    }
    if (isRecord(item)) {
      const entries = Object.keys(item).map((key): [string, unknown] => [
        wellFormed(key),
        item[key],
      ]);
      return Object.fromEntries(
        entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
      );
    }
    return item;
  }).replace(/[\u2028\u2029]/g, (separator) =>
    separator === '\u2028' ? '\\u2028' : '\\u2029',
  );
}

const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

function wellFormed(text: string): string {
  return text.replace(LONE_SURROGATE, '\uFFFD');
}
