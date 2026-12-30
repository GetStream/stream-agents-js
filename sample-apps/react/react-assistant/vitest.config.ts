import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig } from 'vitest/config';

import app from './vite.config';

const core = (file: string) =>
  fileURLToPath(new URL(`../../../packages/core/src/${file}`, import.meta.url));

// The tests run against the core's source, as the views' own tests do, so the fakes plug a
// voice call into the same module the app's `VoiceState` dials with.
export default mergeConfig(
  app,
  defineConfig({
    resolve: {
      alias: [
        { find: /^@stream-io\/stream-agents$/, replacement: core('index.ts') },
        {
          find: /^@stream-io\/stream-agents\/(chat|react|voice)$/,
          replacement: core('$1.ts'),
        },
        {
          find: /^@stream-io\/stream-agents\/react\/(a2ui|a2ui-engine)$/,
          replacement: core('react/$1.ts'),
        },
      ],
    },
  }),
);
