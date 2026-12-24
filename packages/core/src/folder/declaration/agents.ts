import type { Schemas } from '../../client/client.js';
import { ConfigurationError } from '../../errors/index.js';
import { writtenTree } from '../yaml/block.js';
import { refuseUnknown, text, whole } from '../yaml/tree.js';

const AGENT_KEYS = new Set([
  'config',
  'tool',
  'description',
  'timeout_ms',
  'max_tool_rounds',
]);

/**
 * Reads `agents:`, the app's other text agents this one may hand work to, each offered to its
 * model as a tool:
 *
 * ```yaml
 * agents:
 *   - config: billing
 *     tool: ask_billing
 *     description: Answers questions about invoices and refunds.
 *     timeout_ms: 60000
 *     max_tool_rounds: 4
 * ```
 *
 * The keys are the router's own. Whether a value is in range, a tool name is well formed, or
 * the agent named exists and may be handed work is the router's to say, on every sync.
 * Undefined when the key says nothing, which leaves the stored list; `[]` is sent, and removes it.
 */
export function agents(
  lines: string[],
  inline: string,
  where: string,
): Schemas['ChildAgent'][] | undefined {
  const declared = writtenTree(lines, inline, 'agents', where);
  if (declared === undefined) {
    return undefined;
  }
  if (!Array.isArray(declared)) {
    throw new ConfigurationError(`${where}: agents should be a list`);
  }
  return declared.map((item) => {
    const unnamed = new ConfigurationError(
      `${where}: agents: each one is a mapping with a config and a tool`,
    );
    if (!(item instanceof Map)) {
      throw unnamed;
    }
    refuseUnknown(item.keys(), AGENT_KEYS, 'agents', where);
    const config = text(item.get('config'), 'agents.config', where);
    const tool = text(item.get('tool'), 'agents.tool', where);
    if (!config || !tool) {
      throw unnamed;
    }
    const description = text(
      item.get('description'),
      'agents.description',
      where,
    );
    const timeout = text(item.get('timeout_ms'), 'agents.timeout_ms', where);
    const rounds = text(
      item.get('max_tool_rounds'),
      'agents.max_tool_rounds',
      where,
    );
    return {
      config,
      tool,
      ...(description ? { description } : {}),
      ...(timeout === undefined
        ? {}
        : { timeout_ms: whole(timeout, 'agents.timeout_ms', where) }),
      ...(rounds === undefined
        ? {}
        : {
            max_tool_rounds: whole(rounds, 'agents.max_tool_rounds', where),
          }),
    };
  });
}
