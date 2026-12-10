import globals from 'globals';
import pluginJs from '@eslint/js';
import tsEsLint from 'typescript-eslint';
import pluginReact from 'eslint-plugin-react';
import reactHooksPlugin from 'eslint-plugin-react-hooks';
import importPlugin from 'eslint-plugin-import';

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
];
