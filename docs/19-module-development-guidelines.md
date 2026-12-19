# 19 — Module Development Guidelines

How to add a business module (e.g. `branches` in Phase 1, `customers` in Phase 2) from schema to screen. Follow the steps in order. Each step should leave CI green.

## 1. Design first (in the PR description or the module's doc section)

- Which tables does the module **own**? Check [06](06-database-design.md) and update it.
- Which modules does it depend on? Update the table in [10](10-backend-architecture.md). No cycles.
- Endpoints and permission keys. Update [08](08-authentication-authorization.md)'s matrix and [11](11-api-standards.md) conventions.
- Business rules and invariants, written as testable statements.

## 2. Database

1. Add models to `apps/api/prisma/schema.prisma`, following the conventions: UUIDv7 id, `tenantId`, `@@unique([tenantId, id])` if referenced, composite relations to tenant-owned parents, `@db.Timestamptz(6)`, money as `@db.Decimal(14, 2)`, `@@map` / `@map` to snake_case.
2. `pnpm db:migrate --name <module>_<change>` (needs the local DB).
3. **Append to the generated migration SQL** (same file):

   ```sql
   GRANT SELECT, INSERT, UPDATE, DELETE ON "customers" TO salon_app;  -- only what is needed
   ALTER TABLE "customers" ENABLE ROW LEVEL SECURITY;
   CREATE POLICY "tenant_isolation" ON "customers" TO salon_app
     USING ("tenant_id" = (SELECT app_current_tenant_id()))
     WITH CHECK ("tenant_id" = (SELECT app_current_tenant_id()));
   -- CHECK constraints, exclusion constraints, triggers as needed
   ```

4. Add the table to `test/tenant-isolation.e2e-spec.ts` (sees nothing without context; can't read or write across tenants).
5. New permission keys go in `packages/shared/src/permissions.ts`, added to the role definitions in `roles.ts`. The seed upserts them.

## 3. API module

```
apps/api/src/modules/customers/
├── customers.module.ts          imports, providers, exports (public surface only)
├── customers.controller.ts      HTTP mapping, decorators, Swagger
├── customers.service.ts         business rules, transactions
├── dto/
│   ├── create-customer.dto.ts
│   ├── update-customer.dto.ts   PartialType(CreateCustomerDto)
│   ├── list-customers.query.ts  extends PaginationQueryDto; sort allow-list; filters
│   └── customer-response.dto.ts
├── customers.mapper.ts          Prisma model → response DTO
├── customers.service.spec.ts
└── (customers.events.ts)        domain events this module emits
```

Controller skeleton:

```ts
@ApiTags('Customers')
@ApiBearerAuth('access-token')
@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @RequirePermissions('customers.view')
  list(@Query() query: ListCustomersQuery) {
    return this.customers.list(query); // returns PaginatedResult<CustomerResponseDto>
  }

  @Post()
  @RequirePermissions('customers.manage')
  create(@Body() dto: CreateCustomerDto) {
    return this.customers.create(dto);
  }
}
```

Service skeleton:

```ts
@Injectable()
export class CustomersService {
  constructor(private readonly prisma: PrismaService) {}

  list(query: ListCustomersQuery) {
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      const where = { tenantId, deletedAt: null /* + filters */ };
      const [rows, total] = await Promise.all([
        tx.customer.findMany({
          where,
          skip: query.skip,
          take: query.pageSize,
          orderBy: { [query.sort]: query.order },
        }),
        tx.customer.count({ where }),
      ]);
      return PaginatedResult.of(rows.map(toCustomerDto), total, query);
    });
  }
}
```

Rules:

- Register the module in `app.module.ts` under "Feature modules".
- Only inject another module's **exported service**, never its tables through Prisma.
- Writes that need atomicity across modules: the calling service opens `withTenant` and passes `tx` into the other module's method (which accepts an optional `tx`).
- Sensitive actions write an audit entry (Phase 1+ `AuditService.record(tx, …)`).
- Emit domain events after commit for side effects (notifications, analytics).

## 4. Tests

- Service unit tests: business rules, edge cases, permission-independent logic.
- e2e: happy path, validation failure (400 with details), missing permission (403), other tenant's id (404), conflicts (409).
- Isolation test entries for new tables.

## 5. Web feature

```
apps/web/src/features/customers/
├── api/use-customers.ts         useCustomers(params), useCustomer(id), useCreateCustomer()
├── schemas/customer-schema.ts   Zod (mirrors the DTO for fast feedback)
├── components/
│   ├── customers-table.tsx
│   ├── customer-form.tsx
│   └── customer-detail.tsx
└── types.ts
apps/web/src/app/(dashboard)/customers/
├── page.tsx                     composes feature components
├── loading.tsx
└── [id]/page.tsx
```

- Add or enable the navigation item in `config/navigation.ts` (set `phase`, `permission`). Bump `CURRENT_PHASE` when the phase ships.
- Loading, empty and error states; mobile layout at 360 px; confirmation for destructive actions; toasts for success.
- Component tests for forms; a Playwright journey for the module's critical flow.

## 6. Documentation

Update in the same PR: the module table (10), entities (06/07 diagrams), permissions matrix (08), roadmap status (15), and any ADR if a decision was made (20).

## Review checklist

- [ ] Tables: tenant_id, composite FKs, indexes, RLS + policy + GRANT, isolation test.
- [ ] Endpoints: permissions, DTO validation, response DTOs, Swagger, error cases.
- [ ] Transactions around multi-row writes; no cross-module table access.
- [ ] Audit entries for sensitive actions; no PII in logs.
- [ ] UI states, accessibility, responsive; strings ready for i18n.
- [ ] Docs updated.
