import type { Schemas } from '../../client/client.js';
import { ConfigurationError } from '../../errors/index.js';
import { flow } from '../yaml/flow.js';
import { scalar, uncomment } from '../yaml/scalars.js';
import { refuseUnknown, type Tree, whole } from '../yaml/tree.js';

const FLOOR_CONTROL_KEYS = new Set(['model', 'max_wait_ms']);

/**
 * Reads `floor_control:`, the model that controls the agent's floor and how long a caller may
 * wait once they stop, as a block or on one line:
 *
 * ```yaml
 * floor_control:
 *   model: stream/chorus-asr
 *   max_wait_ms: 800
 * floor_control: {model: stream/chorus-asr}
 * ```
 *
 * Undefined when the key says nothing, which leaves the stored choice; `{}` is the default
 * flow controller again. Each key is sent as written: which models there are, and whether a
 * wait needs one, is the router's to say, and it refuses stream/chorus-asr when it has no
 * chorus-asr server.
 */
export function floorControl(
  lines: string[],
  inline: string,
  where: string,
): Schemas['FloorControl'] | undefined {
  const notMapping = (): ConfigurationError =>
    new ConfigurationError(
      `${where}: floor_control is a mapping of model and, optionally, max_wait_ms`,
    );
  let declared: Tree;
  if (scalar(inline) !== undefined) {
    if (lines.some((line) => !line.trim().startsWith('#'))) {
      throw notMapping();
    }
    declared = flow(inline, 'floor_control', where);
  } else {
    declared = floorControlBlock(lines, where);
  }
  if (declared === undefined) {
    return undefined;
  }
  if (!(declared instanceof Map)) {
    throw notMapping();
  }
  refuseUnknown(declared.keys(), FLOOR_CONTROL_KEYS, 'floor_control', where);
  const read: {
    -readonly [
      key in keyof Schemas['FloorControl']
    ]: Schemas['FloorControl'][key];
  } = {};
  const model = declared.get('model');
  if (model !== undefined) {
    if (typeof model !== 'string') {
      throw new ConfigurationError(
        `${where}: floor_control.model must be a string`,
      );
    }
    read.model = model;
  }
  const wait = declared.get('max_wait_ms');
  if (wait !== undefined) {
    read.max_wait_ms = whole(wait, 'floor_control.max_wait_ms', where);
  }
  return read;
}

/** The block under `floor_control:`, each key's value read as written. */
function floorControlBlock(
  lines: string[],
  where: string,
): Map<string, Tree> | undefined {
  const declared = new Map<string, Tree>();
  let keyColumn = -1;
  let last: string | undefined;
  for (const line of lines) {
    const trimmed = uncomment(line).trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const column = line.length - line.trimStart().length;
    if (keyColumn < 0) {
      if (trimmed.startsWith('-')) {
        throw new ConfigurationError(
          `${where}: floor_control is a mapping of model and, optionally, max_wait_ms`,
        );
      }
      keyColumn = column;
    }
    // A list or a mapping under model or max_wait_ms is not the one value either one is.
    if (last !== undefined && (column > keyColumn || trimmed.startsWith('-'))) {
      throw new ConfigurationError(
        `${where}: floor_control.${last} is one value, not a list or a mapping`,
      );
    }
    const entry = /^([A-Za-z_][\w-]*):(?:\s+(.*))?$/.exec(trimmed);
    if (column !== keyColumn || !entry) {
      throw new ConfigurationError(
        `${where}: ${JSON.stringify(trimmed)} belongs to no floor_control setting`,
      );
    }
    last = entry[1] as string;
    refuseUnknown([last], FLOOR_CONTROL_KEYS, 'floor_control', where);
    declared.set(
      last,
      flow((entry[2] ?? '').trim(), `floor_control.${last}`, where),
    );
  }
  return keyColumn < 0 ? undefined : declared;
}
