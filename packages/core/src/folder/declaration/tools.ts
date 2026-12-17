import type { Schemas } from '../../client/client.js';
import { ConfigurationError } from '../../errors/index.js';
import { blockTree, listed, listItem } from '../yaml/block.js';
import { flow } from '../yaml/flow.js';
import { scalar, typedScalar, uncomment } from '../yaml/scalars.js';
import {
  knownKeys,
  type Leaf,
  plain,
  text,
  type Tree,
  type Written,
} from '../yaml/tree.js';

const TOOL_GROUP_KEYS = [
  'name',
  'loading',
  'tools',
  'output_retention',
  'definitions',
];

const TOOL_DEFINITION_KEYS = [
  'name',
  'description',
  'parameters',
  'display_title',
  'approval',
];

const TOOL_APPROVAL_KEYS = [
  'title',
  'message',
  'reason_argument',
  'allow_title',
  'decline_title',
];

const TOOL_LOADINGS = ['full', 'summary', 'deferred'];

/**
 * Reads `tools:`, the groups of functions this process registers, as the Go SDK reads it. It is
 * undefined when the key is missing, which keeps the stored groups; `tools: []` removes them.
 * A function no group names is never offered.
 */
export function toolGroups(
  lines: string[],
  inline: string,
  where: string,
): Schemas['ToolGroup'][] | undefined {
  // The mapping tools was before groups is refused with where each of its settings went.
  const shape = (): ConfigurationError =>
    new ConfigurationError(
      `${where}: tools is a list of groups, each with a name and its tools, such as ` +
        '- {name: booking, loading: full, tools: [lookup_booking]}; progressive: true is now ' +
        'loading: summary, and output_retention moves onto each group and connector',
    );
  if (inline) {
    const read =
      scalar(inline) === undefined ? undefined : flow(inline, 'tools', where);
    if (read === undefined) {
      return undefined;
    }
    if (!Array.isArray(read)) {
      throw shape();
    }
    const typed = flow(inline, 'tools', where, typedScalar);
    return read.map((item, index) =>
      toolGroupOf(
        item,
        where,
        definitionsIn(Array.isArray(typed) ? typed[index] : undefined),
      ),
    );
  }
  const written = lines
    .map((line) => uncomment(line).trim())
    .filter((line) => line && !line.startsWith('#'));
  if (written.length === 0) {
    return undefined;
  }
  if (!(written[0] as string).startsWith('-')) {
    throw shape();
  }
  return listed(lines, 'tools', 'tool group', where).map(({ alias, keys }) => {
    if (alias !== undefined) {
      if (!alias.startsWith('{')) {
        return toolGroupOf(scalar(alias), where);
      }
      return toolGroupOf(
        flow(alias, 'tools', where),
        where,
        definitionsIn(flow(alias, 'tools', where, typedScalar)),
      );
    }
    const definitions = keys.get('definitions');
    const others = new Map(
      [...keys]
        .filter(([key]) => key !== 'definitions')
        .map(([key, value]) => [key, writtenTree(value, where)]),
    );
    return toolGroupOf(
      others,
      where,
      definitions && typedTree(definitions, 'definitions', where),
    );
  });
}

/** The definitions of a group written in flow style, read with their scalars typed. */
function definitionsIn(group: Tree<Leaf> | undefined): Tree<Leaf> | undefined {
  return group instanceof Map ? group.get('definitions') : undefined;
}

/** Reads the lines under one item as a tree, with scalars typed as YAML types them. */
function typedTree(
  { inline, nested, lines }: Written,
  key: string,
  where: string,
): Tree<Leaf> {
  const said = uncomment(inline).trim();
  if (said.startsWith('[') || said.startsWith('{')) {
    return flow([said, ...nested].join(' '), key, where, typedScalar);
  }
  if (said) {
    return typedScalar(said, key, where);
  }
  return nested.length > 0 ? blockTree(lines, key, where) : null;
}

/** What a key of an item written as a block says, as `flow` would read it written inline. */
function writtenTree({ inline, nested }: Written, where: string): Tree {
  const said = uncomment(inline).trim();
  if (said.startsWith('[') || said.startsWith('{')) {
    // A flow list or mapping may carry on over the lines indented under it.
    return flow([said, ...nested].join(' '), 'tools', where);
  }
  if (nested.length > 0) {
    // A block list under the key. Anything else under it is a mapping, which no key here takes.
    return nested.every((line) => line.startsWith('-'))
      ? nested.map((line) => listItem(line, 'tools', where))
      : new Map<string, Tree>();
  }
  return scalar(said);
}

