import type { ConnectorDeclaration } from '../../agent/types.js';
import { ConfigurationError } from '../../errors/index.js';
import { listed, listItem } from '../yaml/block.js';
import { flowList } from '../yaml/flow.js';
import { scalar } from '../yaml/scalars.js';
import { knownKeys } from '../yaml/tree.js';

const CONNECTOR_KEYS = new Set([
  'name',
  'connector',
  'tools',
  'connection',
  'required',
  'sandbox',
  'require_approval',
]);

/**
 * Reads `connectors:`, each the alias alone or a mapping:
 *
 * ```yaml
 * connectors:
 *   - linear
 *   - name: issues
 *     connector: linear
 *     tools: [ListIssues, SearchEntities]
 *     connection: work
 *     required: true
 *   - name: notion
 *     connection: user
 *   - name: code
 *     connector: github
 *     sandbox: true
 *     require_approval: [create_*]
 * ```
 */
export function connectors(
  lines: string[],
  inline: string,
  where: string,
): ConnectorDeclaration[] {
  if (inline) {
    if (/^\[\s*\]$/.test(inline)) {
      return [];
    }
    return flowList(inline, 'connectors', where).map((name) =>
      connectorOf(new Map(), name, where),
    );
  }
  return listed(lines, 'connectors', 'connector', where).map((item) =>
    connectorOf(item.keys, item.alias, where),
  );
}

function connectorOf(
  keys: Map<string, { inline: string; nested: string[] }>,
  alias: string | undefined,
  where: string,
): ConnectorDeclaration {
  knownKeys(keys, [...CONNECTOR_KEYS], 'a connector', where);
  const one = (key: string): string | undefined => {
    const written = keys.get(key);
    if (written?.nested.length) {
      throw new ConfigurationError(
        `${where}: a connector's ${key} is one value, not a list`,
      );
    }
    return written ? scalar(written.inline) : undefined;
  };

  const name = alias === undefined ? one('name') : scalar(alias);
  if (!name) {
    throw new ConfigurationError(`${where}: a connector needs a name`);
  }
  const declared: ConnectorDeclaration = { name };
  const connector = one('connector');
  if (connector) {
    declared.connector = connector;
  }

  const tools = keys.get('tools');
  if (
    tools &&
    (tools.nested.length > 0 || scalar(tools.inline) !== undefined)
  ) {
    const listedTools = tools.nested.length
      ? tools.nested.map((item) => listItem(item, 'tools', where))
      : flowList(tools.inline, 'tools', where);
    declared.tools = listedTools.filter((item) => item);
    if (declared.tools.length === 0) {
      throw new ConfigurationError(
        `${where}: connector ${JSON.stringify(name)}: tools: [] grants nothing; leave tools out for every tool`,
      );
    }
  }

  const connection = one('connection');
  if (connection !== undefined) {
    if (!connection) {
      throw new ConfigurationError(
        `${where}: connector ${JSON.stringify(name)}: connection must be user, or an app connection's id or label`,
      );
    }
    declared.connection = connection;
  }

  const required = one('required');
  if (required !== undefined) {
    if (required !== 'true' && required !== 'false') {
      throw new ConfigurationError(
        `${where}: connector ${JSON.stringify(name)}: required must be true or false`,
      );
    }
    declared.required = required === 'true';
  }

  const sandbox = one('sandbox');
  if (sandbox !== undefined && sandbox !== 'true' && sandbox !== 'false') {
    throw new ConfigurationError(
      `${where}: connector ${JSON.stringify(name)}: sandbox must be true or false`,
    );
  }
  if (sandbox === 'true') {
    declared.sandbox = true;
  }

  const approval = keys.get('require_approval');
  if (
    approval &&
    (approval.nested.length > 0 || scalar(approval.inline) !== undefined)
  ) {
    const listedApprovals = approval.nested.length
      ? approval.nested.map((item) => listItem(item, 'require_approval', where))
      : flowList(approval.inline, 'require_approval', where);
    declared.requireApproval = listedApprovals.filter((item) => item);
  }
  return declared;
}
