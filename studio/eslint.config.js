import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'coverage'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: {
        ...globals.browser,
        ...globals.es2022,
      },
    },
    plugins: {
      'react-hooks': reactHooks,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  // Strict Host Boundary Gate:
  // NO file outside src/host/ may access globalThis.mygo, window.mygo, self.mygo,
  // bare `mygo`, or `onFileDrop` (per security rule #5 & v2 Architecture Spec §4).
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/host/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-globals': [
        'error',
        {
          name: 'mygo',
          message: 'Direct access to MyGo runtime is forbidden outside src/host/. Use HostAdapter from src/host.',
        },
        {
          name: 'onFileDrop',
          message: 'onFileDrop is forbidden in WebView components; file drops are handled exclusively in Go host.',
        },
      ],
      'no-restricted-properties': [
        'error',
        {
          object: 'globalThis',
          property: 'mygo',
          message: 'Use HostAdapter from src/host instead of globalThis.mygo.',
        },
        {
          object: 'window',
          property: 'mygo',
          message: 'Use HostAdapter from src/host instead of window.mygo.',
        },
        {
          object: 'self',
          property: 'mygo',
          message: 'Use HostAdapter from src/host instead of self.mygo.',
        },
        {
          property: 'onFileDrop',
          message: 'onFileDrop is forbidden in studio components; drops are handled exclusively in Go host.',
        },
      ],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['mygo-runtime', 'mygo-runtime/*', '@mygo/*', '@mygo-plugins/*'],
              message: 'Direct MyGo runtime imports are forbidden outside src/host/.',
            },
            {
              group: ['**/host/browser', '**/host/browser.ts', '**/host/mygo', '**/host/mygo.ts'],
              message: 'Import HostAdapter from src/host (index/types), never host implementation files directly.',
            },
          ],
          paths: [
            {
              name: 'mygo-runtime',
              importNames: ['onFileDrop'],
              message: 'onFileDrop is strictly banned in studio/.',
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "Identifier[name='onFileDrop']",
          message: 'onFileDrop is strictly forbidden outside Go host.',
        },
        {
          selector: "MemberExpression[property.name='mygo']",
          message: 'Direct access to .mygo is forbidden outside src/host/.',
        },
        {
          selector: "Literal[value='mygo:file-drop']",
          message: 'Listening to mygo:file-drop in WebView is forbidden.',
        },
      ],
    },
  },
  // Even inside src/host/, onFileDrop & mygo:file-drop remain strictly banned!
  {
    files: ['src/host/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          property: 'onFileDrop',
          message: 'onFileDrop is strictly banned in studio/ (file drops must be handled in Go via win.OnFileDrop).',
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "Identifier[name='onFileDrop']",
          message: 'onFileDrop is strictly banned in studio/.',
        },
        {
          selector: "Literal[value='mygo:file-drop']",
          message: 'Listening to mygo:file-drop in WebView is forbidden.',
        },
      ],
    },
  },
)
