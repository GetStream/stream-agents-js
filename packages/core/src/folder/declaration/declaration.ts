import type { Declaration } from '../../agent/types.js';
import type { Schemas } from '../../client/client.js';
import { ConfigurationError } from '../../errors/index.js';
import { AGENT_FILE } from '../constants.js';
import { agents } from './agents.js';
import { calls } from './calls.js';
import { channels } from './channels.js';
import { chatChannels } from './chat-channels.js';
import { connectors } from './connectors.js';
import { floorControl } from './floor-control.js';
import { limits } from './limits.js';
import { sandboxOptions } from './sandbox.js';
import { scheduling } from './scheduling.js';
import { toolGroups } from './tools.js';
import { parseUIDeclaration } from './ui.js';
import { listItem, mapping } from '../yaml/block.js';
import { flowList } from '../yaml/flow.js';
import { scalar, typedScalar, uncomment } from '../yaml/scalars.js';
import { assign } from '../yaml/tree.js';

const SCALARS = new Set([
  'name',
  'description',
  'mode',
  'region',
  'stt',
  'tts',
  'sts',
  'voice',
  'llm',
  'harness',
  'role',
  'subagent',
  'search',
  'image',
  'sandbox',
  'prompt_cache_ttl',
]);

const LISTS = new Set(['keyterms']);

// What each key connectors replaced is refused with, since a file that names one is asking
// for tools it would no longer get.
const REPLACED = new Map([
  [
    'plugins',
    'plugins were replaced by connectors, so name the provider under connectors',
  ],
  [
    'mcp_servers',
    'a server named by URL is now a custom connector, so create one for its URL and name it under connectors',
  ],
]);

/**
 * Reads agent.yaml: what the agent is called, and what it runs on.
 *
 * ```yaml
 * name: receptionist
 * llm: openai/gpt-5.6
 * harness: default
 * keyterms: [Vision Agents, Stream]
 * tags:
 *   team: support
 * video:
 *   source: camera
 *   max_frames: 2
 * dispatch:
 *   text: enabled
 * greeting:
 *   text: Hello, how can I help?
 *   mode: exact
 * floor_control:
 *   model: stream/chorus-asr
 *   max_wait_ms: 800
 * limits:
 *   max-duration: 30m
 * calls:
 *   end_call:
 *     enabled: true
 * ```
 *
 * Parsed by hand for the same reason urls.yaml is: the declaration is flat but for one list
 * and five small mappings, and a YAML library would land in every browser bundle. A key
 * nobody knows is refused rather than dropped, since a misspelled `llm` that goes quietly is
 * a config running on a model the file does not name.
 */
