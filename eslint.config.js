import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'dev-dist', 'node_modules', 'test-results', 'playwright-report'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-restricted-imports': ['error', {
        // Keeps every app behind the data layer instead of talking to IndexedDB directly.
        paths: [{ name: 'idb', message: 'Use the StorageAdapter in core/storage.' }],
      }],
    },
  },
  { files: ['src/core/storage/**'], rules: { 'no-restricted-imports': 'off' } },
  { files: ['public/*.js'], languageOptions: { globals: globals.serviceworker } },
  { files: ['scripts/**', 'e2e/**', 'api/**', 'server/**', '*.config.*'], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
);
