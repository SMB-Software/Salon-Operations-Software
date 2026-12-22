# 13 — Security Guidelines

Target: OWASP ASVS Level 2. These rules are mandatory for every change. "Implemented" means the control exists in code today.

## Tenant isolation

See [05-multi-tenancy-design.md](05-multi-tenancy-design.md). Never:

- accept a tenant id from a client,
- query tenant-owned tables outside `withTenant` / `withCurrentTenant`,
- connect the API as a role that bypasses RLS. The boot check refuses this in production (**implemented**),
- add a tenant-owned table without RLS, a `tenant_isolation` policy and a narrow `GRANT`.

A resource from another tenant returns **404**, not 403.

## Authentication and sessions (Phase 1)

| Control             | Rule                                                                                                                                                                             |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Password storage    | argon2id (m=19 MiB, t=2, p=1). Never log or return hashes.                                                                                                                       |
| Password policy     | ≥ 10 characters, blocked if in a common-password list, no forced rotation.                                                                                                       |
| Brute force         | Per-IP and per-account throttling on sign-in and reset; progressive delay after 5 failures; generic error messages.                                                              |
| Tokens              | Access JWT 15 min in memory; refresh token opaque, hashed at rest, `HttpOnly; Secure; SameSite=Strict`, rotated with reuse detection ([08](08-authentication-authorization.md)). |
| Account enumeration | Sign-in, forgot-password and invite responses don't reveal whether an email exists.                                                                                              |
| Session revocation  | Sign out everywhere; password reset and role changes revoke sessions.                                                                                                            |
| Email links         | Single-use, hashed, short expiry (reset 30 min, verify 24 h, invite 72 h).                                                                                                       |

## Authorization

- Global deny-by-default auth guard (Phase 1). `@Public()` is an explicit, reviewed exception.
- `@RequirePermissions()` on every non-public handler. Code review rejects handlers without it.
- Services check record-level rules: branch access, ownership, and business invariants.
- Platform staff have no standing access to tenant data (support sessions only).

## Input and output