export function parseDeclaration(
  content: string,
  where = AGENT_FILE,
): Declaration {
  const declared: Declaration = {};
  const lines = content.split('\n');

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] as string;
    if (!line.trim() || line.trim().startsWith('#')) {
      continue;
    }
    if (/^\s/.test(line)) {
      throw new ConfigurationError(
        `${where}: ${JSON.stringify(line.trim())} belongs to no key`,
      );
    }
    const entry = /^([A-Za-z_][\w-]*):(?:\s+(.*))?$/.exec(line.trimEnd());
    if (!entry) {
      throw new ConfigurationError(
        `${where}: ${JSON.stringify(line)} is not a key and a value`,
      );
    }
    const key = entry[1] as string;
    const inline = uncomment(entry[2] ?? '').trim();

    // Lines indented under a key with nothing after it belong to that key as its list or mapping.
    // A blank line inside them is kept, since people leave blank lines between the items of a long list.
    const indented: string[] = [];
    for (
      let next = index + 1;
      next < lines.length && /^(\s+\S|\s*$)/.test(lines[next] as string);
      next++
    ) {
      if (uncomment(lines[next] as string).trim()) {
        for (let kept = index + 1; kept <= next; kept++) {
          indented.push(lines[kept] as string);
        }
        index = next;
      }
    }
    const nested = indented.map((one) => one.trim()).filter((one) => one);

    if (SCALARS.has(key)) {
      if (nested.length > 0 || inline.startsWith('[')) {
        throw new ConfigurationError(
          `${where}: ${key} is one value, not a list`,
        );
      }
      const value = scalar(inline);
      // An empty sts or image is sent, since that is how a file turns either off.
      if (value !== undefined && (value || key === 'sts' || key === 'image')) {
        assign(declared, key, value, where);
      }
    } else if (LISTS.has(key)) {
      const items = inline
        ? flowList(inline, key, where)
        : nested.map((item) => listItem(item, key, where));
      const named = items.filter((item) => item);
      if (named.length > 0) {
        declared[key as 'keyterms'] = named;
      }
    } else if (REPLACED.has(key)) {
      // An empty or null key declares nothing, and nothing was ever sent for it.
      const isListed =
        scalar(inline) !== undefined && !/^\[\s*\]$/.test(inline);
      if (isListed || nested.some((one) => !one.startsWith('#'))) {
        throw new ConfigurationError(
          `${where}: ${key} is no longer read: ${REPLACED.get(key)}`,
        );
      }
    } else if (key === 'tags') {
      declared.tags = mapping(nested, inline, key, where);
    } else if (key === 'video') {
      declared.video = video(mapping(nested, inline, key, where), where);
    } else if (key === 'dispatch') {
      declared.dispatch = dispatch(mapping(nested, inline, key, where), where);
    } else if (key === 'greeting') {
      // Its text alone, `greeting: Hello`, or a mapping of text and mode.
      if (inline.startsWith('[') || inline.startsWith('{')) {
        throw new ConfigurationError(
          `${where}: greeting is its text, or a mapping of text and mode`,
        );
      }
      const scalarText = nested.length === 0 ? scalar(inline) : undefined;
      declared.greeting = greeting(
        scalarText !== undefined
          ? { text: scalarText }
          : mapping(nested, inline, key, where),
        where,
      );
    } else if (key === 'connectors') {
      declared.connectors = connectors(indented, inline, where);
    } else if (key === 'tools') {
      const groups = toolGroups(indented, inline, where);
      if (groups) {
        declared.tools = groups;
      }
    } else if (key === 'channels') {
      const channelLines = channels(indented, inline, where);
      if (channelLines) {
        declared.channels = channelLines;
      }
    } else if (key === 'chat_channels') {
      const types = chatChannels(indented, inline, where);
      if (types) {
        declared.chatChannels = types;
      }
    } else if (key === 'agents') {
      const children = agents(indented, inline, where);
      if (children) {
        declared.agents = children;
      }
    } else if (key === 'calls') {
      const tools = calls(indented, inline, where);
      if (tools) {
        declared.calls = tools;
      }
    } else if (key === 'scheduling') {
      declared.scheduling = scheduling(
        mapping(nested, inline, key, where),
        where,
      );
    } else if (key === 'moderation') {
      if (nested.length > 0) {
        throw new ConfigurationError(
          `${where}: moderation must be true or false`,
        );
      }
      const value = typedScalar(inline, key, where);
      if (value !== null) {
        if (typeof value !== 'boolean') {
          throw new ConfigurationError(
            `${where}: moderation must be true or false`,
          );
        }
        declared.moderation = value;
      }
    } else if (key === 'limits') {
      const declaredLimits = limits(indented, inline, where);
      if (declaredLimits) {
        declared.limits = declaredLimits;
      }
    } else if (key === 'sandbox_options') {
      declared.sandboxOptions = sandboxOptions(indented, inline, where);
    } else if (key === 'floor_control') {
      const chosen = floorControl(indented, inline, where);
      if (chosen) {
        declared.floorControl = chosen;
      }
    } else if (key === 'ui') {
      const ui = parseUIDeclaration(indented, inline, where);
      if (ui) {
        declared.ui = ui;
      }
    } else {
      throw new ConfigurationError(
        `${where} declares ${JSON.stringify(key)}, which is not something an agent has`,
      );
    }
  }
  return declared;
}

function video(
  declared: Record<string, string>,
  where: string,
): Schemas['SessionVideo'] {
  for (const key of Object.keys(declared)) {
    if (key !== 'source' && key !== 'max_frames') {
      throw new ConfigurationError(
        `${where}: unknown video setting ${JSON.stringify(key)}`,
      );
    }
  }
  const frames =
    declared['max_frames'] === undefined ? 1 : Number(declared['max_frames']);
  if (!Number.isInteger(frames) || frames < 1 || frames > 8) {
    throw new ConfigurationError(
      `${where}: video.max_frames must be an integer from 1 to 8`,
    );
  }
  return {
    ...(declared['source'] ? { source: declared['source'] } : {}),
    max_frames: frames,
  };
}

/** Each setting is `enabled` or `disabled`, passed through for the router to check. */
function dispatch(
  declared: Record<string, string>,
  where: string,
): Schemas['AgentDispatch'] {
  for (const key of Object.keys(declared)) {
    if (key !== 'incoming_call' && key !== 'text') {
      throw new ConfigurationError(
        `${where}: unknown dispatch setting ${JSON.stringify(key)}`,
      );
    }
  }
  const incoming = declared['incoming_call'] as
    Schemas['DispatchSetting'] | '' | undefined;
  const textSetting = declared['text'] as
    Schemas['DispatchSetting'] | '' | undefined;
  return {
    ...(incoming ? { incoming_call: incoming } : {}),
    ...(textSetting ? { text: textSetting } : {}),
  };
}

/**
 * What the agent says as it joins: `text`, and a `mode` of `exact` or `variation`.
 *
 * One that names no mode is a variation, as Go's loader reads agent.yaml, so the same file
 * greets the same way whichever SDK syncs it. The API's own default, for a greeting built in
 * code, stays `exact`.
 */
function greeting(
  declared: Record<string, string>,
  where: string,
): Schemas['Greeting'] {
  for (const key of Object.keys(declared)) {
    if (key !== 'text' && key !== 'mode') {
      throw new ConfigurationError(
        `${where}: unknown greeting setting ${JSON.stringify(key)}`,
      );
    }
  }
  if (!declared['text']) {
    throw new ConfigurationError(`${where}: a greeting needs text`);
  }
  const mode = (declared['mode'] || 'variation') as Schemas['GreetingMode'];
  return { text: declared['text'], mode };
}
