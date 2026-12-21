-- Migration: phase7_finance_analytics (Phase 7)
-- Generated part: prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma
-- CreateEnum
CREATE TYPE "expense_payment_method" AS ENUM ('CASH', 'CARD', 'BANK_TRANSFER', 'CHEQUE', 'OTHER');

-- CreateEnum
CREATE TYPE "expense_status" AS ENUM ('ACTIVE', 'VOID');

-- CreateTable
CREATE TABLE "expense_categories" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(255),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "expense_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expenses" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "expense_date" DATE NOT NULL,
    "description" VARCHAR(255) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "payment_method" "expense_payment_method" NOT NULL DEFAULT 'CASH',
    "payee" VARCHAR(150),
    "reference" VARCHAR(100),
    "notes" VARCHAR(1000),
    "status" "expense_status" NOT NULL DEFAULT 'ACTIVE',
    "created_by_id" UUID,
    "created_by_name" VARCHAR(150),
    "voided_at" TIMESTAMPTZ(6),
    "voided_by_id" UUID,
    "voided_by_name" VARCHAR(150),
    "void_reason" VARCHAR(255),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_attachments" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "expense_id" UUID NOT NULL,
    "storage_key" VARCHAR(255) NOT NULL,
    "file_name" VARCHAR(200) NOT NULL,
    "content_type" VARCHAR(100) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "uploaded_by_id" UUID,
    "uploaded_by_name" VARCHAR(150),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expense_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "expense_categories_tenant_id_id_key" ON "expense_categories"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "expenses_tenant_id_branch_id_expense_date_idx" ON "expenses"("tenant_id", "branch_id", "expense_date");

-- CreateIndex
CREATE INDEX "expenses_tenant_id_expense_date_idx" ON "expenses"("tenant_id", "expense_date");

-- CreateIndex
CREATE INDEX "expenses_tenant_id_category_id_idx" ON "expenses"("tenant_id", "category_id");

-- CreateIndex
CREATE UNIQUE INDEX "expenses_tenant_id_id_key" ON "expenses"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "expense_attachments_tenant_id_expense_id_idx" ON "expense_attachments"("tenant_id", "expense_id");

-- CreateIndex
CREATE UNIQUE INDEX "expense_attachments_tenant_id_id_key" ON "expense_attachments"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "expense_attachments_storage_key_key" ON "expense_attachments"("storage_key");

-- CreateIndex
CREATE INDEX "stock_movements_tenant_id_business_date_idx" ON "stock_movements"("tenant_id", "business_date");

-- AddForeignKey
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_tenant_id_category_id_fkey" FOREIGN KEY ("tenant_id", "category_id") REFERENCES "expense_categories"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_attachments" ADD CONSTRAINT "expense_attachments_tenant_id_expense_id_fkey" FOREIGN KEY ("tenant_id", "expense_id") REFERENCES "expenses"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =============================================================================
-- Hand-written part (docs/19-module-development-guidelines.md): constraints,
-- state guards, grants, row-level security, permissions.
--
-- Reports and the dashboard own no tables: they read the Phase 3–6 ledgers
-- live (ADR-020). Materialised views would not carry row-level security, and
-- summary tables would need the job runner of Phase 8 to stay fresh.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Constraints
-- -----------------------------------------------------------------------------

ALTER TABLE "expense_categories"
  ADD CONSTRAINT "expense_categories_name_present" CHECK (length(btrim("name")) > 0);
-- Names are unique per business, ignoring case (409).
CREATE UNIQUE INDEX "expense_categories_tenant_id_lower_name_key"
  ON "expense_categories" ("tenant_id", lower("name"));

ALTER TABLE "expenses"
  ADD CONSTRAINT "expenses_amount" CHECK ("amount" > 0),
  ADD CONSTRAINT "expenses_description_present" CHECK (length(btrim("description")) > 0),
  -- A voided expense says when, by whom and why; an active one has none of it.
  ADD CONSTRAINT "expenses_void" CHECK (
    ("status"::text = 'VOID') = ("voided_at" IS NOT NULL) AND
    ("status"::text = 'VOID') = ("void_reason" IS NOT NULL));

