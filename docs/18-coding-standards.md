# 18 — Coding Standards

Tooling enforces most of this: `pnpm lint`, `pnpm typecheck`, `pnpm format:check`. This page covers what tools can't.

## General

- **TypeScript strict** everywhere (`strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`). No `any`. Use `unknown` and narrow it. `as` casts need a reason.
- **Prettier** formats (single quotes, trailing commas, width 100, Tailwind class sorting). Don't hand-format.
- **Names**: files `kebab-case.ts`; classes and components `PascalCase`; functions and variables `camelCase`; constants `UPPER_SNAKE_CASE`; Nest files `<name>.<kind>.ts` (`branches.service.ts`, `create-branch.dto.ts`); React components one per file, file named after the component in kebab-case.
- **Comments** explain _why_, not _what_. Every non-obvious security or tenancy decision gets a comment pointing at the relevant doc.
- **No dead or placeholder code that looks functional.** If something isn't built, the UI says so and the code says `Phase N:` in a comment.
- **Errors**: throw Nest `HttpException` subclasses for client errors (`NotFoundException`, `ConflictException`, `UnprocessableEntityException`). Let unexpected errors propagate to the filter. Never swallow errors silently.
- Dates: `Date` and ISO strings in UTC. No date libraries until a real need is shown (`Intl` and `Temporal` as it lands).
- Money: never `number` arithmetic in the API. Use `Prisma.Decimal`.

## API (NestJS)

- ESM: relative imports end in `.js`. Use `import.meta.dirname`.
- **Controllers are thin**: map HTTP to one service call. No Prisma, no business rules.
- **Services own business rules** and transactions. A method that writes more than one row runs in one `withTenant` transaction and accepts an optional `tx` so callers can compose it.
- **DTOs**: `class-validator` on every field; `@ApiProperty` comes from the Swagger plugin plus JSDoc. Separate `Create…Dto`, `Update…Dto` (`PartialType`) and `…ResponseDto`. Never return Prisma models directly.
- `process.env` is read only in `src/config` and Prisma CLI files.
- Use `Logger` from `@nestjs/common` with structured objects: `this.logger.log({ event: 'branch.created', branchId })`. No `console.log`.
- Use Prisma tagged templates for raw SQL. `$queryRawUnsafe` / `$executeRawUnsafe` are forbidden.
- Inject dependencies through constructors. No service locators, no static singletons, except `RequestContext`, which wraps AsyncLocalStorage on purpose.

## Web (Next.js)

- Server Components by default; add `'use client'` only for interactivity, hooks or browser APIs, and push it to the leaves.
- Data fetching only in `features/<module>/api` hooks (TanStack Query). Components don't call `fetch`.
- Style with Tailwind utility classes and design tokens only (`bg-primary`, never hex or palette classes). Merge classes with `cn()`. Variants with `cva`.
- Accessibility is part of done: labels, `aria-*` on invalid fields, keyboard access, `sr-only` text for icon-only controls.
- Avoid `useEffect` for derived state or data fetching. Use it only for genuine side effects.
- Every user-facing string goes through i18n once Phase 1 lands it.

## Database

- Follow [06-database-design.md](06-database-design.md) conventions. Every schema change is a migration, reviewed with the hand-written RLS/GRANT SQL in the same file.
- Name constraints explicitly in hand-written SQL (`branches_code_format`).

## Git

- Branches: `feat/<scope>-<short-desc>`, `fix/…`, `chore/…`, `docs/…`.
- Commits: [Conventional Commits](https://www.conventionalcommits.org/): `feat(api): add branch CRUD`, `fix(web): keep sidebar state on reload`. Scope is `api`, `web`, `shared`, `db`, `docs`, `ci` or `deps`.
- Small PRs (< 400 changed lines excluding generated files). The PR description states what changed and how it was tested, with screenshots for UI.
- `main` is protected: green CI and one review are required. Squash-merge.
