import { defineConfig } from 'eslint/config';
import { base, react } from '@stream-io/js-config/eslint';
import { jest } from '@stream-io/js-config/eslint/jest';
import { reactNative } from '@stream-io/js-config/eslint/react-native';

// The React views' plugins (`src/plugins/<plugin>/`) are opt-in entries over optional peers:
// the SDK never reaches into one, and one reaches the SDK only through its public entry.
const REACT_PLUGINS = 'packages/react-sdk/src/plugins/**';
const pluginPeers = ['chart.js', 'prism-react-renderer', 'prismjs'];

// The React Native views' plugins are opt-in entries in the same way.
const REACT_NATIVE_PLUGINS = 'packages/react-native-sdk/src/plugins/**';
const reactNativePluginPeers = ['react-syntax-highlighter', 'victory-native'];

// The React Native views and sample apps (Metro, `__DEV__`, asset `require`).
const REACT_NATIVE_FILES = [
  'packages/react-native-sdk/**',
  'sample-apps/react-native/**',
];

export default defineConfig(
  base,
  {
    // Copied from stream-video-js by packages/core/scripts/sync-sfu-protocol.mts
    ignores: ['packages/core/src/generated/sfu/**'],
  },
  react,
  reactNative.map((config) => ({ ...config, files: REACT_NATIVE_FILES })),
  jest({
    files: [
      // Jest's setup files are plain JavaScript run with Jest's globals.
      '**/tests/setup.js',
      '**/jest.setup.js',
      // The React Native views and sample apps test with Jest (the core uses node:test, the
      // React views and sample app Vitest).
      'packages/react-native-sdk/tests/**',
      'sample-apps/react-native/*/tests/**',
    ],
  }),
  {
    // The Markdown and attachment tests feed `javascript:` links to check they are dropped.
    files: ['packages/*/tests/**'],
    rules: { 'no-script-url': 'off' },
  },
  {
    files: ['packages/react-sdk/src/**/*.{ts,tsx}'],
    ignores: [REACT_PLUGINS],
    rules: {
      // The agent's Markdown is drawn as React elements, never as HTML.
      'react/no-danger': 'error',
      'no-restricted-imports': [
        'error',
        {
          paths: [
            ...pluginPeers.map((name) => ({
              name,
              message: 'Only a plugin under src/plugins/ may use its peer.',
            })),
            {
              name: 'marked',
              importNames: ['marked', 'parse', 'parser', 'Parser', 'Renderer'],
              message:
                "Use the lexer only: marked's HTML output is not sanitized.",
            },
          ],
          patterns: [
            {
              group: ['**/plugins/**'],
              message: 'The SDK never imports a plugin: apps opt into one.',
            },
            {
              group: pluginPeers.map((name) => `${name}/*`),
              message: 'Only a plugin under src/plugins/ may use its peer.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['packages/react-native-sdk/src/**/*.{ts,tsx}'],
    ignores: [REACT_NATIVE_PLUGINS],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: reactNativePluginPeers.map((name) => ({
            name,
            message: 'Only a plugin under src/plugins/ may use its peer.',
          })),
          patterns: [
            {
              group: ['**/plugins/**'],
              message: 'The SDK never imports a plugin: apps opt into one.',
            },
            {
              group: reactNativePluginPeers.map((name) => `${name}/*`),
              message: 'Only a plugin under src/plugins/ may use its peer.',
            },
          ],
        },
      ],
    },
  },
  {
    files: [REACT_PLUGINS],
    rules: {
      'react/no-danger': 'error',
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^\\.\\./\\.\\./(?!index\\.js$)',
              message:
                "A plugin uses the SDK through its public entry, '../../index.js', only.",
            },
            {
              regex: '^\\.\\./(?!\\.\\./)',
              message: 'A plugin never imports another plugin.',
            },
          ],
        },
      ],
    },
  },
);
