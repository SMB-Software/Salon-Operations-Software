# 09 — Frontend Architecture

`apps/web` is a Next.js 16 App Router application (React 19, Tailwind CSS 4, shadcn/ui).

## Rendering strategy

- **Server Components for the shell, Client Components for data.** Layouts and page frames are Server Components and prerender as static HTML. Interactive, user-specific data is fetched in the browser with TanStack Query, using the access token held in memory.
- Next 16 **Cache Components** (`cacheComponents: true`) and **Partial Prefetching** are enabled, as scaffolded. Consequence: values that change between renders (`new Date()`, `Math.random()`, request data) can't be read during prerender. Read them in a Client Component or behind `<Suspense>`. The build fails loudly if you forget.
- The web app has **no database access and no secrets**. Next.js route handlers (`src/app/api`) are reserved for things that must run on the web origin, such as a future BFF for cookies. Business logic never goes there.

## Directory structure

```
src/
├── app/                         routes only: layouts, pages, loading/error boundaries
│   ├── layout.tsx               fonts, metadata, <Providers>
│   ├── providers.tsx            TanStack Query client, toaster, store rehydration
│   ├── globals.css              design tokens (docs/12)
│   ├── (auth)/                  unauthenticated layout: brand panel + form
│   │   └── login/page.tsx
│   ├── (dashboard)/             authenticated app shell (sidebar + header)
│   │   ├── layout.tsx
│   │   ├── loading.tsx / error.tsx
│   │   └── dashboard/page.tsx
│   ├── not-found.tsx
│   └── global-error.tsx
├── components/
│   ├── ui/                      shadcn/ui primitives (owned source, themed)
│   ├── layout/                  AppShell, AppSidebar, SidebarNav, AppHeader, MobileNav, BrandMark
│   └── shared/                  PageHeader, StatCard, EmptyState, ErrorState (domain-agnostic)
├── features/<module>/           one folder per business module
│   ├── components/              module UI
│   ├── api/                     TanStack Query hooks (useX, useCreateX) — the only place that calls `api`
│   ├── schemas/                 Zod form schemas
│   └── types.ts                 module view types
├── config/                      site config, navigation (with permission + phase per item)
├── lib/                         api-client, env, query-client, format, utils
├── stores/                      Zustand stores (client-only state)
├── hooks/                       cross-feature hooks
└── types/                       cross-feature types
```

Rules:

1. `app/` files stay thin: they compose feature components. A page doesn't fetch with `api` directly.
2. Features may import from `components/`, `lib/`, `config/`, `stores/`. A feature may not import another feature's internals. If two features need something, promote it to `components/shared` or `lib`.
3. `components/ui` holds generic primitives only. Add primitives with `pnpm dlx shadcn@latest add <name>` (configured by `components.json`), then keep them in the house style.

## Data fetching

- `lib/api-client.ts` is a typed `fetch` wrapper. It prefixes `NEXT_PUBLIC_API_URL`, unwraps the `{ data, meta }` envelope and throws `ApiError` (`status`, `code`, `details`, `requestId`). Network failures become `code: 'NETWORK_ERROR'`.
- TanStack Query defaults (`lib/query-client.ts`): `staleTime` 30 s, no refetch on focus, and retries only for network and 5xx errors. 4xx responses won't change on retry.
- Query keys are arrays starting with the module: `['customers', 'list', params]`, `['customers', 'detail', id]`. Mutations invalidate the module's keys.
- Requests carry the bearer token from the session store. On a 401 the client does one silent `POST /auth/refresh` and retries once. Concurrent 401s share a single refresh (and tabs share it through `navigator.locks`), because the refresh token rotates and a second use would look like reuse. A network error during refresh keeps the session instead of signing out.

## State

| Kind                                              | Where                                                                                               |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Server data (lists, records)                      | TanStack Query cache                                                                                |
| Form state                                        | React Hook Form + Zod resolver                                                                      |
| Session (access token, user, tenant, permissions) | Zustand `session-store` (Phase 1), **memory only**                                                  |
| UI preferences (sidebar collapsed)                | Zustand `ui-store`, persisted to localStorage, rehydrated after mount to avoid hydration mismatches |
| URL state (filters, page, tab)                    | Search params, so views are shareable and survive reloads                                           |

## Forms and validation

- Zod schema in `features/<module>/schemas`, with `useForm({ resolver: zodResolver(schema) })`.
- Client validation is for fast feedback only. The API validates again and is authoritative. Server `VALIDATION_FAILED` details are mapped back onto fields with `setError(field, …)`.
- Every input has a `<Label>`. Errors are linked with `aria-describedby` and `aria-invalid`.

## Navigation and permissions

`config/navigation.ts` declares each item's route, icon, `phase` and an optional `permission` key, type-checked against the shared catalog.

- `visibleNavigation(permissions)` hides items the user can't use. In Phase 0 there is no session (`null`), so all items are listed.
- Items whose phase hasn't shipped render **disabled with a "Soon" badge**, never as links to empty pages. Bump `CURRENT_PHASE` as phases ship.
- Hiding is a convenience only. The API enforces permissions.

## Responsive behaviour

| Breakpoint       | Layout                                                                |
| ---------------- | --------------------------------------------------------------------- |
| < 1024 px (`lg`) | Sidebar hidden; hamburger opens it as a left sheet. Header is sticky. |
| ≥ 1024 px        | Persistent sidebar, collapsible to icons (preference persisted).      |
| Content          | `max-w-7xl`, fluid padding `px-4 → px-8`. KPI grid 1 → 2 → 4 columns. |

Touch targets are at least 40 px (buttons `h-10`; icon buttons `size-10` / `size-8` in dense headers).

## Loading, empty and error states

- Route-level `loading.tsx` renders skeletons shaped like the page.
- `EmptyState` (icon, title, description, optional action) appears whenever a list has no rows.
- `ErrorState` shows a friendly message, a **reference** (the error digest or API `requestId`) and a retry button. Route segments have `error.tsx`; the root has `global-error.tsx`.
- Toasts (Sonner) confirm mutations. Destructive actions use an `AlertDialog` confirmation (add with shadcn in Phase 1).

## Phase 0 status

| Built                                                                                                                                         | Phase 1                                                               |
| --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| App shell: sidebar (collapsible), header, mobile sheet nav, skip link                                                                         | Business/branch switcher, user menu                                   |
| Login page: validated form that states sign-in isn't available yet                                                                            | Wire to API, session store, route protection                          |
| Dashboard: KPI tiles with no values (labelled with the phase that provides them), empty schedule, **live system status** from `/health/ready` | Real KPIs as modules ship                                             |
| Design tokens, shadcn primitives, shared states                                                                                               | i18n (next-intl), more primitives (dialog, table, select, form field) |
| Vitest + Testing Library tests; Playwright smoke tests (written; need a browser install to run)                                               | Auth flow e2e                                                         |