/** One tool group, refused with the reason Go gives when it would have to be guessed at. */
function toolGroupOf(
  item: Tree,
  where: string,
  definitions?: Tree<Leaf>,
): Schemas['ToolGroup'] {
  if (!(item instanceof Map)) {
    throw new ConfigurationError(
      `${where}: a tool group is a mapping with a name and its tools`,
    );
  }
  knownKeys(item, TOOL_GROUP_KEYS, 'a tool group', where);
  const one = (key: string): string | undefined => {
    const value = item.get(key);
    if (value !== undefined && typeof value !== 'string') {
      throw new ConfigurationError(
        `${where}: a tool group's ${key} is one value, not a list`,
      );
    }
    return value;
  };

  const name = one('name');
  if (!name) {
    throw new ConfigurationError(`${where}: a tool group needs a name`);
  }
  const listedTools = item.get('tools');
  if (
    listedTools !== undefined &&
    (!Array.isArray(listedTools) ||
      listedTools.some(
        (tool) => tool !== undefined && typeof tool !== 'string',
      ))
  ) {
    throw new ConfigurationError(
      `${where}: tool group ${JSON.stringify(name)}: tools should be a list`,
    );
  }
  const tools = (listedTools ?? []).filter(
    (tool): tool is string => typeof tool === 'string' && tool !== '',
  );
  if (tools.length === 0) {
    throw new ConfigurationError(
      `${where}: tool group ${JSON.stringify(name)} names no tools`,
    );
  }
  const loading = one('loading');
  if (loading !== undefined && !TOOL_LOADINGS.includes(loading)) {
    throw new ConfigurationError(
      `${where}: tool group ${JSON.stringify(name)}: loading is ${TOOL_LOADINGS.join(', ')}, not ${JSON.stringify(loading)}`,
    );
  }
  const retention = one('output_retention');
  const defined = toolDefinitions(definitions, where);
  return {
    name,
    ...(loading ? { loading: loading as Schemas['ToolLoading'] } : {}),
    tools,
    ...(retention ? { output_retention: retention } : {}),
    ...(defined.length > 0 ? { definitions: defined } : {}),
  };
}

/** Checks a group's definitions with the same rules as the Go reader. */
function toolDefinitions(
  declared: Tree<Leaf> | undefined,
  where: string,
): Schemas['ToolDefinition'][] {
  if (declared === undefined || declared === null) {
    return [];
  }
  if (!Array.isArray(declared)) {
    throw new ConfigurationError(
      `${where}: definitions must be a list, one mapping for each function`,
    );
  }
  return declared.map((item) => {
    if (!(item instanceof Map)) {
      throw new ConfigurationError(
        `${where}: a tool definition is a mapping with a name and a description`,
      );
    }
    knownKeys(item, TOOL_DEFINITION_KEYS, 'a tool definition', where);
    const name = text(item.get('name'), 'name', where);
    if (!name) {
      throw new ConfigurationError(`${where}: a tool definition needs a name`);
    }
    const parameters = item.get('parameters');
    if (
      parameters !== undefined &&
      parameters !== null &&
      !(parameters instanceof Map)
    ) {
      throw new ConfigurationError(
        `${where}: parameters must be a JSON Schema object, such as {type: object}`,
      );
    }
    const approval = item.get('approval');
    if (
      approval !== undefined &&
      approval !== null &&
      !(approval instanceof Map)
    ) {
      throw new ConfigurationError(
        `${where}: approval must be a mapping with a title`,
      );
    }
    const title = text(item.get('display_title'), 'display_title', where);
    return {
      name,
      description: text(item.get('description'), 'description', where) ?? '',
      ...(parameters instanceof Map
        ? { parameters: plain(parameters) as Record<string, unknown> }
        : {}),
      ...(title !== undefined ? { display_title: title } : {}),
      ...(approval instanceof Map
        ? { approval: toolApproval(approval, where) }
        : {}),
    };
  });
}

function toolApproval(
  approval: Map<string, Tree<Leaf>>,
  where: string,
): Schemas['SessionToolApproval'] {
  knownKeys(approval, TOOL_APPROVAL_KEYS, 'an approval', where);
  const read: Record<string, string> = {};
  for (const key of TOOL_APPROVAL_KEYS) {
    const value = text(approval.get(key), key, where);
    if (value !== undefined) {
      read[key] = value;
    }
  }
  return { title: read['title'] ?? '', ...read };
}
