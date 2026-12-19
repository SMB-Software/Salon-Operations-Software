# AGENTS.md — apps/api

NestJS 12 API (modular monolith). Read `docs/10-backend-architecture.md`, `docs/05-multi-tenancy-design.md`
and `docs/19-module-development-guidelines.md` before adding a module.

- NestJS 12 is **ESM only**: relative imports end in `.js`; use `import.meta.dirname`, not `__dirname`.
- Tests run on **Vitest** (`vi.fn()`, not `jest.fn()`). Unit tests sit beside code as `*.spec.ts`; e2e tests in `test/`.
- Prisma 7: the client is generated into `src/generated/prisma` (git-ignored). Import from
  `../generated/prisma/client.js`. Run `pnpm db:generate` after changing `prisma/schema.prisma`.
- Tenant-owned data is read and written **only** through `PrismaService.withTenant()` /
  `withCurrentTenant()`. Row-level security makes anything else return no rows.
- Never read `process.env` outside `src/config` (and the Prisma CLI files). Add variables to
  `src/config/env.schema.ts` and `.env.example`.
- Controllers stay thin; business logic lives in services. Validate input with class-validator DTOs.
