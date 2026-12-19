import { nodeConfig } from '@salon/config/eslint/node';

export default [
  ...nodeConfig({ tsconfigRootDir: import.meta.dirname }),
  {
    // The system connection bypasses row-level security. Only the modules whose
    // work is cross-tenant by nature may use it (docs/05-multi-tenancy-design.md):
    // auth (sign-in, sessions), users (identity, invitations), tenants
    // (onboarding) and platform (staff administration).
    files: ['src/**/*.ts'],
    ignores: [
      'src/database/**',
      'src/modules/auth/**',
      'src/modules/users/**',
      'src/modules/tenants/**',
      'src/modules/platform/**',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/system-prisma.service', '**/system-prisma.service.js'],
              message:
                'SystemPrismaService bypasses row-level security. Use PrismaService.withTenant() ' +
                'or move the code to an allowed module (see apps/api/eslint.config.js).',
            },
          ],
        },
      ],
    },
  },
];
