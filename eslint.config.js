import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

// What each part of the code may not import, since it runs where that doesn't exist or doesn't belong.
const only = (files, regex, message) => ({
  files: [files],
  rules: { 'no-restricted-imports': ['error', { patterns: [{ regex, message }] }] },
});

export default tseslint.config(
  // .claude/ can hold agent worktrees: full copies of the repo.
  { ignores: ['dist/**', 'coverage/**', '.claude/**', '.wrangler/**'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  // Type-aware promise rules: a promise is awaited, handled, or marked fire-and-forget with `void`.
  // A new TypeScript file must sit inside the `include` of one of these, or lint fails to parse it.
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: {
        project: [
          './tsconfig.json',
          './tsconfig.shared.json',
          './tsconfig.sw.json',
          './tsconfig.worker.json',
          './tsconfig.test.json',
        ],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs['recommended-latest'].rules,
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    files: ['**/*.mjs', '*.config.{js,ts}'],
    languageOptions: { globals: { ...globals.node } },
  },
  only(
    'src/**',
    String.raw`^node:|(^|/)worker/`,
    'The app runs in a browser, without Node and the Worker.',
  ),
  // For these files it replaces the rule above, and covers it. They sit in src/shared/<folder>/.
  only(
    'src/shared/**',
    String.raw`^(?!\.\.?/)|^\.\./\.\./`,
    'The Worker imports src/shared/ too: no package, no Node, and nothing outside the folder.',
  ),
  only(
    'worker/**',
    String.raw`^node:|^react|/src/(?!shared/)`,
    'The Worker has no Node and no browser: from src/ it imports src/shared/ alone.',
  ),
);
