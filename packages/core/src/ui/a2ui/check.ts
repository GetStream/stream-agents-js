import type { A2UISchema } from '../../generated/a2ui.js';
import { A2UI_CATALOG_ID, A2UI_IDENTIFIER } from './constants.js';
import { isRecord } from '../../internal/guards.js';

/** How deep a renderer draws components (A2UIProtocol.maxNestingDepth). */
const A2UI_MAX_NESTING = 50;

const A2UI_MESSAGE_KINDS = [
  'createSurface',
  'updateComponents',
  'updateDataModel',
  'deleteSurface',
  'callRendererFunction',
  'agentFunctionResponse',
];

type Components = Map<string, Record<string, unknown>>;

/**
 * What is wrong with the A2UI messages of an example for a renderer with catalog, as
 * stream-chat-swift's A2UIProgram finds it: messages it can't read, components it doesn't have,
 * and references that lead nowhere. An example teaches the model, so it has to render as written.
 */
export function checkA2UIProgram(
  text: string,
  catalog: ReadonlyMap<string, A2UISchema>,
): string[] {
  const problems: string[] = [];
  const surfaces = new Map<string, Components>();
  const order: string[] = [];
  for (const raw of a2uiMessages(text)) {
    let message: unknown;
    try {
      message = JSON.parse(raw);
    } catch {
      problems.push(`this isn't JSON: ${truncate(raw, 80)}`);
      continue;
    }
    const read = a2uiMessageOf(message as Record<string, unknown>);
    if (typeof read === 'string') {
      problems.push(read);
      continue;
    }
    const { kind, body } = read;
    const surfaceId = typeof body.surfaceId === 'string' ? body.surfaceId : '';
    switch (kind) {
      case 'createSurface': {
        const { components, problems: more } = a2uiComponentsOf(
          body,
          surfaceId,
        );
        problems.push(...more);
        if (
          typeof body.catalogId === 'string' &&
          body.catalogId !== A2UI_CATALOG_ID
        ) {
          problems.push(
            `surface ${surfaceId} names the catalog ${body.catalogId}, not ${A2UI_CATALOG_ID}`,
          );
        }
        surfaces.set(surfaceId, components);
        order.push(surfaceId);
        break;
      }
      case 'updateComponents': {
        const existing = surfaces.get(surfaceId);
        if (!existing) {
          problems.push(
            `surface ${surfaceId} gets components before it is created`,
          );
          continue;
        }
        const { components, problems: more } = a2uiComponentsOf(
          body,
          surfaceId,
        );
        problems.push(...more);
        components.forEach((component, id) => existing.set(id, component));
        break;
      }
      case 'updateDataModel':
        if (!surfaces.has(surfaceId)) {
          problems.push(`surface ${surfaceId} gets data before it is created`);
        }
        break;
      case 'deleteSurface':
        break;
      default:
        problems.push("a reply's UI calls no functions");
    }
  }
  if (order.length === 0) {
    problems.push('nothing renders: there is no createSurface');
  }
  for (const surfaceId of order) {
    problems.push(
      ...a2uiSurfaceProblems(surfaces.get(surfaceId)!, surfaceId, catalog),
    );
  }
  return problems;
}

/** The JSON objects in text, as the renderer reads a reply's block. */
export function a2uiMessages(text: string): string[] {
  const messages: string[] = [];
  let depth = 0;
  let start = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (c === '\\') {
        escaped = true;
      } else if (c === '"') {
        inString = false;
      }
      continue;
    }
    if (c === '"') {
      inString = depth > 0;
    } else if (c === '{') {
      if (depth === 0) {
        start = i;
      }
      depth++;
    } else if (c === '}' && depth > 0) {
      depth--;
      if (depth === 0) {
        messages.push(text.slice(start, i + 1));
      }
    }
  }
  return messages;
}

function a2uiMessageOf(
  message: Record<string, unknown>,
): { kind: string; body: Record<string, unknown> } | string {
  const exactlyOne = `a message has exactly one of ${A2UI_MESSAGE_KINDS.join(', ')}`;
  if (message.version !== '1.0') {
    return 'a message needs "version": "1.0"';
  }
  let kind = '';
  for (const key of Object.keys(message)) {
    if (key === 'version') {
      continue;
    }
    if (!A2UI_MESSAGE_KINDS.includes(key) || kind !== '') {
      return exactlyOne;
    }
    kind = key;
  }
  if (kind === '') {
    return exactlyOne;
  }
  const body = message[kind];
  if (!isRecord(body)) {
    return `${kind} is an object`;
  }
  const surfaceId = typeof body.surfaceId === 'string' ? body.surfaceId : '';
  if (
    surfaceId === '' &&
    kind !== 'callRendererFunction' &&
    kind !== 'agentFunctionResponse'
  ) {
    return `${kind} needs a surfaceId`;
  }
  return { kind, body };
}

/** A message's components by id, and the problems with them. */
function a2uiComponentsOf(
  body: Record<string, unknown>,
  surfaceId: string,
): { components: Components; problems: string[] } {
  const listed = Array.isArray(body.components) ? body.components : [];
  const components: Components = new Map();
  const problems: string[] = [];
  const repeated: string[] = [];
  for (const item of listed) {
    const component = isRecord(item) ? item : {};
    const id = typeof component.id === 'string' ? component.id : '';
    if (id === '' || typeof component.component !== 'string') {
      problems.push(
        `surface ${surfaceId} has a component without an id and a component type`,
      );
      continue;
    }
    if (components.has(id) && !repeated.includes(id)) {
      repeated.push(id);
    }
    components.set(id, component);
  }
  for (const id of repeated) {
    problems.push(
      `surface ${surfaceId} defines ${id} more than once in one message`,
    );
  }
  return { components, problems };
}

