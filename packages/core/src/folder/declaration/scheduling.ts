import type { Schemas } from '../../client/client.js';
import { ConfigurationError } from '../../errors/index.js';

/**
 * Reads `scheduling:`, whether the agent may schedule tasks for its users:
 *
 * ```yaml
 * scheduling:
 *   enabled: true
 *   max_tasks_per_user: 10
 *   default_timezone: America/New_York
 * ```
 */
export function scheduling(
  declared: Record<string, string>,
  where: string,
): Schemas['AgentScheduling'] {
  for (const key of Object.keys(declared)) {
    if (
      key !== 'enabled' &&
      key !== 'max_tasks_per_user' &&
      key !== 'default_timezone'
    ) {
      throw new ConfigurationError(
        `${where}: unknown scheduling setting ${JSON.stringify(key)}`,
      );
    }
  }
  const read: {
    -readonly [
      key in keyof Schemas['AgentScheduling']
    ]: Schemas['AgentScheduling'][key];
  } = {};
  if (declared['enabled']) {
    if (declared['enabled'] !== 'true' && declared['enabled'] !== 'false') {
      throw new ConfigurationError(
        `${where}: scheduling.enabled must be true or false`,
      );
    }
    read.enabled = declared['enabled'] === 'true';
  }
  if (declared['max_tasks_per_user']) {
    const maximum = Number(declared['max_tasks_per_user']);
    if (!Number.isInteger(maximum) || maximum < 1) {
      throw new ConfigurationError(
        `${where}: scheduling.max_tasks_per_user must be a whole number`,
      );
    }
    read.max_tasks_per_user = maximum;
  }
  if (declared['default_timezone']) {
    read.default_timezone = declared['default_timezone'];
  }
  return read;
}
