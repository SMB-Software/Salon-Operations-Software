-- Migration: phase4_employee_compensation (Phase 4)
-- Generated part: prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma
-- CreateEnum
CREATE TYPE "commission_item_type" AS ENUM ('SERVICE', 'CUSTOM');

-- CreateEnum
CREATE TYPE "commission_calc_type" AS ENUM ('PERCENT', 'FIXED');

-- CreateEnum
CREATE TYPE "commission_kind" AS ENUM ('COMMISSION', 'TIP', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "contribution_kind" AS ENUM ('EMPLOYEE_DEDUCTION', 'EMPLOYER_CONTRIBUTION');

-- CreateEnum
CREATE TYPE "salary_item_type" AS ENUM ('EARNING', 'DEDUCTION');

-- CreateEnum
CREATE TYPE "advance_status" AS ENUM ('OPEN', 'SETTLED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "payroll_status" AS ENUM ('DRAFT', 'APPROVED', 'LOCKED');

-- CreateEnum
CREATE TYPE "payroll_item_type" AS ENUM ('EARNING', 'DEDUCTION', 'EMPLOYER_CONTRIBUTION');

-- CreateEnum
CREATE TYPE "payroll_item_category" AS ENUM ('BASIC', 'ALLOWANCE', 'COMMISSION', 'TIPS', 'STATUTORY', 'ADVANCE', 'OTHER');

-- CreateTable
CREATE TABLE "commission_rules" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "item_type" "commission_item_type" NOT NULL,
    "employee_id" UUID,
    "service_id" UUID,
    "category_id" UUID,
    "calc_type" "commission_calc_type" NOT NULL,
    "rate" DECIMAL(7,4),
    "fixed_amount" DECIMAL(14,2),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "commission_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commission_rule_tiers" (
    "tenant_id" UUID NOT NULL,
    "rule_id" UUID NOT NULL,
    "from_amount" DECIMAL(14,2) NOT NULL,
    "rate" DECIMAL(7,4) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "commission_rule_tiers_pkey" PRIMARY KEY ("tenant_id","rule_id","from_amount")
);

-- CreateTable
CREATE TABLE "commissions" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "kind" "commission_kind" NOT NULL,
    "earned_on" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "base_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "invoice_id" UUID,
    "invoice_number" VARCHAR(40),
    "invoice_item_id" UUID,
    "credit_note_id" UUID,
    "rule_id" UUID,
    "rule_name" VARCHAR(100),
    "calc_type" "commission_calc_type",
    "rate" DECIMAL(7,4),
    "fixed_amount" DECIMAL(14,2),
    "tiered" BOOLEAN NOT NULL DEFAULT false,
    "reverses_id" UUID,
    "description" VARCHAR(255) NOT NULL,
    "settled_payroll_id" UUID,
    "created_by_id" UUID,
    "created_by_name" VARCHAR(150),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "commissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salary_structures" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "effective_from" DATE NOT NULL,
    "basic_salary" DECIMAL(14,2) NOT NULL,
    "statutory_applies" BOOLEAN NOT NULL DEFAULT true,
    "notes" VARCHAR(255),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "salary_structures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salary_structure_items" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "structure_id" UUID NOT NULL,
    "type" "salary_item_type" NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "statutory" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "salary_structure_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_contribution_rules" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "kind" "contribution_kind" NOT NULL,
    "rate" DECIMAL(7,4) NOT NULL,
    "includes_commission" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "payroll_contribution_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_advances" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "issued_on" DATE NOT NULL,
    "reason" VARCHAR(255) NOT NULL,
    "installment_amount" DECIMAL(14,2),
    "recovered_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "status" "advance_status" NOT NULL DEFAULT 'OPEN',
    "created_by_id" UUID,
    "created_by_name" VARCHAR(150),
    "cancelled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "employee_advances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_periods" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "status" "payroll_status" NOT NULL DEFAULT 'DRAFT',
    "currency_code" CHAR(3) NOT NULL,
    "total_gross" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total_deductions" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total_net" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total_employer" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "calculated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved_at" TIMESTAMPTZ(6),
    "approved_by_id" UUID,
    "approved_by_name" VARCHAR(150),
    "locked_at" TIMESTAMPTZ(6),
    "locked_by_id" UUID,
    "locked_by_name" VARCHAR(150),
    "created_by_id" UUID,
    "created_by_name" VARCHAR(150),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "payroll_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payrolls" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "period_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "employee_name" VARCHAR(150) NOT NULL,
    "job_title" VARCHAR(100),
    "branch_id" UUID NOT NULL,
    "basic_salary" DECIMAL(14,2) NOT NULL,
    "commission_total" DECIMAL(14,2) NOT NULL,
    "tip_total" DECIMAL(14,2) NOT NULL,
    "gross_pay" DECIMAL(14,2) NOT NULL,
    "total_deductions" DECIMAL(14,2) NOT NULL,
    "employer_contributions" DECIMAL(14,2) NOT NULL,
    "net_pay" DECIMAL(14,2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "payrolls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_items" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "payroll_id" UUID NOT NULL,
    "type" "payroll_item_type" NOT NULL,
    "category" "payroll_item_category" NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "rate" DECIMAL(7,4),
    "base_amount" DECIMAL(14,2),
    "contribution_rule_id" UUID,
    "advance_id" UUID,
    "is_manual" BOOLEAN NOT NULL DEFAULT false,
    "statutory" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "commission_rules_tenant_id_is_active_idx" ON "commission_rules"("tenant_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "commission_rules_tenant_id_id_key" ON "commission_rules"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "commissions_tenant_id_employee_id_earned_on_idx" ON "commissions"("tenant_id", "employee_id", "earned_on");

-- CreateIndex
CREATE INDEX "commissions_tenant_id_branch_id_earned_on_idx" ON "commissions"("tenant_id", "branch_id", "earned_on");

-- CreateIndex
CREATE INDEX "commissions_tenant_id_invoice_id_idx" ON "commissions"("tenant_id", "invoice_id");

-- CreateIndex
CREATE INDEX "commissions_tenant_id_settled_payroll_id_idx" ON "commissions"("tenant_id", "settled_payroll_id");

-- CreateIndex
CREATE UNIQUE INDEX "commissions_tenant_id_id_key" ON "commissions"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "salary_structures_tenant_id_id_key" ON "salary_structures"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "salary_structures_tenant_id_employee_id_effective_from_key" ON "salary_structures"("tenant_id", "employee_id", "effective_from");

-- CreateIndex
CREATE INDEX "salary_structure_items_tenant_id_structure_id_idx" ON "salary_structure_items"("tenant_id", "structure_id");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_contribution_rules_tenant_id_id_key" ON "payroll_contribution_rules"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "employee_advances_tenant_id_employee_id_status_idx" ON "employee_advances"("tenant_id", "employee_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "employee_advances_tenant_id_id_key" ON "employee_advances"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_periods_tenant_id_id_key" ON "payroll_periods"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_periods_tenant_id_start_date_key" ON "payroll_periods"("tenant_id", "start_date");

-- CreateIndex
CREATE INDEX "payrolls_tenant_id_employee_id_idx" ON "payrolls"("tenant_id", "employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "payrolls_tenant_id_id_key" ON "payrolls"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "payrolls_tenant_id_period_id_employee_id_key" ON "payrolls"("tenant_id", "period_id", "employee_id");

-- CreateIndex
CREATE INDEX "payroll_items_tenant_id_payroll_id_idx" ON "payroll_items"("tenant_id", "payroll_id");

-- CreateIndex
CREATE INDEX "payroll_items_tenant_id_advance_id_idx" ON "payroll_items"("tenant_id", "advance_id");

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_tenant_id_service_id_fkey" FOREIGN KEY ("tenant_id", "service_id") REFERENCES "services"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_tenant_id_category_id_fkey" FOREIGN KEY ("tenant_id", "category_id") REFERENCES "service_categories"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_rule_tiers" ADD CONSTRAINT "commission_rule_tiers_tenant_id_rule_id_fkey" FOREIGN KEY ("tenant_id", "rule_id") REFERENCES "commission_rules"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_tenant_id_invoice_id_fkey" FOREIGN KEY ("tenant_id", "invoice_id") REFERENCES "invoices"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_tenant_id_invoice_item_id_fkey" FOREIGN KEY ("tenant_id", "invoice_item_id") REFERENCES "invoice_items"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_tenant_id_credit_note_id_fkey" FOREIGN KEY ("tenant_id", "credit_note_id") REFERENCES "credit_notes"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_tenant_id_rule_id_fkey" FOREIGN KEY ("tenant_id", "rule_id") REFERENCES "commission_rules"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_tenant_id_reverses_id_fkey" FOREIGN KEY ("tenant_id", "reverses_id") REFERENCES "commissions"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_tenant_id_settled_payroll_id_fkey" FOREIGN KEY ("tenant_id", "settled_payroll_id") REFERENCES "payrolls"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_structures" ADD CONSTRAINT "salary_structures_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_structure_items" ADD CONSTRAINT "salary_structure_items_tenant_id_structure_id_fkey" FOREIGN KEY ("tenant_id", "structure_id") REFERENCES "salary_structures"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_contribution_rules" ADD CONSTRAINT "payroll_contribution_rules_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_advances" ADD CONSTRAINT "employee_advances_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payrolls" ADD CONSTRAINT "payrolls_tenant_id_period_id_fkey" FOREIGN KEY ("tenant_id", "period_id") REFERENCES "payroll_periods"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payrolls" ADD CONSTRAINT "payrolls_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payrolls" ADD CONSTRAINT "payrolls_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_items" ADD CONSTRAINT "payroll_items_tenant_id_payroll_id_fkey" FOREIGN KEY ("tenant_id", "payroll_id") REFERENCES "payrolls"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_items" ADD CONSTRAINT "payroll_items_tenant_id_advance_id_fkey" FOREIGN KEY ("tenant_id", "advance_id") REFERENCES "employee_advances"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =============================================================================
-- Hand-written part (docs/19-module-development-guidelines.md): constraints,
-- immutability, totals, grants, row-level security, permissions.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Constraints
-- -----------------------------------------------------------------------------
ALTER TABLE "commission_rules"
  ADD CONSTRAINT "commission_rules_name_present" CHECK (length(btrim("name")) > 0),
  ADD CONSTRAINT "commission_rules_calc" CHECK (
    ("calc_type" = 'PERCENT' AND "rate" IS NOT NULL AND "rate" >= 0 AND "rate" <= 100 AND "fixed_amount" IS NULL) OR
    ("calc_type" = 'FIXED' AND "fixed_amount" IS NOT NULL AND "fixed_amount" >= 0 AND "rate" IS NULL)),
  -- A rule targets a service or a category, not both; custom items have neither.
  ADD CONSTRAINT "commission_rules_one_target" CHECK ("service_id" IS NULL OR "category_id" IS NULL),
  ADD CONSTRAINT "commission_rules_custom_untargeted" CHECK (
    "item_type" <> 'CUSTOM' OR ("service_id" IS NULL AND "category_id" IS NULL));
-- One active rule per target, so the most specific match is always unique (409 RULE_EXISTS).
CREATE UNIQUE INDEX "commission_rules_one_active_per_target" ON "commission_rules" (
  "tenant_id", "item_type",
  COALESCE("employee_id", '00000000-0000-0000-0000-000000000000'::uuid),
  COALESCE("service_id", '00000000-0000-0000-0000-000000000000'::uuid),
  COALESCE("category_id", '00000000-0000-0000-0000-000000000000'::uuid)
) WHERE "is_active";

ALTER TABLE "commission_rule_tiers"
  ADD CONSTRAINT "commission_rule_tiers_values" CHECK ("from_amount" > 0 AND "rate" >= 0 AND "rate" <= 100);

ALTER TABLE "commissions"
  ADD CONSTRAINT "commissions_description_present" CHECK (length(btrim("description")) > 0),
  ADD CONSTRAINT "commissions_rate_range" CHECK ("rate" IS NULL OR ("rate" >= 0 AND "rate" <= 100)),
  -- Earned commissions and tips are never negative; reversals never positive.
  ADD CONSTRAINT "commissions_sign" CHECK (
    ("reverses_id" IS NULL AND ("kind" = 'ADJUSTMENT' OR ("amount" >= 0 AND "base_amount" >= 0))) OR
    ("reverses_id" IS NOT NULL AND "kind" <> 'ADJUSTMENT' AND "amount" <= 0 AND "base_amount" <= 0)),
  ADD CONSTRAINT "commissions_kind_links" CHECK (
    ("kind" = 'COMMISSION' AND "invoice_id" IS NOT NULL AND "invoice_item_id" IS NOT NULL) OR
    ("kind" = 'TIP' AND "invoice_id" IS NOT NULL AND "invoice_item_id" IS NULL AND "base_amount" = 0) OR
    ("kind" = 'ADJUSTMENT' AND "invoice_id" IS NULL AND "amount" <> 0 AND "base_amount" = 0));
-- A line earns once and a tip is recorded once; a tip is taken back at most once.
CREATE UNIQUE INDEX "commissions_one_per_line"
  ON "commissions" ("tenant_id", "invoice_item_id") WHERE "kind" = 'COMMISSION' AND "reverses_id" IS NULL;
CREATE UNIQUE INDEX "commissions_one_tip_per_invoice"
  ON "commissions" ("tenant_id", "invoice_id", "employee_id") WHERE "kind" = 'TIP' AND "reverses_id" IS NULL;
CREATE UNIQUE INDEX "commissions_tip_reversed_once"
  ON "commissions" ("tenant_id", "reverses_id") WHERE "kind" = 'TIP' AND "reverses_id" IS NOT NULL;
-- Unpaid entries per person (payroll selection).
CREATE INDEX "commissions_unsettled"
  ON "commissions" ("tenant_id", "employee_id", "earned_on") WHERE "settled_payroll_id" IS NULL;

ALTER TABLE "salary_structures"
  ADD CONSTRAINT "salary_structures_basic_non_negative" CHECK ("basic_salary" >= 0);

ALTER TABLE "salary_structure_items"
  ADD CONSTRAINT "salary_structure_items_name_present" CHECK (length(btrim("name")) > 0),
  ADD CONSTRAINT "salary_structure_items_amount_positive" CHECK ("amount" > 0),
  ADD CONSTRAINT "salary_structure_items_statutory_earning" CHECK (NOT "statutory" OR "type" = 'EARNING');

ALTER TABLE "payroll_contribution_rules"
  ADD CONSTRAINT "payroll_contribution_rules_name_present" CHECK (length(btrim("name")) > 0),
  ADD CONSTRAINT "payroll_contribution_rules_rate" CHECK ("rate" > 0 AND "rate" <= 100);

ALTER TABLE "employee_advances"
  ADD CONSTRAINT "employee_advances_reason_present" CHECK (length(btrim("reason")) > 0),
  ADD CONSTRAINT "employee_advances_amounts" CHECK (
    "amount" > 0 AND ("installment_amount" IS NULL OR "installment_amount" > 0) AND
    "recovered_amount" >= 0 AND "recovered_amount" <= "amount"),
  ADD CONSTRAINT "employee_advances_state" CHECK (
    ("status" = 'OPEN' AND "recovered_amount" < "amount" AND "cancelled_at" IS NULL) OR
    ("status" = 'SETTLED' AND "recovered_amount" = "amount" AND "cancelled_at" IS NULL) OR
    ("status" = 'CANCELLED' AND "recovered_amount" = 0 AND "cancelled_at" IS NOT NULL));

ALTER TABLE "payroll_periods"
  ADD CONSTRAINT "payroll_periods_name_present" CHECK (length(btrim("name")) > 0),
  ADD CONSTRAINT "payroll_periods_dates" CHECK ("start_date" <= "end_date"),
  ADD CONSTRAINT "payroll_periods_net" CHECK ("total_net" = "total_gross" - "total_deductions"),
  ADD CONSTRAINT "payroll_periods_state" CHECK (
    ("status" = 'DRAFT' AND "locked_at" IS NULL) OR
    ("status" = 'APPROVED' AND "approved_at" IS NOT NULL AND "locked_at" IS NULL) OR
    ("status" = 'LOCKED' AND "approved_at" IS NOT NULL AND "locked_at" IS NOT NULL));

ALTER TABLE "payrolls"
  ADD CONSTRAINT "payrolls_amounts" CHECK (
    "basic_salary" >= 0 AND "gross_pay" >= 0 AND "total_deductions" >= 0 AND "employer_contributions" >= 0),
  ADD CONSTRAINT "payrolls_net" CHECK ("net_pay" = "gross_pay" - "total_deductions");

ALTER TABLE "payroll_items"
  ADD CONSTRAINT "payroll_items_name_present" CHECK (length(btrim("name")) > 0),
  ADD CONSTRAINT "payroll_items_amount_positive" CHECK ("amount" > 0),
  ADD CONSTRAINT "payroll_items_advance_recovery" CHECK (("category" = 'ADVANCE') = ("advance_id" IS NOT NULL)),
  ADD CONSTRAINT "payroll_items_rate_range" CHECK ("rate" IS NULL OR ("rate" >= 0 AND "rate" <= 100));

-- -----------------------------------------------------------------------------
-- 2. Immutability and state (fire for every role, the schema owner included)
-- -----------------------------------------------------------------------------

-- Commission entries never change, except that a locked payroll marks them
-- paid out, once. Corrections are new (negative) entries.
CREATE OR REPLACE FUNCTION commissions_guard_update() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF (to_jsonb(NEW) - 'settled_payroll_id') IS DISTINCT FROM (to_jsonb(OLD) - 'settled_payroll_id')
     OR OLD.settled_payroll_id IS NOT NULL OR NEW.settled_payroll_id IS NULL THEN
    RAISE EXCEPTION 'commission % is immutable (only paid out once by a locked payroll)', OLD.id
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "commissions_guard_update"
  BEFORE UPDATE ON "commissions"
  FOR EACH ROW EXECUTE FUNCTION commissions_guard_update();

-- An advance keeps its amount, person and date; recovery only grows; settled
-- and cancelled advances are final.
CREATE OR REPLACE FUNCTION employee_advances_guard_update() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  mutable text[] := ARRAY[
    'status', 'recovered_amount', 'installment_amount', 'reason', 'cancelled_at', 'updated_at'];
BEGIN
  IF OLD.status <> 'OPEN'
     OR (to_jsonb(NEW) - mutable) IS DISTINCT FROM (to_jsonb(OLD) - mutable)
     OR NEW.recovered_amount < OLD.recovered_amount THEN
    RAISE EXCEPTION 'advance % cannot change this way', OLD.id
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "employee_advances_guard_update"
  BEFORE UPDATE ON "employee_advances"
  FOR EACH ROW EXECUTE FUNCTION employee_advances_guard_update();

-- Runs move DRAFT ⇄ APPROVED → LOCKED. An approved run's figures are frozen
-- (only reopening or locking it changes anything); a locked run is final.
-- Only drafts can be deleted.
CREATE OR REPLACE FUNCTION payroll_periods_guard() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  state_columns text[] := ARRAY[
    'status', 'approved_at', 'approved_by_id', 'approved_by_name',
    'locked_at', 'locked_by_id', 'locked_by_name', 'updated_at'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'payroll run % is % and cannot be deleted', OLD.name, OLD.status
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status = 'LOCKED' THEN
    RAISE EXCEPTION 'payroll run % is locked', OLD.name USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.status = 'APPROVED' AND (
       (to_jsonb(NEW) - state_columns) IS DISTINCT FROM (to_jsonb(OLD) - state_columns)
       OR NEW.status NOT IN ('DRAFT', 'LOCKED')) THEN
    RAISE EXCEPTION 'payroll run % is approved: reopen it to change it', OLD.name
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.status = 'DRAFT' AND NEW.status = 'LOCKED' THEN
    RAISE EXCEPTION 'payroll run % must be approved before it is locked', OLD.name
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "payroll_periods_guard"
  BEFORE UPDATE OR DELETE ON "payroll_periods"
  FOR EACH ROW EXECUTE FUNCTION payroll_periods_guard();

-- Payrolls and their items change only while their run is a draft. (When a
-- draft run is deleted its rows go with it: the run is gone by then.)
CREATE OR REPLACE FUNCTION payroll_rows_guard() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  row_tenant uuid;
  period uuid;
  run_status payroll_status;
BEGIN
  IF TG_TABLE_NAME = 'payrolls' THEN
    row_tenant := COALESCE(NEW.tenant_id, OLD.tenant_id);
    period := COALESCE(NEW.period_id, OLD.period_id);
  ELSE
    row_tenant := COALESCE(NEW.tenant_id, OLD.tenant_id);
    SELECT p.period_id INTO period FROM payrolls p
     WHERE p.tenant_id = row_tenant AND p.id = COALESCE(NEW.payroll_id, OLD.payroll_id);
  END IF;
  SELECT status INTO run_status FROM payroll_periods WHERE tenant_id = row_tenant AND id = period;
  IF run_status IS NOT NULL AND run_status <> 'DRAFT' THEN
    RAISE EXCEPTION '% rows of an approved or locked payroll run cannot change', TG_TABLE_NAME
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN COALESCE(NEW, OLD);
END
$$;

CREATE TRIGGER "payrolls_guard"
  BEFORE INSERT OR UPDATE OR DELETE ON "payrolls"
  FOR EACH ROW EXECUTE FUNCTION payroll_rows_guard();
CREATE TRIGGER "payroll_items_guard"
  BEFORE INSERT OR UPDATE OR DELETE ON "payroll_items"
  FOR EACH ROW EXECUTE FUNCTION payroll_rows_guard();

-- -----------------------------------------------------------------------------
-- 3. Totals equal their parts, checked at commit (deferred): a payroll equals
--    its items, a run equals its payrolls.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION payroll_check_totals(p_tenant uuid, p_payroll uuid) RETURNS void
  LANGUAGE plpgsql
AS $$
DECLARE
  p payrolls%ROWTYPE;
  s record;
BEGIN
  SELECT * INTO p FROM payrolls WHERE tenant_id = p_tenant AND id = p_payroll;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT coalesce(sum(amount) FILTER (WHERE type = 'EARNING'), 0) AS gross,
         coalesce(sum(amount) FILTER (WHERE type = 'DEDUCTION'), 0) AS deductions,
         coalesce(sum(amount) FILTER (WHERE type = 'EMPLOYER_CONTRIBUTION'), 0) AS employer
    INTO s
    FROM payroll_items WHERE tenant_id = p_tenant AND payroll_id = p_payroll;
  IF s.gross <> p.gross_pay OR s.deductions <> p.total_deductions OR s.employer <> p.employer_contributions THEN
    RAISE EXCEPTION 'payroll of % totals do not match its items', p.employee_name
      USING ERRCODE = 'check_violation';
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION payroll_period_check_totals(p_tenant uuid, p_period uuid) RETURNS void
  LANGUAGE plpgsql
AS $$
DECLARE
  r payroll_periods%ROWTYPE;
  s record;
BEGIN
  SELECT * INTO r FROM payroll_periods WHERE tenant_id = p_tenant AND id = p_period;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT coalesce(sum(gross_pay), 0) AS gross, coalesce(sum(total_deductions), 0) AS deductions,
         coalesce(sum(employer_contributions), 0) AS employer
    INTO s
    FROM payrolls WHERE tenant_id = p_tenant AND period_id = p_period;
  IF s.gross <> r.total_gross OR s.deductions <> r.total_deductions OR s.employer <> r.total_employer THEN
    RAISE EXCEPTION 'payroll run % totals do not match its payrolls', r.name
      USING ERRCODE = 'check_violation';
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION payroll_totals_trigger() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  rec record := COALESCE(NEW, OLD);
BEGIN
  IF TG_TABLE_NAME = 'payroll_items' THEN
    PERFORM payroll_check_totals(rec.tenant_id, rec.payroll_id);
  ELSIF TG_TABLE_NAME = 'payrolls' THEN
    PERFORM payroll_check_totals(rec.tenant_id, rec.id);
    PERFORM payroll_period_check_totals(rec.tenant_id, rec.period_id);
  ELSE
    PERFORM payroll_period_check_totals(rec.tenant_id, rec.id);
  END IF;
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER "payroll_items_totals"
  AFTER INSERT OR UPDATE OR DELETE ON "payroll_items"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION payroll_totals_trigger();
CREATE CONSTRAINT TRIGGER "payrolls_totals"
  AFTER INSERT OR UPDATE OR DELETE ON "payrolls"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION payroll_totals_trigger();
CREATE CONSTRAINT TRIGGER "payroll_periods_totals"
  AFTER INSERT OR UPDATE ON "payroll_periods"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION payroll_totals_trigger();

-- -----------------------------------------------------------------------------
-- 4. Runtime role (salon_app): least privilege. The commission ledger is
--    insert-only (plus the one-time payout mark); payroll rows are deletable
--    only while drafts (trigger).
-- -----------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE         ON "commission_rules"           TO salon_app;
GRANT SELECT, INSERT, DELETE         ON "commission_rule_tiers"      TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "commissions"                TO salon_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "salary_structures"          TO salon_app;
GRANT SELECT, INSERT, DELETE         ON "salary_structure_items"     TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "payroll_contribution_rules" TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "employee_advances"          TO salon_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "payroll_periods"            TO salon_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "payrolls"                   TO salon_app;
GRANT SELECT, INSERT, DELETE         ON "payroll_items"              TO salon_app;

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
-- 5. Row-level security: every new table is tenant-owned.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'commission_rules', 'commission_rule_tiers', 'commissions', 'salary_structures',
    'salary_structure_items', 'payroll_contribution_rules', 'employee_advances',
    'payroll_periods', 'payrolls', 'payroll_items'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY "tenant_isolation" ON %I TO salon_app '
      'USING ("tenant_id" = (SELECT app_current_tenant_id())) '
      'WITH CHECK ("tenant_id" = (SELECT app_current_tenant_id()))', t);
  END LOOP;
END
$$;

-- -----------------------------------------------------------------------------
-- 6. Phase 4 permissions for businesses created before this release (same
--    one-off approach as Phases 2 and 3; the Business Owner needs no rows).
-- -----------------------------------------------------------------------------
INSERT INTO "permissions" ("id", "key", "scope", "description", "created_at", "updated_at")
SELECT gen_random_uuid(), p.key, 'TENANT', p.description, now(), now()
FROM (VALUES
  ('commissions.view', 'View the commissions and tips of staff at accessible branches, and the rules'),
  ('commissions.view-own', 'View your own commissions and tips (staff with a login)'),
  ('commissions.manage', 'Create and change commission rules, record commission adjustments'),
  ('payroll.view', 'View payroll runs, payslips, salary structures and advances'),
  ('payroll.view-own', 'View your own payslips (staff with a login)'),
  ('payroll.manage', 'Prepare payroll: salary structures, statutory contributions, advances, draft runs'),
  ('payroll.approve', 'Approve, reopen and lock payroll runs')
) AS p(key, description)
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT r."tenant_id", r."id", p."id"
FROM "roles" r
JOIN (VALUES
  ('business-admin', 'commissions.view'),
  ('business-admin', 'commissions.manage'),
  ('business-admin', 'payroll.view'),
  ('business-admin', 'payroll.manage'),
  ('branch-manager', 'commissions.view'),
  ('accountant', 'commissions.view'),
  ('accountant', 'payroll.view'),
  ('accountant', 'payroll.manage')
) AS g(role_key, permission_key) ON g.role_key = r."key"
JOIN "permissions" p ON p."key" = g.permission_key
WHERE r."is_system"
ON CONFLICT DO NOTHING;

-- Everyone may see their own pay: every system role except the owner (who holds all).
INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT r."tenant_id", r."id", p."id"
FROM "roles" r
JOIN "permissions" p ON p."key" IN ('commissions.view-own', 'payroll.view-own')
WHERE r."is_system" AND r."key" <> 'business-owner'
ON CONFLICT DO NOTHING;
