# 11 — API Standards

These rules apply to every endpoint. The envelope, error format, request id and versioning are already implemented in Phase 0. The shared TypeScript types live in [api.ts](../packages/shared/src/api.ts).

## URLs

- Base: `/api/v1`. The version is in the URI and applies per handler (`@Version('2')` only where a breaking change happens).
- Resources are **plural, kebab-case nouns**: `/customers`, `/service-categories`, `/purchase-orders`.
- Nested routes only for strict ownership, at most one level: `/appointments/:id/services`. Otherwise filter: `/appointments?customerId=…`.
- IDs are UUIDs and are validated (`ParseUUIDPipe`); a malformed id → 400, an unknown id → 404.
- Actions that aren't CRUD use a sub-resource verb, with `POST`: `/appointments/:id/cancel`, `/invoices/:id/void`, `/auth/refresh`.
- Platform-staff endpoints live under `/platform/...`.
- **Tenant is never in the URL.** It comes from the access token ([05-multi-tenancy-design.md](05-multi-tenancy-design.md)). Branch is a filter or body field, checked against branch access.

| Method                      | Use                   | Success                               |
| --------------------------- | --------------------- | ------------------------------------- |
| GET `/things`               | List (paginated)      | 200 `{ data: [...], meta }`           |
| GET `/things/:id`           | Read one              | 200 `{ data }`                        |
| POST `/things`              | Create                | 201 `{ data }` (the created resource) |
| PATCH `/things/:id`         | Partial update        | 200 `{ data }`                        |
| DELETE `/things/:id`        | Delete or soft delete | 204, no body                          |
| POST `/things/:id/<action>` | State transition      | 200 `{ data }`                        |

`PUT` isn't used. Partial updates with `PATCH` are explicit about which fields change.

## Request and response bodies

- JSON, `camelCase` property names.
- **Request DTOs** are classes with `class-validator` decorators, one per operation (`CreateBranchDto`, `UpdateBranchDto = PartialType(CreateBranchDto)`). Unknown properties → 400. Never accept `tenantId`, `id`, `createdAt` or audit fields from the client.
- **Response DTOs** are explicit. Never return Prisma entities directly, because that leaks columns like `passwordHash` or `deletedAt`. Map in the service or with a `toDto()` function.
- Money: **string** decimal plus currency, `{ "amount": "2500.00", "currency": "LKR" }`. Never a JSON number.
- Timestamps: ISO 8601 UTC with `Z` (`2026-12-19T04:30:00.000Z`). Date-only values (birthday, payroll period): `YYYY-MM-DD`. Local times of day (opening hours): `HH:mm`, interpreted in the branch timezone.
- Phone numbers: E.164 (`+94771234567`).
- Enums: `UPPER_SNAKE_CASE` strings, matching the database enums.
- Nulls: absent optional values are `null` in responses (not omitted), so the shape is stable.

### Success envelope

```json
{ "data": { "id": "0193f0c4-…", "name": "Colombo 07" } }
```

Paginated lists:

```json
{
  "data": [{ "id": "…" }],
  "meta": { "page": 2, "pageSize": 20, "totalItems": 134, "totalPages": 7 }
}
```

Controllers return the plain object, or `PaginatedResult.of(items, total, query)`. The `ResponseEnvelopeInterceptor` wraps it.

