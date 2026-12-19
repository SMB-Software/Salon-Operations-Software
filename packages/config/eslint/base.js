// Shared ESLint rules for all TypeScript code in the workspace.
// Formatting is Prettier's job, so eslint-config-prettier switches off stylistic rules.
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

/** Rules shared by every package. Framework presets add to these. */
export const sharedRules = {
  '@typescript-eslint/no-unused-vars': [
    'error',
    { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
  ],
  '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
  'no-console': ['warn', { allow: ['warn', 'error'] }],
  eqeqeq: ['error', 'always', { null: 'ignore' }],
};

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { rules: sharedRules },
  prettier,
);
