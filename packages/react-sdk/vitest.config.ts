import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const core = (file: string) =>
  fileURLToPath(new URL(`../core/src/${file}`, import.meta.url));

const { version } = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { version: string };

export default defineConfig({
  define: { __STREAM_AGENTS_REACT_VERSION__: JSON.stringify(version) },
  resolve: {
    // The tests run against the core's source, as the typecheck does, rather than a build that
    // may not be there or may be older.
    alias: [
      { find: /^@stream-io\/stream-agents$/, replacement: core('index.ts') },
      {
        find: /^@stream-io\/stream-agents\/chat$/,
        replacement: core('chat.ts'),
      },
      {
        find: /^@stream-io\/stream-agents\/react$/,
        replacement: core('react.ts'),
      },
      {
        find: /^@stream-io\/stream-agents\/react\/a2ui$/,
        replacement: core('react/a2ui.ts'),
      },
      {
        find: /^@stream-io\/stream-agents\/react\/a2ui-engine$/,
        replacement: core('react/a2ui-engine.ts'),
      },
      {
        find: /^@stream-io\/stream-agents\/voice$/,
        replacement: core('voice.ts'),
      },
    ],
    dedupe: ['react', 'react-dom'],
  },
  test: {
    environment: 'happy-dom',
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    setupFiles: ['tests/setup.ts'],
    testTimeout: 10000,
  },
});
