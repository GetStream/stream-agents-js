import type { Schemas } from '../../client/client.js';
import { ConfigurationError } from '../../errors/index.js';
import { flow } from '../yaml/flow.js';
import { typedScalar, uncomment } from '../yaml/scalars.js';
import type { Leaf, Tree } from '../yaml/tree.js';

/** The largest value the router stores for a limit: a signed 32-bit integer. */
const MAX_INT32 = 2_147_483_647;

/** Each setting by either spelling, mapped to its hyphenated name. */
const SETTINGS = new Map([
  ['max-concurrent', 'max-concurrent'],
  ['max_concurrent', 'max-concurrent'],
  ['max-duration', 'max-duration'],
  ['max_duration', 'max-duration'],
  ['max-idle-timeout', 'max-idle-timeout'],
  ['max_idle_timeout', 'max-idle-timeout'],
]);

/** Nanoseconds in each unit Go's `time.ParseDuration` takes. */
const UNITS: Record<string, bigint> = {
  ns: 1n,
  us: 1_000n,
  µs: 1_000n, // U+00B5 MICRO SIGN
  μs: 1_000n, // U+03BC GREEK SMALL LETTER MU
  ms: 1_000_000n,
  s: 1_000_000_000n,
  m: 60_000_000_000n,
  h: 3_600_000_000_000n,
};

const SECOND = 1_000_000_000n;

/** One number and its unit in a Go duration: `1.5h`, `.5s`, `2.m`. */
const PART = /(\d*)(?:\.(\d*))?(ns|us|µs|μs|ms|s|m|h)/gy;

/**
 * Reads `limits:`, how many sessions the agent may run at once and how long a voice session may
 * last, and sit idle, before the agent ends the call, as a block or on one line:
 *
 * ```yaml
 * limits:
 *   max-concurrent: 100
 *   max-duration: 30m
 *   max-idle-timeout: 60s
 * limits: {max-duration: 1h}
 * ```
 *
 * Read as Go's loader reads it, so one file syncs the same from either SDK: hyphenated or
 * snake_case keys, `max-concurrent` an unquoted integer, durations written as Go writes them
 * (`90s`, `30m`, `1h30m`) in whole seconds, and `0` as no limit for `max-concurrent` and
 * `max-duration`, never for `max-idle-timeout`. A setting left out, or null, takes the router's
 * default.
 *
 * `limits:` with nothing under it leaves the stored limits, and so does a block whose every
 * setting is null, since one commented down to `~` reads as a change nobody made; Go sends that
 * block as a reset. `limits: {}` sets every limit back to its default.
 */
export function limits(
  lines: string[],
  inline: string,
  where: string,
): Schemas['AgentLimits'] | undefined {
  const notMapping = (): ConfigurationError =>
    new ConfigurationError(
      `${where}: limits is a mapping of max-concurrent, max-duration and max-idle-timeout`,
    );
  let declared: Tree<Leaf>;
  if (inline) {
    if (lines.some((line) => uncomment(line).trim())) {
      throw notMapping();
    }
    declared = flow(inline, 'limits', where, typedScalar);
  } else {
    declared = block(lines, where);
  }
  if (declared === null) {
    return undefined;
  }
  if (!(declared instanceof Map)) {
    throw notMapping();
  }

  const read: {
    -readonly [
      key in keyof Schemas['AgentLimits']
    ]: Schemas['AgentLimits'][key];
  } = {};
  const seen = new Map<string, string>();
  for (const [key, value] of declared) {
    const setting = SETTINGS.get(key);
    if (!setting) {
      throw new ConfigurationError(
        `${where}: ${JSON.stringify(key)} is not a limits setting; max-concurrent, max-duration and max-idle-timeout are`,
      );
    }
    const before = seen.get(setting);
    if (before) {
      throw new ConfigurationError(
        `${where}: limits cannot set both ${before} and ${key}`,
      );
    }
    seen.set(setting, key);
    if (value === null) {
      continue;
    }
    const name = `${where}: limits.${key}`;
    if (setting === 'max-concurrent') {
      if (
        typeof value !== 'number' ||
        !Number.isInteger(value) ||
        value < 0 ||
        value > MAX_INT32
      ) {
        throw new ConfigurationError(
          `${name} must be an integer between 0 and ${MAX_INT32} (0 means unlimited)`,
        );
      }
      read.max_concurrent = value;
    } else if (setting === 'max-duration') {
      if (value === 0) {
        read.max_duration_seconds = 0;
      } else if (typeof value === 'string') {
        read.max_duration_seconds = seconds(
          value,
          `${name} must be a non-negative duration such as 30m, or 0 for unlimited`,
        );
      } else {
        throw new ConfigurationError(
          `${name} must be a duration such as 30m, or 0 for unlimited`,
        );
      }
    } else {
      const refusal = `${name} must be a positive duration such as 60s (cannot be 0)`;
      if (typeof value !== 'string') {
        throw new ConfigurationError(refusal);
      }
      const idle = seconds(value, refusal);
      if (idle === 0) {
        throw new ConfigurationError(refusal);
      }
      read.max_idle_timeout_seconds = idle;
    }
  }
  // Settings that were all null change nothing; an empty mapping is the reset it says.
  if (seen.size > 0 && Object.keys(read).length === 0) {
    return undefined;
  }
  return read;
}

