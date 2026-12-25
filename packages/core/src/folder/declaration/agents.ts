import type { Schemas } from '../../client/client.js';
import { ConfigurationError } from '../../errors/index.js';
import { writtenTree } from '../yaml/block.js';
import {
  type Leaf,
  refuseUnknown,
  text,
  type Tree,
  whole,
} from '../yaml/tree.js';

const AGENT_KEYS = new Set([
  'config',
  'instructions',
  'tool',
  'description',
  'llm',
  'tools',
  'timeout_ms',
  'max_tool_rounds',
  'max_cost_micros',
]);

/**
 * Reads `agents:`, the subagents this one may hand work to, each offered to its model as a tool:
 * another text agent of the app (`config`), or one written here (`instructions`), which works
 * with the tools of this agent that `tools` names, and none without it:
 *
 * ```yaml
 * agents:
 *   - config: billing
 *     tool: ask_billing
 *     description: Answers questions about invoices and refunds.
 *     timeout_ms: 60000
 *     max_tool_rounds: 4
 *     max_cost_micros: 500000
 *   - tool: ask_docs
 *     description: Finds what the docs say about one question.
 *     instructions: Answer from the docs only, and name the page.
 *     llm: llm-fast
 *     tools: [search_docs]
 * ```
 *
 * The keys are the router's own. Whether a value is in range, a tool name is well formed, a
 * setting goes with a `config`, or the agent named exists and may be handed work is the router's
 * to say, on every sync.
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
  return declared.map((item) => agentOf(item, where));
}

function agentOf(item: Tree<Leaf>, where: string): Schemas['ChildAgent'] {
  const unnamed = new ConfigurationError(
    `${where}: agents: each one is a mapping with a tool, and a config or instructions`,
  );
  if (!(item instanceof Map)) {
    throw unnamed;
  }
  refuseUnknown(item.keys(), AGENT_KEYS, 'agents', where);
  const said = (key: string) => text(item.get(key), `agents.${key}`, where);
  const number = (key: string) => {
    const written = said(key);
    return written === undefined
      ? {}
      : { [key]: whole(written, `agents.${key}`, where) };
  };

  const tool = said('tool');
  const config = said('config');
  const instructions = said('instructions');
  if (!tool || (!config && !instructions)) {
    throw unnamed;
  }
  if (config && instructions) {
    throw new ConfigurationError(
      `${where}: agents: ${JSON.stringify(tool)} has a config or instructions, not both`,
    );
  }
  const description = said('description');
  const llm = said('llm');
  const tools = toolsOf(item.get('tools'), where);
  return {
    ...(config ? { config } : {}),
    ...(instructions ? { instructions } : {}),
    tool,
    ...(description ? { description } : {}),
    ...(llm ? { llm } : {}),
    ...(tools ? { tools } : {}),
    ...number('timeout_ms'),
    ...number('max_tool_rounds'),
    ...number('max_cost_micros'),
  };
}

/** The tools of this agent a subagent written here may call, or undefined when the key says nothing. */
function toolsOf(
  written: Tree<Leaf> | undefined,
  where: string,
): string[] | undefined {
  if (written === undefined || written === null) {
    return undefined;
  }
  if (!Array.isArray(written)) {
    throw new ConfigurationError(`${where}: agents.tools should be a list`);
  }
  return written.map((name) => text(name, 'agents.tools', where) ?? '');
}