function a2uiSurfaceProblems(
  components: Components,
  surfaceId: string,
  catalog: ReadonlyMap<string, A2UISchema>,
): string[] {
  const problems: string[] = [];
  const references = new Map<string, string[]>();
  for (const id of [...components.keys()].sort()) {
    const component = components.get(id)!;
    const kind = component.component as string;
    if (!A2UI_IDENTIFIER.test(id)) {
      problems.push(
        `${id} isn't an identifier: use letters, digits and _, not starting with a digit`,
      );
    }
    const schema = catalog.get(kind);
    if (!schema) {
      problems.push(`${id} is a ${kind}, which the catalog doesn't have`);
      continue;
    }
    const properties = (
      isRecord(schema.properties) ? schema.properties : {}
    ) as Record<string, Record<string, unknown>>;
    const required = Array.isArray(schema.required)
      ? (schema.required as string[])
      : [];
    for (const name of required) {
      if (!Object.hasOwn(component, name) && name !== 'component') {
        problems.push(`${id} is a ${kind} without its ${name}`);
      }
    }
    for (const key of Object.keys(component).sort()) {
      if (['id', 'component', 'catalogId', 'checks', 'weight'].includes(key)) {
        continue;
      }
      if (!Object.hasOwn(properties, key)) {
        problems.push(`${id} is a ${kind}, which has no ${key}`);
      }
    }
    const held: string[] = [];
    for (const key of Object.keys(properties).sort()) {
      held.push(...a2uiReferences(component[key], properties[key]!));
    }
    references.set(id, held);
  }
  for (const id of [...references.keys()].sort()) {
    for (const child of references.get(id)!) {
      if (!components.has(child)) {
        problems.push(`${id} holds ${child}, which is not defined`);
      }
    }
  }
  if (!components.has('root')) {
    problems.push(`surface ${surfaceId} has no component with the id root`);
    return problems;
  }
  const reached = new Set<string>();
  const next = ['root'];
  while (next.length > 0) {
    const id = next.pop()!;
    if (reached.has(id)) {
      continue;
    }
    reached.add(id);
    next.push(...(references.get(id) ?? []));
  }
  for (const id of [...components.keys()].sort()) {
    if (!reached.has(id)) {
      problems.push(`${id} is defined but nothing holds it`);
    }
  }
  problems.push(...a2uiNestingProblems(references, surfaceId));
  return problems;
}

/**
 * The ids of the components value holds, by what schema says it is: a ComponentId, a ChildList of
 * ids or a template, or an array or object of them.
 */
function a2uiReferences(
  value: unknown,
  schema: Record<string, unknown>,
): string[] {
  if (typeof schema.$ref === 'string') {
    if (schema.$ref.endsWith('/ComponentId')) {
      return typeof value === 'string' ? [value] : [];
    }
    if (schema.$ref.endsWith('/ChildList')) {
      if (Array.isArray(value)) {
        return value.every((item) => typeof item === 'string')
          ? (value as string[])
          : [];
      }
      if (isRecord(value) && typeof value.componentId === 'string') {
        return [value.componentId];
      }
      return [];
    }
  }
  if (isRecord(schema.items) && Array.isArray(value)) {
    const items = schema.items;
    return value.flatMap((item) => a2uiReferences(item, items));
  }
  if (isRecord(schema.properties) && isRecord(value)) {
    const properties = schema.properties;
    return Object.keys(properties)
      .sort()
      .flatMap((key) => {
        const property = properties[key];
        return isRecord(property) ? a2uiReferences(value[key], property) : [];
      });
  }
  return [];
}

/** A component that holds itself, which never finishes rendering, and a tree deeper than a renderer draws. */
function a2uiNestingProblems(
  references: ReadonlyMap<string, string[]>,
  surfaceId: string,
): string[] {
  const problems: string[] = [];
  const depths = new Map<string, number>();
  const visiting = new Set<string>();
  let reportedCycle = false;
  const depth = (id: string): number => {
    const known = depths.get(id);
    if (known !== undefined) {
      return known;
    }
    if (visiting.has(id)) {
      if (!reportedCycle) {
        problems.push(
          `${id} holds itself through its children, so it never finishes rendering`,
        );
        reportedCycle = true;
      }
      return 0;
    }
    visiting.add(id);
    let deepest = 0;
    for (const child of references.get(id) ?? []) {
      if (references.has(child)) {
        deepest = Math.max(deepest, depth(child));
      }
    }
    visiting.delete(id);
    depths.set(id, deepest + 1);
    return deepest + 1;
  };
  if (references.has('root') && depth('root') > A2UI_MAX_NESTING) {
    problems.push(
      `surface ${surfaceId} nests components deeper than ${A2UI_MAX_NESTING} levels`,
    );
  }
  for (const id of [...references.keys()].sort()) {
    depth(id);
  }
  return problems;
}

function truncate(text: string, limit: number): string {
  const chars = Array.from(text);
  return chars.length <= limit ? text : chars.slice(0, limit).join('');
}
