import type { Schemas } from '../../client/client.js';
import { ConfigurationError } from '../../errors/index.js';
import { writtenTree } from '../yaml/block.js';
import { refuseUnknown, text } from '../yaml/tree.js';

const CHAT_CHANNEL_KEYS = new Set(['type', 'answer']);

/**
 * Reads `chat_channels:`, the Stream Chat channel types the agent answers in besides its own:
 *
 * ```yaml
 * chat_channels:
 *   - type: callouts
 *     answer: mentioned
 * ```
 *
 * Undefined when the key says nothing, which leaves the stored list; `[]` is sent, and empties it.
 */
export function chatChannels(
  lines: string[],
  inline: string,
  where: string,
): Schemas['AgentChatChannel'][] | undefined {
  const declared = writtenTree(lines, inline, 'chat_channels', where);
  if (declared === undefined) {
    return undefined;
  }
  if (!Array.isArray(declared)) {
    throw new ConfigurationError(`${where}: chat_channels should be a list`);
  }
  return declared.map((item) => {
    const untyped = new ConfigurationError(
      `${where}: chat_channels: each one is a mapping with a type and, optionally, an answer`,
    );
    if (!(item instanceof Map)) {
      throw untyped;
    }
    refuseUnknown(item.keys(), CHAT_CHANNEL_KEYS, 'chat_channels', where);
    const type = text(item.get('type'), 'chat_channels.type', where);
    if (!type) {
      throw untyped;
    }
    const answer = text(item.get('answer'), 'chat_channels.answer', where);
    return {
      type,
      ...(answer ? { answer: answer as Schemas['ChatChannelAnswer'] } : {}),
    };
  });
}
