# Contributing

Thanks for working on the platform. Please read these first:

1. [docs/05-multi-tenancy-design.md](docs/05-multi-tenancy-design.md): how tenant isolation works. Non-negotiable.
2. [docs/18-coding-standards.md](docs/18-coding-standards.md): conventions.
3. [docs/19-module-development-guidelines.md](docs/19-module-development-guidelines.md): how to add a module end to end.

## Workflow

1. Branch from `main`: `feat/<scope>-<desc>`, `fix/…`, `docs/…`, `chore/…`.
2. Keep PRs small and focused (< 400 changed lines excluding generated files and lockfile).
3. Commit with [Conventional Commits](https://www.conventionalcommits.org/): `feat(api): …`, `fix(web): …`, `docs: …`. Scopes: `api`, `web`, `shared`, `db`, `docs`, `ci`, `deps`.
4. Before pushing: `pnpm check`, plus `pnpm test:e2e` with a database if you touched the API or schema.
5. Open a PR describing **what** changed, **why**, and **how you tested it**. Add screenshots for UI changes at desktop and 360 px widths.
6. CI must be green, with one approving review. Squash-merge.

## Database changes

- Change `apps/api/prisma/schema.prisma`, then `pnpm db:migrate --name <change>` against your **local** database.
- Append RLS policy, GRANT, CHECK and trigger SQL to the generated `migration.sql` (see the module guidelines).
- Add new tenant-owned tables to `apps/api/test/tenant-isolation.e2e-spec.ts`.
- Never edit a migration that has been merged; add a new one.
- Never run `migrate dev`, `db push` or `migrate reset` against staging or production.

## Definition of done

- [ ] Tests cover the change (unit + e2e for API behaviour, component tests for UI logic).
- [ ] Every endpoint has `@RequirePermissions` (or a justified `@Public`).
- [ ] Tenant data is accessed through `withTenant` / `withCurrentTenant` only.
- [ ] Loading, empty and error states exist; works at 360 px; accessible labels.
- [ ] No secrets, tokens or personal data in code, logs or fixtures.
- [ ] Docs updated in the same PR (module table, schema docs, permission matrix, roadmap status, ADR if a decision was made).

## Security issues

Don't open public issues for vulnerabilities. Report them privately to the maintainers.
