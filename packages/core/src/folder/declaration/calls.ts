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

type Mapping = ReadonlyMap<string, Tree<Leaf>>;

const CALL_KEYS = new Set(['end_call', 'press', 'keypad', 'transfer']);
const END_CALL_KEYS = new Set(['enabled', 'when']);
const PRESS_KEYS = new Set(['enabled']);
const KEYPAD_KEYS = new Set(['enabled', 'end_key', 'wait_ms']);
const TRANSFER_KEYS = new Set(['enabled', 'destinations', 'sip_destinations']);

const NOTHING: Mapping = new Map();

/**
 * Reads `calls:`, what the agent can do on a phone call:
 *
 * ```yaml
 * calls:
 *   end_call:
 *     enabled: true
 *     when: The caller has said goodbye.
 *   press:
 *     enabled: false
 *   keypad:
 *     enabled: true
 *     end_key: "#"
 *     wait_ms: 2000
 *   transfer:
 *     destinations:
 *       - name: billing
 *         number: "+15125550199"
 *         when: A question about a bill.
 *         warm: true
 *     sip_destinations:
 *       - name: support
 *         sip_uri: sips:queue@pbx.example.com
 * ```
 *
 * Undefined when the key says nothing, which leaves the stored settings. Otherwise it is whole:
 * the router keeps what it stored for a tool a request leaves out, so each one the file does not
 * name is sent at its default, `end_call` and `keypad` off and `press` and `transfer` on, and a
 * destination taken out of the file is taken off the agent. Whether a number, an address or a
 * wait is one it takes is the router's to say.
 */
export function calls(
  lines: string[],
  inline: string,
  where: string,
): Schemas['AgentCalls'] | undefined {
  const declared = writtenTree(lines, inline, 'calls', where);
  if (declared === undefined) {
    return undefined;
  }
  if (!(declared instanceof Map)) {
    throw new ConfigurationError(
      `${where}: calls is a mapping of end_call, press, keypad and transfer`,
    );
  }
  refuseUnknown(declared.keys(), CALL_KEYS, 'calls', where);

  const endCall = settings(declared, 'end_call', END_CALL_KEYS, where);
  const press = settings(declared, 'press', PRESS_KEYS, where);
  const keypad = settings(declared, 'keypad', KEYPAD_KEYS, where);
  const transfer = settings(declared, 'transfer', TRANSFER_KEYS, where);
  const when = text(endCall.get('when'), 'calls.end_call.when', where);
  const endKey = text(keypad.get('end_key'), 'calls.keypad.end_key', where);
  const wait = text(keypad.get('wait_ms'), 'calls.keypad.wait_ms', where);
  return {
    end_call: {
      enabled: flag(endCall, 'enabled', 'calls.end_call', where) ?? false,
      ...(when ? { when } : {}),
    },
    press: { enabled: flag(press, 'enabled', 'calls.press', where) ?? true },
    keypad: {
      enabled: flag(keypad, 'enabled', 'calls.keypad', where) ?? false,
      // An empty one is sent: it means only the wait sends the keys.
      ...(endKey === undefined ? {} : { end_key: endKey }),
      ...(wait === undefined
        ? {}
        : { wait_ms: whole(wait, 'calls.keypad.wait_ms', where) }),
    },
    transfer: {
      enabled: flag(transfer, 'enabled', 'calls.transfer', where) ?? true,
      destinations: destinations(
        transfer.get('destinations'),
        'calls.transfer.destinations',
        'number',
        where,
      ).map(({ address, ...said }) => ({ ...said, number: address })),
      sip_destinations: destinations(
        transfer.get('sip_destinations'),
        'calls.transfer.sip_destinations',
        'sip_uri',
        where,
      ).map(({ address, ...said }) => ({ ...said, sip_uri: address })),
    },
  };
}

/** The mapping under one tool, empty when the file names the tool and says nothing of it. */
function settings(
  declared: Mapping,
  tool: string,
  known: Set<string>,
  where: string,
): Mapping {
  const said = declared.get(tool) ?? NOTHING;
  if (!(said instanceof Map)) {
    throw new ConfigurationError(
      `${where}: calls.${tool} should be a mapping of ${[...known].join(', ')}`,
    );
  }
  refuseUnknown(said.keys(), known, `calls.${tool}`, where);
  return said;
}

function flag(
  said: Mapping,
  key: string,
  name: string,
  where: string,
): boolean | undefined {
  const value = text(said.get(key), `${name}.${key}`, where);
  if (value === undefined) {
    return undefined;
  }
  if (!/^(true|True|TRUE|false|False|FALSE)$/.test(value)) {
    throw new ConfigurationError(
      `${where}: ${name}.${key} must be true or false`,
    );
  }
  return value.toLowerCase() === 'true';
}

/** The people or queues a call can be transferred to, each reached at its `reached` key. */
function destinations(
  said: Tree<Leaf> | undefined,
  name: string,
  reached: 'number' | 'sip_uri',
  where: string,
): { name: string; address: string; when?: string; warm?: boolean }[] {
  if (said === undefined || said === null) {
    return [];
  }
  if (!Array.isArray(said)) {
    throw new ConfigurationError(`${where}: ${name} should be a list`);
  }
  const known = new Set(['name', reached, 'when', 'warm']);
  return said.map((item) => {
    const incomplete = new ConfigurationError(
      `${where}: ${name}: each one is a mapping with a name and a ${reached}`,
    );
    if (!(item instanceof Map)) {
      throw incomplete;
    }
    refuseUnknown(item.keys(), known, name, where);
    const called = text(item.get('name'), `${name}.name`, where);
    const address = text(item.get(reached), `${name}.${reached}`, where);
    if (!called || !address) {
      throw incomplete;
    }
    const when = text(item.get('when'), `${name}.when`, where);
    const warm = flag(item, 'warm', name, where);
    return {
      name: called,
      address,
      ...(when ? { when } : {}),
      ...(warm === undefined ? {} : { warm }),
    };
  });
}