ALTER TABLE "expense_attachments"
  ADD CONSTRAINT "expense_attachments_size" CHECK ("size_bytes" > 0),
  ADD CONSTRAINT "expense_attachments_sha256" CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "expense_attachments_type" CHECK (
    "content_type" IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  ADD CONSTRAINT "expense_attachments_file_name_present" CHECK (length(btrim("file_name")) > 0);

-- -----------------------------------------------------------------------------
-- 2. State guards (fire for every role, the schema owner included)
-- -----------------------------------------------------------------------------

-- An expense changes until it is voided; voiding is final. Who recorded it
-- and when never change.
CREATE OR REPLACE FUNCTION expenses_guard_update() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status::text = 'VOID' THEN
    RAISE EXCEPTION 'expense % was voided: it cannot change', OLD.id
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.created_by_id IS DISTINCT FROM OLD.created_by_id OR
     NEW.created_by_name IS DISTINCT FROM OLD.created_by_name OR
     NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'expense % keeps who recorded it and when', OLD.id
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "expenses_guard_update"
  BEFORE UPDATE ON "expenses"
  FOR EACH ROW EXECUTE FUNCTION expenses_guard_update();

-- Receipts never change; they are added and removed only while the expense is active.
CREATE TRIGGER "expense_attachments_append_only"
  BEFORE UPDATE ON "expense_attachments"
  FOR EACH ROW EXECUTE FUNCTION financial_row_append_only();

CREATE OR REPLACE FUNCTION expense_attachments_guard_expense() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  row_tenant uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.tenant_id ELSE NEW.tenant_id END;
  row_expense uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.expense_id ELSE NEW.expense_id END;
BEGIN
  IF EXISTS (SELECT 1 FROM "expenses" e
              WHERE e.tenant_id = row_tenant AND e.id = row_expense AND e.status::text = 'VOID') THEN
    RAISE EXCEPTION 'expense % was voided: its receipts cannot change', row_expense
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;

CREATE TRIGGER "expense_attachments_guard_expense"
  BEFORE INSERT OR DELETE ON "expense_attachments"
  FOR EACH ROW EXECUTE FUNCTION expense_attachments_guard_expense();

-- -----------------------------------------------------------------------------
-- 3. Runtime role (salon_app): least privilege. Categories and expenses are
--    retired or voided, never deleted; a receipt file can be removed.
-- -----------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE ON "expense_categories"  TO salon_app;
GRANT SELECT, INSERT, UPDATE ON "expenses"            TO salon_app;
GRANT SELECT, INSERT, DELETE ON "expense_attachments" TO salon_app;

-- Supabase Data API roles get nothing (no-op on plain PostgreSQL).
DO $$
DECLARE
  api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', api_role);
    END IF;
  END LOOP;
END
$$;

-- -----------------------------------------------------------------------------
-- 4. Row-level security: every new table is tenant-owned.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['expense_categories', 'expenses', 'expense_attachments'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY "tenant_isolation" ON %I TO salon_app '
      'USING ("tenant_id" = (SELECT app_current_tenant_id())) '
      'WITH CHECK ("tenant_id" = (SELECT app_current_tenant_id()))', t);
  END LOOP;
END
$$;

-- -----------------------------------------------------------------------------
-- 5. Phase 7 permissions for businesses created before this release (same
--    one-off approach as Phases 2–6; the Business Owner needs no rows).
-- -----------------------------------------------------------------------------
INSERT INTO "permissions" ("id", "key", "scope", "description", "created_at", "updated_at")
SELECT gen_random_uuid(), p.key, 'TENANT', p.description, now(), now()
FROM (VALUES
  ('expenses.view', 'View expenses and their receipts at accessible branches'),
  ('expenses.manage', 'Record, change and void expenses, attach receipts, manage expense categories'),
  ('reports.financial.view', 'View profit and loss, staff costs, stock valuation and expense reports'),
  ('reports.export', 'Download the reports you can see as CSV or Excel files'),
  ('data.export', 'Download a complete copy of the business''s data')
) AS p(key, description)
ON CONFLICT ("key") DO NOTHING;

-- Administrators and accountants record expenses and read every report;
-- branch managers record their branches' expenses and export their reports.
-- The full data export stays with the Business Owner.
INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT r."tenant_id", r."id", p."id"
FROM "roles" r
JOIN "permissions" p ON p."key" IN (
  'expenses.view', 'expenses.manage', 'reports.financial.view', 'reports.export')
WHERE r."is_system" AND r."key" IN ('business-admin', 'accountant')
ON CONFLICT DO NOTHING;

INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT r."tenant_id", r."id", p."id"
FROM "roles" r
JOIN "permissions" p ON p."key" IN ('expenses.view', 'expenses.manage', 'reports.export')
WHERE r."is_system" AND r."key" = 'branch-manager'
ON CONFLICT DO NOTHING;
