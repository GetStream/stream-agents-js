import type { Schemas } from '../../client/client.js';
import { ConfigurationError } from '../../errors/index.js';
import { mapping } from '../yaml/block.js';
import { scalar, uncomment } from '../yaml/scalars.js';
import type { Written } from '../yaml/tree.js';

const CHANNEL_LINES = new Set(['whatsapp', 'sms', 'imessage']);

/**
 * Reads `channels:`, the lines the agent answers on outside Stream Chat:
 *
 * ```yaml
 * channels:
 *   whatsapp:
 *     number: "+15551234567"
 *   sms:
 *     number: "+15557654321"
 *   identity: link
 * ```
 *
 * Undefined when the key says nothing. A line without a number is left out, which is what
 * the sync sends.
 */
export function channels(
  lines: string[],
  inline: string,
  where: string,
): Schemas['AgentChannels'] | undefined {
  if (scalar(inline) !== undefined) {
    if (/^\{\s*\}$/.test(inline)) {
      return {};
    }
    throw new ConfigurationError(`${where}: channels should be a mapping`);
  }

  const keys = new Map<string, Written>();
  let keyColumn = -1;
  let value: Written | undefined;
  for (const line of lines) {
    const trimmed = uncomment(line).trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const column = line.length - line.trimStart().length;
    if (keyColumn < 0) {
      keyColumn = column;
    }
    if (column > keyColumn && value) {
      value.nested.push(trimmed);
      continue;
    }
    const entry = /^([A-Za-z_][\w-]*):(?:\s+(.*))?$/.exec(trimmed);
    if (column !== keyColumn || !entry) {
      throw new ConfigurationError(
        `${where}: ${JSON.stringify(trimmed)} belongs to no channel`,
      );
    }
    value = { inline: (entry[2] ?? '').trim(), nested: [], lines: [] };
    keys.set(entry[1] as string, value);
  }
  if (keyColumn < 0) {
    return undefined;
  }

  const declared: {
    -readonly [
      key in keyof Schemas['AgentChannels']
    ]: Schemas['AgentChannels'][key];
  } = {};
  for (const [key, written] of keys) {
    if (key === 'identity') {
      if (written.nested.length) {
        throw new ConfigurationError(
          `${where}: channels.identity is one value, not a list`,
        );
      }
      const identity = scalar(written.inline);
      if (identity) {
        declared.identity = identity as Schemas['ChannelIdentity'];
      }
      continue;
    }
    if (!CHANNEL_LINES.has(key)) {
      throw new ConfigurationError(
        `${where}: unknown channels setting ${JSON.stringify(key)}`,
      );
    }
    if (scalar(written.inline) !== undefined) {
      throw new ConfigurationError(
        `${where}: channels.${key} should be a mapping with a number`,
      );
    }
    const line = mapping(written.nested, '', `channels.${key}`, where);
    for (const setting of Object.keys(line)) {
      if (setting !== 'number') {
        throw new ConfigurationError(
          `${where}: unknown channels.${key} setting ${JSON.stringify(setting)}`,
        );
      }
    }
    if (line['number']) {
      declared[key as 'whatsapp' | 'sms' | 'imessage'] = {
        number: line['number'],
      };
    }
  }
  return declared;
}