### Error envelope

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": { "email": ["email must be an email"], "address.city": ["city must be a string"] },
    "requestId": "6f1c…",
    "timestamp": "2026-12-19T04:30:00.000Z",
    "path": "/api/v1/branches"
  }
}
```

| HTTP | `code`                | When                                                                                                                              |
| ---- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 400  | `VALIDATION_FAILED`   | DTO validation failed (`details` present)                                                                                         |
| 400  | `BAD_REQUEST`         | Malformed request otherwise                                                                                                       |
| 401  | `UNAUTHENTICATED`     | Missing, invalid or expired token                                                                                                 |
| 403  | `FORBIDDEN`           | Authenticated but lacks permission or branch access, or no active tenant                                                          |
| 404  | `NOT_FOUND`           | Unknown route or resource. **Also used for resources in another tenant**, which never return 403, to avoid confirming they exist. |
| 409  | `CONFLICT`            | Unique violation, stale update, state conflict (e.g. cancelling a completed appointment)                                          |
| 422  | `UNPROCESSABLE`       | Valid shape but breaks a business rule (e.g. booking outside opening hours)                                                       |
| 429  | `RATE_LIMITED`        | Throttled                                                                                                                         |
| 503  | `SERVICE_UNAVAILABLE` | Dependency down (readiness)                                                                                                       |
| 500  | `INTERNAL_ERROR`      | Anything unexpected. The message is always generic; details go to the logs under `requestId`.                                     |

Business-rule errors may add a more specific machine code in `details._reason` (e.g. `["SLOT_TAKEN"]`) so the UI can react without parsing messages.

## Lists: pagination, sorting, filtering, search

Query parameters (base class [pagination.dto.ts](../apps/api/src/common/dto/pagination.dto.ts)):

| Param      | Default                            | Rule                                                                                                                                                                                          |
| ---------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `page`     | 1                                  | ≥ 1                                                                                                                                                                                           |
| `pageSize` | 20                                 | 1–100                                                                                                                                                                                         |
| `sort`     | per endpoint (usually `createdAt`) | Must be in the endpoint's **allow-list**; never passed through to SQL                                                                                                                         |
| `order`    | `desc`                             | `asc` / `desc`                                                                                                                                                                                |
| `search`   | none                               | ≤ 100 characters. Each endpoint documents which fields it searches (e.g. customer name, phone)                                                                                                |
| Filters    | none                               | Named, typed params: `status=ACTIVE`, `branchId=…`, `from=2026-12-01&to=2026-12-31` (dates in the tenant timezone). Multi-value filters as repeated params: `status=BOOKED&status=CONFIRMED`. |

Offset pagination is the default. High-volume feeds (audit log, stock movements) use **cursor** pagination (`cursor`, `limit`, `meta.nextCursor`) instead.

## Concurrency and idempotency

- Editable resources expose `updatedAt`. Clients send it back as `If-Unmodified-Since` or `expectedUpdatedAt`; a mismatch → 409. Required for appointments, settings and price lists from Phase 2.
- `POST` endpoints that move money require an `Idempotency-Key` header (Phase 3): `POST /sales/invoices` (checkout), `/sales/invoices/:id/payments`, `/:id/void` and `/:id/refunds`; and, since Phase 6, those that move stock: `POST /inventory/goods-receipts`, `/inventory/adjustments` and `/inventory/transfers`.
  - The key is 8–100 characters of `A–Z a–z 0–9 _ . : -` (the web app sends a UUID per attempt). Missing or malformed → 400.
  - The key is stored with the operation's scope and a SHA-256 of the request body, **in the same transaction** as the work, so a crash can't leave a key without its result (or a result without its key).
  - A retry with the same key and body returns the original result (same status code, same invoice); nothing is charged twice. The same key with a different body or on another operation → 422 `IDEMPOTENCY_KEY_REUSED`.
  - A request that failed (4xx/5xx) stores nothing, so the client may retry with the same key after fixing the input.
- Checkout sends the total the till showed as `expectedTotal`; if the server prices the cart differently (a price changed meanwhile) → 409 `TOTAL_CHANGED` and nothing is issued.

## Authentication headers

- `Authorization: Bearer <access token>` on every non-public endpoint.
- `x-request-id` (optional) for client correlation; always returned.

## Documentation

- Every controller has `@ApiTags`. Every handler has `@ApiOperation({ summary })`. The Swagger CLI plugin derives schemas from DTOs and their JSDoc.
- Document error responses that clients must handle (`@ApiConflictResponse`, …).
- Swagger UI: `http://localhost:4000/api/docs`. OpenAPI JSON: `/api/docs-json`. The web app can generate typed clients from it later (Phase 1 decision: `openapi-typescript`).

## Deprecation

When a v2 handler ships, the v1 handler responds with `Deprecation: true` and `Sunset: <date>` headers for at least 90 days before removal.