| Threat                        | Control                                                                                                                                                                                                                                                                                          | Status                            |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- |
| Malformed / unexpected input  | Global `ValidationPipe` with whitelist + `forbidNonWhitelisted` + transform                                                                                                                                                                                                                      | Implemented                       |
| SQL injection                 | Prisma query builder; raw SQL only through tagged templates (`$queryRaw\`…${value}\``), never `$queryRawUnsafe` with input. Sort fields come from allow-lists.                                                                                                                                   | Implemented (convention + review) |
| XSS                           | React escapes output. `dangerouslySetInnerHTML` is banned unless content is sanitised server-side. API responses are JSON only.                                                                                                                                                                  | By design                         |
| Security headers              | `helmet()` (CSP for API responses, `nosniff`, frame denial, HSTS behind TLS), `x-powered-by` disabled                                                                                                                                                                                            | Implemented                       |
| CORS                          | Explicit allow-list from `CORS_ORIGINS`; credentials allowed only for those origins                                                                                                                                                                                                              | Implemented                       |
| CSRF                          | Bearer tokens for API calls; refresh cookie `SameSite=Strict` + `Origin` check                                                                                                                                                                                                                   | Phase 1                           |
| Rate limiting                 | `@nestjs/throttler` global, per IP (`TRUST_PROXY` behind a load balancer)                                                                                                                                                                                                                        | Implemented                       |
| Error leakage                 | Unknown errors → generic 500 with request id; details only in logs. Health checks don't expose hostnames.                                                                                                                                                                                        | Implemented                       |
| Header injection in logs      | Incoming `x-request-id` accepted only if it matches `[A-Za-z0-9._-]{8,128}`                                                                                                                                                                                                                      | Implemented                       |
| File uploads                  | Through the API only: 5 MB and one file per request, type decided by content (magic bytes), generated storage keys under the tenant, private storage, short-lived HMAC-signed links served with `CSP: sandbox` and `nosniff` ([ADR-021](20-architecture-decisions.md#adr-021-file-storage-port)) | Implemented (Phase 7)             |
| Mass assignment               | Separate Create/Update DTOs; never spread a request body into Prisma                                                                                                                                                                                                                             | Convention                        |
| Spreadsheet formula injection | CSV/XLSX report exports prefix cells starting with `=`, `+`, `-`, `@`, tab or CR with `'` (OWASP); XLSX cells are written as inline strings                                                                                                                                                      | Implemented (Phase 7)             |

## Secrets and configuration

- Secrets only in environment variables, validated at boot (`env.schema.ts`). `.env*` files are git-ignored. Only `.env.example` files are committed, and they contain dev-only placeholder values.
- The browser receives only `NEXT_PUBLIC_*` values, which are never secrets. **No Supabase keys of any kind reach the browser.** The `service_role` key isn't used by this system at all.
- Database roles: `postgres` (migrations only, via CI), `salon_app` (runtime, RLS), `salon_system` (sign-in, invitations, onboarding and platform administration only). Each environment has distinct passwords, rotated at least yearly and immediately when staff leave.
- Production secrets live in the hosting platform's secret store. Developers don't have production database credentials by default.

## Webhooks and public messaging endpoints (Phase 8)

- `POST /webhooks/whatsapp` accepts only calls signed by Meta (`X-Hub-Signature-256`, HMAC-SHA256 of the **raw** body with `WHATSAPP_APP_SECRET`, compared in constant time); the subscription check echoes the challenge only for `WHATSAPP_VERIFY_TOKEN`.
- `POST /webhooks/sms` requires the shared secret `SMS_WEBHOOK_SECRET` (≥ 24 characters) in `x-webhook-secret`.
- `POST /messaging/unsubscribe` takes an HMAC-signed token naming the business, client and channel (`MESSAGE_LINK_SECRET`); it can only turn marketing off, is rate-limited, and the web page asks for a click (mail scanners open links).
- Receipts only move a message forward (`SENT` → `DELIVERED` → `READ`); they cannot resend or rewrite one. Logs mask phone numbers and email addresses.

## Public booking and payment notices (Phase 9)

- The public booking API (`/public/booking/:slug/...`) runs as an online-booking **service principal** confined to the business, with no permissions ([ADR-023](20-architecture-decisions.md#adr-023-public-booking-runs-as-a-service-principal-deposits-behind-a-payment-gateway-port)). It reveals only what a client needs: branch names, addresses and phones, services offered online with prices and staff names as the business entered them, and free start times (never who is booked). Unknown, suspended and closed businesses answer the same 404.
- Rate limits per address (browsing 120 a minute; bookings, cancellations and waitlist joins 10 per 10 minutes), a honeypot field, at most 3 upcoming online bookings per mobile number, and the booking window. The client's link is an HMAC-signed token in the request body (`BOOKING_LINK_SECRET`); the web page sets `referrer: no-referrer`.
- `POST /webhooks/payments/:driver` accepts only notices signed by the configured provider (PayHere `md5sig` with the merchant secret; the test gateway's HMAC). Amount and currency must match the deposit; repeated notices change nothing. The browser's return to our page confirms nothing. The test gateway is refused in production.
- Card details are entered only on the provider's hosted page; we store the provider's payment id, never card data (no PCI scope beyond SAQ A).

## Data protection (Sri Lanka PDPA No. 9 of 2022)

- **Minimise**: collect only what a module needs. Allergy and treatment notes are sensitive: restrict them by permission.
- **Consent**: marketing consent per channel, with timestamp and source (Phase 2), and a **separate consent to appointment messages** per channel (Phase 8); both default to no. A message is planned only on a channel the client agreed to for its purpose (else it is logged as not sent, with the reason), consent is checked again just before sending, and the database refuses to send without it. Every marketing message carries a way out: replying STOP (SMS, WhatsApp) or a signed unsubscribe link (email), both withdrawing marketing consent at once and audited (actor: the client).
- **Rights**: the business owner can export all of the business's data (`GET /data-export`, `data.export`, owner only, audited, three per hour); the ZIP holds personal data and the settings page says so. **Deferred**: a per-customer access request (one client's records) and erasure or anonymisation on request; until then an owner handles a request with the client screens and the full export. Financial records keep the minimum legally required fields.
- **Exports**: every report and expense export needs `reports.export` on top of the report's own permission and is audited (`report.exported`, with the report, range, format and row count).
- **Logs**: no personal data, tokens, passwords or request bodies. Identify subjects by id.
- **Breach response**: audit log and request ids let us scope incidents quickly. Document the notification procedure before production launch.

## Audit logging (Phase 1)

Append-only `audit_logs`: actor, tenant, action, entity type and id, before/after JSON (with secrets redacted), request id, IP, user agent, timestamp. `salon_app` gets `INSERT, SELECT` only, never `UPDATE` or `DELETE`. Logged events include role and permission changes, membership changes, settings changes, price changes, voids and refunds, stock adjustments, exports, and support-session access.

## Dependencies and supply chain

- pnpm `minimumReleaseAge: 1440` (versions must be at least 24 h old) and an explicit `onlyBuiltDependencies` allow-list for install scripts (**implemented**). `@scarf/scarf` (telemetry) is deliberately not allowed to run.
- Lockfile committed; CI installs with `--frozen-lockfile`.
- Dependabot (or Renovate) weekly, grouped by framework; `pnpm audit` in CI (non-blocking at first, then blocking for high/critical).

## Secure development checklist (per PR)

- [ ] New endpoint has `@RequirePermissions` (or a justified `@Public`).
- [ ] Tenant data accessed via `withTenant` / `withCurrentTenant` only.
- [ ] New table has RLS, a policy, a narrow GRANT, and is added to the isolation test.
- [ ] DTOs validate every field; responses are mapped DTOs.
- [ ] No secrets, personal data or tokens in logs or error messages.
- [ ] Sensitive actions write an audit log entry.
