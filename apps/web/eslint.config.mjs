import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import prettier from 'eslint-config-prettier';
import { sharedRules } from '@salon/config/eslint/base';

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  { rules: sharedRules },
  {
    // Generated shadcn/ui primitives keep their upstream shape.
    files: ['src/components/ui/**'],
    rules: { '@typescript-eslint/consistent-type-imports': 'off' },
  },
  prettier,
  globalIgnores(['.next/**', 'out/**', 'build/**', 'next-env.d.ts', 'playwright-report/**']),
]);
