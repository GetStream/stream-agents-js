import globals from 'globals';
import pluginJs from '@eslint/js';
import tsEsLint from 'typescript-eslint';
import pluginReact from 'eslint-plugin-react';
import reactHooksPlugin from 'eslint-plugin-react-hooks';
import importPlugin from 'eslint-plugin-import';

// Imports no package may make: React's own `useSyncExternalStore` replaces the shim, and the
// core's `useStateStore` the binding that needs it.
const bannedEverywhere = [
  {
    name: 'use-sync-external-store',
    message: "Use React's own useSyncExternalStore.",
  },
  {
    name: '@stream-io/state-store/react-bindings',
    message: 'Use useStateStore from @stream-io/stream-agents/react.',
  },
];

// The React views' plugins (`src/plugins/<plugin>/`) are opt-in entries over optional peers:
// the SDK never reaches into one, and one reaches the SDK only through its public entry.
const REACT_PLUGINS = 'packages/react-sdk/src/plugins/**';
const pluginPeers = ['chart.js', 'prism-react-renderer', 'prismjs'];

// The React Native views' plugins are opt-in entries in the same way.
const REACT_NATIVE_PLUGINS = 'packages/react-native-sdk/src/plugins/**';
const reactNativePluginPeers = ['react-syntax-highlighter', 'victory-native'];

/** @type {import('eslint').Linter.Config[]} */
export default [
  { files: ['**/*.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'] },
  {
    ignores: [
      '**/node_modules/**',
      '**/build/**',
      '**/dist/**',
      '**/coverage/**',
      '**/.next/**',
      '**/.expo/**',
      '**/__testfixtures__/**',
      '**/ios/**',
      '**/android/**',
      '.yarn/**',
      '.changeset/**',
    ],
  },
  { languageOptions: { globals: globals.node } },
  { languageOptions: { globals: globals.browser } },
  pluginJs.configs.recommended,
  ...tsEsLint.configs.recommended,
  pluginReact.configs.flat.recommended,
  {
    // Jest's setup files are plain JavaScript run with Jest's globals.
    files: ['**/tests/setup.js', '**/jest.setup.js'],
    languageOptions: { globals: globals.jest },
  },
  {
    plugins: {
      import: importPlugin,
      'react-hooks': reactHooksPlugin,
    },
    settings: {
      react: {
        version: 'detect',
      },
    },
  },
  {
    rules: {
      'no-async-promise-executor': 'off',
      'no-empty-pattern': 'off',
      'no-empty': 'off',
      'prefer-const': 'warn',
      '@typescript-eslint/ban-ts-comment': 'error',
      '@typescript-eslint/no-empty-object-type': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-require-imports': 'off',
      '@typescript-eslint/no-shadow': 'error',
      '@typescript-eslint/no-unsafe-function-type': 'off',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        {
          // A leading underscore marks a name that is unused on purpose, and a
          // rest sibling is how the SDKs drop a key from an object.
          argsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
          destructuredArrayIgnorePattern: '^_',
          ignoreRestSiblings: true,
          varsIgnorePattern: '^_',
        },
      ],
      'import/no-extraneous-dependencies': 'error',
      'react/no-children-prop': 'off',
      'react/no-unescaped-entities': 'off',
      // TypeScript checks props; the rule can't read types from other modules.
      'react/prop-types': 'off',
      'react/react-in-jsx-scope': 'off',
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/purity': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
  {
    files: ['packages/**/*.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    ignores: ['packages/react-sdk/src/**'],
    rules: {
      'no-restricted-imports': ['error', { paths: bannedEverywhere }],
    },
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
            ...bannedEverywhere,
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
          paths: [
            ...bannedEverywhere,
            ...reactNativePluginPeers.map((name) => ({
              name,
              message: 'Only a plugin under src/plugins/ may use its peer.',
            })),
          ],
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
          paths: bannedEverywhere,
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
];
