// ESLint preset for Node.js TypeScript packages (the NestJS API and shared libraries).
// Uses type-aware linting so unhandled promises are caught.
import globals from 'globals';
import tseslint from 'typescript-eslint';
import base from './base.js';

/**
 * @param {{ tsconfigRootDir: string }} options
 */
export function nodeConfig({ tsconfigRootDir }) {
  return tseslint.config(
    { ignores: ['dist/**', 'coverage/**', 'src/generated/**'] },
    ...base,
    {
      languageOptions: {
        globals: { ...globals.node },
        parserOptions: {
          projectService: { allowDefaultProject: ['*.js', '*.mjs'] },
          tsconfigRootDir,
        },
      },
      rules: {
        '@typescript-eslint/no-floating-promises': 'error',
        '@typescript-eslint/no-misused-promises': 'error',
        '@typescript-eslint/await-thenable': 'error',
      },
    },
    {
      // Decorator-heavy NestJS classes need runtime imports for DI metadata,
      // so `import type` must not be forced on them.
      files: ['**/*.ts'],
      rules: { '@typescript-eslint/consistent-type-imports': 'off' },
    },
    {
      files: ['**/*.spec.ts', '**/*.e2e-spec.ts', 'test/**/*.ts'],
      rules: { '@typescript-eslint/no-unsafe-argument': 'off' },
    },
  );
}
