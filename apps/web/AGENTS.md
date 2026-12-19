<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Project notes (apps/web)

Read `docs/09-frontend-architecture.md` and `docs/12-ui-ux-design-system.md` first.

- Routes in `src/app` stay thin; module code lives in `src/features/<module>` (components, `api/` TanStack Query hooks, `schemas/` Zod).
- Only `features/*/api` hooks call `@/lib/api-client`. The browser never talks to the database or Supabase.
- Style with semantic tokens (`bg-primary`, `text-muted-foreground`), never raw colours. Primitives in `src/components/ui` follow shadcn (`components.json`).
- `cacheComponents` is on: no `new Date()` / `Math.random()` / request data during prerender. Use a Client Component or `<Suspense>`.
- Never show invented numbers: empty KPIs render `—` with the phase that will provide them.
