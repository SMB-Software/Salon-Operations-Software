# 17 — Deployment Strategy

Nothing has been deployed in Phase 0. This is the plan the code is shaped for.

## Environments

| Env        | Purpose                         | Database                                                                   | Deploys                             |
| ---------- | ------------------------------- | -------------------------------------------------------------------------- | ----------------------------------- |
| local      | development                     | Docker `postgres:17-alpine`                                                | developer machine                   |
| ci         | automated tests                 | Postgres service container, throwaway                                      | every push                          |
| staging    | pre-release verification, demos | separate Supabase project                                                  | automatically from `main`           |
| production | customers                       | Supabase project (Singapore region `ap-southeast-1`, closest to Sri Lanka) | manual approval of a tagged release |

Production and staging never share databases, secrets or storage buckets.

## Hosting (recommended)

| Component     | Recommendation                                                                              | Why                                                                                                                                                                              |
| ------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web (Next.js) | Vercel, or a Node container on the same platform as the API                                 | First-class Next 16 support; static shell on a CDN                                                                                                                               |
| API (NestJS)  | Container (Render, Railway, Fly.io, AWS App Runner / ECS) in Singapore                      | Long-lived Node process; horizontal scaling                                                                                                                                      |
| Database      | Supabase Postgres 17 (Pro plan for daily backups, then the PITR add-on)                     | Managed, pooled, regional                                                                                                                                                        |
| Worker        | A second process from the API image: `node dist/worker.js` (Phase 8), one or more instances | Relays the outbox, sends messages, runs reminders and campaigns ([ADR-022](20-architecture-decisions.md#adr-022-job-queue-port-transactional-outbox-and-cross-tenant-job-reads)) |
| Redis         | Managed Redis 7 (Upstash, Redis Cloud, or the platform's) with `noeviction`                 | BullMQ queue shared by the API and the workers; keys must never be evicted                                                                                                       |
| Files         | Supabase Storage, one private bucket (`STORAGE_DRIVER=supabase`, Phase 7)                   | Same project; uploads go through the API, downloads use signed URLs ([ADR-021](20-architecture-decisions.md#adr-021-file-storage-port))                                          |
| Domains       | `app.<domain>` (web) and `api.<domain>` (API) on the **same registrable domain**            | Required for the `SameSite=Strict` refresh cookie ([08](08-authentication-authorization.md))                                                                                     |

The API image is built from [apps/api/Dockerfile](../apps/api/Dockerfile) (context: the repo root); the worker runs the same image with `node dist/worker.js`.

## Configuration per environment

API variables (validated at boot by [env.schema.ts](../apps/api/src/config/env.schema.ts); full list with comments in [apps/api/.env.example](../apps/api/.env.example)):

| Variable                                                                                                               | Production value                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                                                                                                             | `production` (turns on: Swagger off, JSON logs, RLS role check `enforce`)                                                                                                                                                                                                                                                                                                                                                         |
| `PORT`                                                                                                                 | platform-provided                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `CORS_ORIGINS`                                                                                                         | `https://app.<domain>`                                                                                                                                                                                                                                                                                                                                                                                                            |
| `TRUST_PROXY`                                                                                                          | `true` behind the platform's load balancer                                                                                                                                                                                                                                                                                                                                                                                        |
| `DATABASE_URL`                                                                                                         | Supavisor **transaction** pooler (6543) as `salon_app.<project-ref>`                                                                                                                                                                                                                                                                                                                                                              |
| `DATABASE_POOL_MAX`                                                                                                    | ~5–10 per instance (stay under the pooler limit × instances)                                                                                                                                                                                                                                                                                                                                                                      |
| `DATABASE_SYSTEM_URL`                                                                                                  | Same pooler as `salon_system.<project-ref>` (BYPASSRLS, not a superuser; sign-in, onboarding, platform admin only)                                                                                                                                                                                                                                                                                                                |
| `DATABASE_SYSTEM_POOL_MAX`                                                                                             | ~2–5 per instance                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `MIGRATION_DATABASE_URL`                                                                                               | CI/CD only: direct or session-pooler connection as `postgres`                                                                                                                                                                                                                                                                                                                                                                     |
| `LOG_LEVEL`                                                                                                            | `log`                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `STORAGE_DRIVER`                                                                                                       | `supabase` (or `local` with a persistent volume; `memory` is refused)                                                                                                                                                                                                                                                                                                                                                             |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`                                                 | For `supabase`: the project URL, the service-role key (API only, never the browser) and a **private** bucket (default `salon-files`)                                                                                                                                                                                                                                                                                              |
| `STORAGE_LOCAL_DIR`                                                                                                    | For `local`: a directory on a persistent volume, backed up with the database                                                                                                                                                                                                                                                                                                                                                      |
| `STORAGE_SIGNING_SECRET`                                                                                               | For `local`: ≥ 32 random characters signing file links (falls back to a key derived from the JWT secret)                                                                                                                                                                                                                                                                                                                          |
| `STORAGE_LINK_TTL_SECONDS`                                                                                             | File link lifetime, default 300                                                                                                                                                                                                                                                                                                                                                                                                   |
| `API_PUBLIC_URL`                                                                                                       | `https://api.<domain>` (the base of `local` file links)                                                                                                                                                                                                                                                                                                                                                                           |
| `JOB_QUEUE_DRIVER`, `REDIS_URL`                                                                                        | `bullmq` (required in production) and the Redis URL (`rediss://` with TLS)                                                                                                                                                                                                                                                                                                                                                        |
| `JOBS_IN_API`                                                                                                          | `false`: jobs run in the worker process(es), not in the API                                                                                                                                                                                                                                                                                                                                                                       |
| `SMS_DRIVER`, `NOTIFYLK_USER_ID`, `NOTIFYLK_API_KEY`, `NOTIFYLK_SENDER_ID`, `SMS_WEBHOOK_SECRET`                       | `notifylk` with the account, an approved sender mask and a ≥ 24-character secret the gateway sends as `x-webhook-secret` (or `none`; `console`/`memory` are refused)                                                                                                                                                                                                                                                              |
| `WHATSAPP_DRIVER`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` | `cloud` with a system-user token; the app secret verifies webhook signatures. Webhook URL: `https://api.<domain>/api/v1/webhooks/whatsapp`. Templates `salon_appointment_confirmation`, `salon_appointment_rescheduled`, `salon_appointment_cancelled`, `salon_appointment_reminder`, `salon_package_expiring`, `salon_membership_expiring` and `salon_marketing_message` must be approved in en, si and ta (or set per business) |
| `CLIENT_EMAIL_ENABLED`, `MESSAGE_LINK_SECRET`                                                                          | `true` to email clients through `MAIL_TRANSPORT`; ≥ 32 random characters signing unsubscribe links                                                                                                                                                                                                                                                                                                                                |
| `PAYMENT_GATEWAY_DRIVER`, `PAYHERE_MERCHANT_ID`, `PAYHERE_MERCHANT_SECRET`, `PAYHERE_SANDBOX`, `BOOKING_LINK_SECRET`   | Phase 9 deposits: `payhere` with the merchant id and secret (`PAYHERE_SANDBOX=false` in production; its notify URL is `API_PUBLIC_URL/api/v1/webhooks/payments/payhere`), or `none` (deposits off; `test` is refused); ≥ 32 random characters signing clients' booking links. `API_PUBLIC_URL` must be the public API origin                                                                                                      |

Web: `NEXT_PUBLIC_API_URL=https://api.<domain>/api/v1`, `NEXT_PUBLIC_APP_NAME`.

## Database setup for a new Supabase project (one-time)

1. Create the project; note the direct and pooler connection strings.
2. In **Settings → API**, disable the Data API, or at least make sure `public` isn't exposed. The app doesn't use it, and the migration revokes `anon` / `authenticated` grants anyway.
3. Run `prisma migrate deploy` with `MIGRATION_DATABASE_URL` (from CI). This creates tables, RLS policies and the `salon_app` and `salon_system` roles (NOLOGIN).
4. Run [scripts/db/enable-app-role-login.sql](../scripts/db/enable-app-role-login.sql) in the SQL editor with a generated password. Store it in the API's secret store as part of `DATABASE_URL` (transaction pooler, user `salon_app.<project-ref>`).
5. Run [scripts/db/enable-system-role-login.sql](../scripts/db/enable-system-role-login.sql) with a different generated password. Store it as part of `DATABASE_SYSTEM_URL` (transaction pooler, user `salon_system.<project-ref>`). Without it, sign-in, onboarding and platform admin can't connect.
6. Run `prisma db seed` (permission catalog).
7. Start the API. With `NODE_ENV=production` it refuses to start if `DATABASE_URL` can bypass RLS.

## Migrations

- Created locally with `pnpm db:migrate` (`prisma migrate dev`), reviewed in the PR like code. Hand-written SQL (RLS, grants, CHECKs, triggers) goes in the same file, under the generated part.
- Applied **only** by the pipeline with `prisma migrate deploy`, before the new API version receives traffic.
- **Expand → migrate → contract** for breaking changes: add new columns/tables (compatible with the running version), deploy code that uses them, backfill, and drop the old ones in a later release. Never rename or drop in the same release that stops using something.
- Nobody runs migrations against production by hand. `prisma migrate dev`, `db push` and `migrate reset` are never pointed at staging or production.

## Release pipeline (Phase 1)

```
PR → CI (lint, types, tests, e2e with RLS, builds) → merge to main
   → build API image + web build → migrate staging → deploy staging → smoke tests
   → tag vX.Y.Z → approval → migrate production → deploy API (rolling) → deploy web → smoke tests
```

### API image (GitHub Actions → GHCR → Render)

The API is never built on the host that runs it: type-checking the generated Prisma client needs about 1 GB of memory, more than small instances have (Render's 512 MiB plans run out). [deploy-api.yml](../.github/workflows/deploy-api.yml) runs after CI passes on `main`, or by hand:

1. Builds the image on the runner and pushes `ghcr.io/<owner>/<repo>-api:sha-<commit>` and `:latest`.
2. Runs `prisma migrate deploy` with the `MIGRATION_DATABASE_URL` secret (skipped when the secret is unset).
3. Calls the `RENDER_DEPLOY_HOOK_URL` secret (and `RENDER_WORKER_DEPLOY_HOOK_URL`, if set) with `imgURL` pinned to that commit's image.

Render setup, once per service:

- **New → Web Service → Existing image**, image `ghcr.io/<owner>/<repo>-api:latest`. The package is private: add a registry credential (a GitHub token with `read:packages`), or make the package public.
- Health check path `/api/v1/health/ready`; the API listens on Render's `PORT`.
- Environment variables from [Configuration per environment](#configuration-per-environment). The service does not need `MIGRATION_DATABASE_URL`.
- Copy **Settings → Deploy Hook** into the repository secret `RENDER_DEPLOY_HOOK_URL`, and turn off auto-deploy so only the workflow deploys.

With `JOBS_IN_API=false`, run the jobs in a **Background Worker** from the same image, with start command `node dist/worker.js`.

Health probes: liveness `GET /api/v1/health`, readiness `GET /api/v1/health/ready` (the instance takes traffic only when the database is reachable).

## Observability

- Structured JSON logs to stdout, collected by the hosting platform, then forwarded to a log service (e.g. Better Stack or Grafana Loki) in Phase 1.
- Every log line and error response carries `requestId`. Support asks users for the reference shown in the UI.
- Error tracking (Sentry, self-hosted or SaaS, with PII scrubbing) is added with the first staging deploy.
- Uptime checks on both health endpoints.

## Backups and recovery

- Supabase daily backups (Pro); enable PITR before onboarding paying tenants.
- Quarterly restore drill into a scratch project, verified with the isolation test suite.
- Per-tenant export (`GET /data-export`, Phase 7) gives a business its data as CSV files with receipts, for offboarding and targeted recovery. It runs in one request (two-minute transaction timeout, 200 MB of files); very large tenants will need the Phase 8 worker.
- Uploaded files are not in the database backup: enable versioning or a backup for the storage bucket (or the `STORAGE_LOCAL_DIR` volume).