/** The block under `limits:`, each key's value typed as YAML types it, or null for none. */
function block(lines: string[], where: string): Tree<Leaf> {
  const declared = new Map<string, Tree<Leaf>>();
  let keyColumn = -1;
  let last: string | undefined;
  for (const line of lines) {
    const trimmed = uncomment(line).trim();
    if (!trimmed) {
      continue;
    }
    const column = line.length - line.trimStart().length;
    if (keyColumn < 0) {
      keyColumn = column;
    }
    if (last !== undefined && (column > keyColumn || trimmed.startsWith('-'))) {
      throw new ConfigurationError(
        `${where}: limits.${last} is one value, not a list or a mapping`,
      );
    }
    const entry = /^([A-Za-z_][\w-]*):(?:\s+(.*))?$/.exec(trimmed);
    if (column !== keyColumn || !entry) {
      throw new ConfigurationError(
        `${where}: limits is a mapping of max-concurrent, max-duration and max-idle-timeout`,
      );
    }
    last = entry[1] as string;
    declared.set(
      last,
      flow((entry[2] ?? '').trim(), `limits.${last}`, where, typedScalar),
    );
  }
  return keyColumn < 0 ? null : declared;
}

/**
 * A duration as Go's `time.ParseDuration` reads it, such as `30m`, `1h30m` or `0`, in whole
 * seconds: refused when negative, under a whole second, or beyond what the router stores.
 */
function seconds(written: string, refusal: string): number {
  let value = written.trim();
  const negative = value.startsWith('-');
  if (negative || value.startsWith('+')) {
    value = value.slice(1);
  }
  if (value === '0') {
    return 0;
  }
  let nanoseconds = 0n;
  PART.lastIndex = 0;
  let parts = 0;
  while (PART.lastIndex < value.length) {
    const part = PART.exec(value);
    if (!part || (!part[1] && !part[2])) {
      throw new ConfigurationError(
        `${refusal}, not ${JSON.stringify(written)}`,
      );
    }
    const unit = UNITS[part[3] as string] as bigint;
    const fraction = part[2] ?? '';
    nanoseconds +=
      BigInt(part[1] || '0') * unit +
      (BigInt(fraction || '0') * unit) / 10n ** BigInt(fraction.length);
    parts++;
  }
  if (parts === 0 || (negative && nanoseconds > 0n)) {
    throw new ConfigurationError(`${refusal}, not ${JSON.stringify(written)}`);
  }
  if (nanoseconds % SECOND !== 0n) {
    throw new ConfigurationError(
      `${refusal}, in whole seconds (at least 1s), not ${JSON.stringify(written)}`,
    );
  }
  const whole = nanoseconds / SECOND;
  if (whole > BigInt(MAX_INT32)) {
    throw new ConfigurationError(
      `${refusal}, of at most ${MAX_INT32}s, not ${JSON.stringify(written)}`,
    );
  }
  return Number(whole);
}
