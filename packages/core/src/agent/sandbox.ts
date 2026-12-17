import type { Schemas } from '../client/client.js';

/** Where code the agent writes gets run. */
export interface Sandbox {
  provider: Schemas['Sandbox'];
}

/** A Daytona sandbox. The backend needs `DAYTONA_API_KEY` for it to do anything. */
export function daytona(): Sandbox {
  return { provider: 'daytona' };
}
