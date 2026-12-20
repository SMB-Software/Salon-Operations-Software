-- Migration: phase5_packages_memberships_loyalty (Phase 5)
-- Generated part: prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma
-- CreateEnum
CREATE TYPE "customer_package_status" AS ENUM ('PENDING', 'ACTIVE', 'CANCELLED', 'VOID');

-- CreateEnum
CREATE TYPE "package_usage_type" AS ENUM ('REDEEM', 'RESTORE');

-- CreateEnum
CREATE TYPE "customer_membership_status" AS ENUM ('PENDING', 'ACTIVE', 'CANCELLED', 'VOID');

-- CreateEnum
CREATE TYPE "loyalty_transaction_type" AS ENUM ('EARN', 'REDEEM', 'REVERSAL', 'ADJUST', 'MERGE');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "invoice_item_type" ADD VALUE 'PACKAGE';
ALTER TYPE "invoice_item_type" ADD VALUE 'MEMBERSHIP';

-- AlterEnum
ALTER TYPE "payment_method_type" ADD VALUE 'LOYALTY_POINTS';

-- AlterTable
ALTER TABLE "invoice_items" ADD COLUMN     "member_discount_amount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "invoices" ADD COLUMN     "customer_membership_id" UUID;

-- CreateTable
CREATE TABLE "service_packages" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "description" VARCHAR(1000),
    "price" DECIMAL(14,2) NOT NULL,
    "validity_days" SMALLINT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "service_packages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "package_services" (
    "tenant_id" UUID NOT NULL,
    "package_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "quantity" SMALLINT NOT NULL,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "package_services_pkey" PRIMARY KEY ("tenant_id","package_id","service_id")
);

-- CreateTable
CREATE TABLE "customer_packages" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "package_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "price" DECIMAL(14,2) NOT NULL,
    "status" "customer_package_status" NOT NULL DEFAULT 'PENDING',
    "purchased_on" DATE NOT NULL,
    "expires_on" DATE,
    "invoice_id" UUID NOT NULL,
    "invoice_item_id" UUID NOT NULL,
    "cancelled_at" TIMESTAMPTZ(6),
    "cancelled_by_id" UUID,
    "cancelled_by_name" VARCHAR(150),
    "cancel_reason" VARCHAR(255),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "customer_packages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_package_items" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "customer_package_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "service_name" VARCHAR(150) NOT NULL,
    "quantity" SMALLINT NOT NULL,
    "used" SMALLINT NOT NULL DEFAULT 0,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "customer_package_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "package_usages" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "customer_package_id" UUID NOT NULL,
    "customer_package_item_id" UUID NOT NULL,
    "type" "package_usage_type" NOT NULL,
    "quantity" SMALLINT NOT NULL,
    "invoice_id" UUID NOT NULL,
    "invoice_item_id" UUID NOT NULL,
    "employee_id" UUID,
    "reverses_id" UUID,
    "business_date" DATE NOT NULL,
    "actor_user_id" UUID,
    "actor_name" VARCHAR(150),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "package_usages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "membership_plans" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(1000),
    "price" DECIMAL(14,2) NOT NULL,
    "duration_months" SMALLINT NOT NULL,
    "discount_rate" DECIMAL(7,4) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "membership_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_memberships" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "plan_name" VARCHAR(100) NOT NULL,
    "price" DECIMAL(14,2) NOT NULL,
    "discount_rate" DECIMAL(7,4) NOT NULL,
    "status" "customer_membership_status" NOT NULL DEFAULT 'PENDING',
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "invoice_id" UUID NOT NULL,
    "invoice_item_id" UUID NOT NULL,
    "cancelled_at" TIMESTAMPTZ(6),
    "cancelled_by_id" UUID,
    "cancelled_by_name" VARCHAR(150),
    "cancel_reason" VARCHAR(255),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "customer_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_programs" (
    "tenant_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "is_enabled" BOOLEAN NOT NULL DEFAULT false,
    "spend_per_point" DECIMAL(14,2) NOT NULL,
    "point_value" DECIMAL(14,2) NOT NULL,
    "min_redeem_points" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "loyalty_programs_pkey" PRIMARY KEY ("tenant_id")
);

-- CreateTable
CREATE TABLE "loyalty_transactions" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "type" "loyalty_transaction_type" NOT NULL,
    "points" INTEGER NOT NULL,
    "balance_after" INTEGER NOT NULL DEFAULT 0,
    "base_amount" DECIMAL(14,2),
    "invoice_id" UUID,
    "invoice_number" VARCHAR(40),
    "payment_id" UUID,
    "credit_note_id" UUID,
    "reverses_id" UUID,
    "branch_id" UUID,
    "business_date" DATE NOT NULL,
    "reason" VARCHAR(255),
    "actor_user_id" UUID,
    "actor_name" VARCHAR(150),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "service_packages_tenant_id_is_active_idx" ON "service_packages"("tenant_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "service_packages_tenant_id_id_key" ON "service_packages"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "customer_packages_tenant_id_customer_id_status_idx" ON "customer_packages"("tenant_id", "customer_id", "status");

-- CreateIndex
CREATE INDEX "customer_packages_tenant_id_invoice_id_idx" ON "customer_packages"("tenant_id", "invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_packages_tenant_id_id_key" ON "customer_packages"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_packages_tenant_id_invoice_item_id_key" ON "customer_packages"("tenant_id", "invoice_item_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_package_items_tenant_id_id_key" ON "customer_package_items"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_package_items_tenant_id_customer_package_id_servic_key" ON "customer_package_items"("tenant_id", "customer_package_id", "service_id");

-- CreateIndex
CREATE INDEX "package_usages_tenant_id_customer_package_id_created_at_idx" ON "package_usages"("tenant_id", "customer_package_id", "created_at");

-- CreateIndex
CREATE INDEX "package_usages_tenant_id_customer_package_item_id_idx" ON "package_usages"("tenant_id", "customer_package_item_id");

-- CreateIndex
CREATE INDEX "package_usages_tenant_id_invoice_id_idx" ON "package_usages"("tenant_id", "invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "package_usages_tenant_id_id_key" ON "package_usages"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "membership_plans_tenant_id_id_key" ON "membership_plans"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "customer_memberships_tenant_id_customer_id_status_idx" ON "customer_memberships"("tenant_id", "customer_id", "status");

-- CreateIndex
CREATE INDEX "customer_memberships_tenant_id_invoice_id_idx" ON "customer_memberships"("tenant_id", "invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_memberships_tenant_id_id_key" ON "customer_memberships"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_memberships_tenant_id_invoice_item_id_key" ON "customer_memberships"("tenant_id", "invoice_item_id");

-- CreateIndex
CREATE INDEX "loyalty_transactions_tenant_id_customer_id_created_at_idx" ON "loyalty_transactions"("tenant_id", "customer_id", "created_at");

-- CreateIndex
CREATE INDEX "loyalty_transactions_tenant_id_invoice_id_idx" ON "loyalty_transactions"("tenant_id", "invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_transactions_tenant_id_id_key" ON "loyalty_transactions"("tenant_id", "id");

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_tenant_id_customer_membership_id_fkey" FOREIGN KEY ("tenant_id", "customer_membership_id") REFERENCES "customer_memberships"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_packages" ADD CONSTRAINT "service_packages_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package_services" ADD CONSTRAINT "package_services_tenant_id_package_id_fkey" FOREIGN KEY ("tenant_id", "package_id") REFERENCES "service_packages"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package_services" ADD CONSTRAINT "package_services_tenant_id_service_id_fkey" FOREIGN KEY ("tenant_id", "service_id") REFERENCES "services"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_packages" ADD CONSTRAINT "customer_packages_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_packages" ADD CONSTRAINT "customer_packages_tenant_id_package_id_fkey" FOREIGN KEY ("tenant_id", "package_id") REFERENCES "service_packages"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_packages" ADD CONSTRAINT "customer_packages_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_packages" ADD CONSTRAINT "customer_packages_tenant_id_invoice_id_fkey" FOREIGN KEY ("tenant_id", "invoice_id") REFERENCES "invoices"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_packages" ADD CONSTRAINT "customer_packages_tenant_id_invoice_item_id_fkey" FOREIGN KEY ("tenant_id", "invoice_item_id") REFERENCES "invoice_items"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_package_items" ADD CONSTRAINT "customer_package_items_tenant_id_customer_package_id_fkey" FOREIGN KEY ("tenant_id", "customer_package_id") REFERENCES "customer_packages"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_package_items" ADD CONSTRAINT "customer_package_items_tenant_id_service_id_fkey" FOREIGN KEY ("tenant_id", "service_id") REFERENCES "services"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package_usages" ADD CONSTRAINT "package_usages_tenant_id_customer_package_id_fkey" FOREIGN KEY ("tenant_id", "customer_package_id") REFERENCES "customer_packages"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package_usages" ADD CONSTRAINT "package_usages_tenant_id_customer_package_item_id_fkey" FOREIGN KEY ("tenant_id", "customer_package_item_id") REFERENCES "customer_package_items"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package_usages" ADD CONSTRAINT "package_usages_tenant_id_invoice_id_fkey" FOREIGN KEY ("tenant_id", "invoice_id") REFERENCES "invoices"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package_usages" ADD CONSTRAINT "package_usages_tenant_id_invoice_item_id_fkey" FOREIGN KEY ("tenant_id", "invoice_item_id") REFERENCES "invoice_items"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package_usages" ADD CONSTRAINT "package_usages_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package_usages" ADD CONSTRAINT "package_usages_tenant_id_reverses_id_fkey" FOREIGN KEY ("tenant_id", "reverses_id") REFERENCES "package_usages"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_plans" ADD CONSTRAINT "membership_plans_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_memberships" ADD CONSTRAINT "customer_memberships_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_memberships" ADD CONSTRAINT "customer_memberships_tenant_id_plan_id_fkey" FOREIGN KEY ("tenant_id", "plan_id") REFERENCES "membership_plans"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_memberships" ADD CONSTRAINT "customer_memberships_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_memberships" ADD CONSTRAINT "customer_memberships_tenant_id_invoice_id_fkey" FOREIGN KEY ("tenant_id", "invoice_id") REFERENCES "invoices"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_memberships" ADD CONSTRAINT "customer_memberships_tenant_id_invoice_item_id_fkey" FOREIGN KEY ("tenant_id", "invoice_item_id") REFERENCES "invoice_items"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_programs" ADD CONSTRAINT "loyalty_programs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_transactions" ADD CONSTRAINT "loyalty_transactions_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_transactions" ADD CONSTRAINT "loyalty_transactions_tenant_id_invoice_id_fkey" FOREIGN KEY ("tenant_id", "invoice_id") REFERENCES "invoices"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_transactions" ADD CONSTRAINT "loyalty_transactions_tenant_id_payment_id_fkey" FOREIGN KEY ("tenant_id", "payment_id") REFERENCES "payments"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_transactions" ADD CONSTRAINT "loyalty_transactions_tenant_id_credit_note_id_fkey" FOREIGN KEY ("tenant_id", "credit_note_id") REFERENCES "credit_notes"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_transactions" ADD CONSTRAINT "loyalty_transactions_tenant_id_reverses_id_fkey" FOREIGN KEY ("tenant_id", "reverses_id") REFERENCES "loyalty_transactions"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- =============================================================================
-- Hand-written part (docs/19-module-development-guidelines.md): constraints,
-- state guards, the two ledgers, grants, row-level security, permissions.
--
-- The enum values added above (PACKAGE, MEMBERSHIP, LOYALTY_POINTS) cannot be
-- used as enum literals in the transaction that adds them, so the checks
-- below compare them as text.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Constraints
-- -----------------------------------------------------------------------------
ALTER TABLE "invoice_items"
  ADD CONSTRAINT "invoice_items_member_discount" CHECK (
    "member_discount_amount" >= 0 AND "member_discount_amount" <= "discount_amount" AND
    ("member_discount_amount" = 0 OR "type"::text = 'SERVICE')),
  -- A package or membership is sold one per line, and is not a service.
  ADD CONSTRAINT "invoice_items_package_membership_line" CHECK (
    "type"::text NOT IN ('PACKAGE', 'MEMBERSHIP') OR
    ("quantity" = 1 AND "service_id" IS NULL AND "appointment_line_id" IS NULL));

ALTER TABLE "invoices"
  ADD CONSTRAINT "invoices_membership_needs_client" CHECK (
    "customer_membership_id" IS NULL OR "customer_id" IS NOT NULL);

ALTER TABLE "service_packages"
  ADD CONSTRAINT "service_packages_name_present" CHECK (length(btrim("name")) > 0),
  ADD CONSTRAINT "service_packages_price" CHECK ("price" >= 0),
  ADD CONSTRAINT "service_packages_validity" CHECK (
    "validity_days" IS NULL OR "validity_days" BETWEEN 1 AND 3650);
-- Package names are unique per business ignoring case (409 PACKAGE_NAME_TAKEN).
CREATE UNIQUE INDEX "service_packages_tenant_id_lower_name_key"
  ON "service_packages" ("tenant_id", lower("name"));

ALTER TABLE "package_services"
  ADD CONSTRAINT "package_services_quantity" CHECK ("quantity" BETWEEN 1 AND 999);

ALTER TABLE "customer_packages"
  ADD CONSTRAINT "customer_packages_name_present" CHECK (length(btrim("name")) > 0),
  ADD CONSTRAINT "customer_packages_price" CHECK ("price" >= 0),
  ADD CONSTRAINT "customer_packages_expiry" CHECK ("expires_on" IS NULL OR "expires_on" >= "purchased_on"),
  ADD CONSTRAINT "customer_packages_state" CHECK (
    ("status" IN ('PENDING', 'ACTIVE') AND "cancelled_at" IS NULL) OR
    ("status" = 'CANCELLED' AND "cancelled_at" IS NOT NULL AND "cancel_reason" IS NOT NULL) OR
    ("status" = 'VOID' AND "cancelled_at" IS NOT NULL));

ALTER TABLE "customer_package_items"
  ADD CONSTRAINT "customer_package_items_name_present" CHECK (length(btrim("service_name")) > 0),
  -- Never more sessions used than bought, never fewer than none.
  ADD CONSTRAINT "customer_package_items_balance" CHECK (
    "quantity" > 0 AND "used" >= 0 AND "used" <= "quantity");

ALTER TABLE "package_usages"
  ADD CONSTRAINT "package_usages_sign" CHECK (
    ("type" = 'REDEEM' AND "quantity" > 0 AND "reverses_id" IS NULL) OR
    ("type" = 'RESTORE' AND "quantity" < 0 AND "reverses_id" IS NOT NULL));
-- A redemption is given back at most once.
CREATE UNIQUE INDEX "package_usages_restored_once"
  ON "package_usages" ("tenant_id", "reverses_id") WHERE "reverses_id" IS NOT NULL;

ALTER TABLE "membership_plans"
  ADD CONSTRAINT "membership_plans_name_present" CHECK (length(btrim("name")) > 0),
  ADD CONSTRAINT "membership_plans_values" CHECK (
    "price" >= 0 AND "duration_months" BETWEEN 1 AND 120 AND
    "discount_rate" >= 0 AND "discount_rate" <= 100);
CREATE UNIQUE INDEX "membership_plans_tenant_id_lower_name_key"
  ON "membership_plans" ("tenant_id", lower("name"));

ALTER TABLE "customer_memberships"
  ADD CONSTRAINT "customer_memberships_values" CHECK (
    length(btrim("plan_name")) > 0 AND "price" >= 0 AND
    "discount_rate" >= 0 AND "discount_rate" <= 100 AND "ends_on" >= "starts_on"),
  ADD CONSTRAINT "customer_memberships_state" CHECK (
    ("status" IN ('PENDING', 'ACTIVE') AND "cancelled_at" IS NULL) OR
    ("status" = 'CANCELLED' AND "cancelled_at" IS NOT NULL AND "cancel_reason" IS NOT NULL) OR
    ("status" = 'VOID' AND "cancelled_at" IS NOT NULL));

ALTER TABLE "loyalty_programs"
  ADD CONSTRAINT "loyalty_programs_values" CHECK (
    length(btrim("name")) > 0 AND "spend_per_point" > 0 AND "point_value" > 0 AND
    "min_redeem_points" >= 0);

ALTER TABLE "loyalty_transactions"
  ADD CONSTRAINT "loyalty_transactions_sign" CHECK (
    "points" <> 0 AND
    ("type" <> 'EARN' OR ("points" > 0 AND "invoice_id" IS NOT NULL AND "base_amount" >= 0)) AND
    ("type" <> 'REDEEM' OR ("points" < 0 AND "payment_id" IS NOT NULL)) AND
    ("type" <> 'REVERSAL' OR "reverses_id" IS NOT NULL) AND
    ("type" NOT IN ('ADJUST', 'MERGE') OR "reason" IS NOT NULL));
-- A sale earns once; a points payment (or its reversal) moves points once.
CREATE UNIQUE INDEX "loyalty_transactions_one_earn_per_invoice"
  ON "loyalty_transactions" ("tenant_id", "invoice_id") WHERE "type" = 'EARN';
CREATE UNIQUE INDEX "loyalty_transactions_one_per_payment"
  ON "loyalty_transactions" ("tenant_id", "payment_id") WHERE "payment_id" IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 2. State guards (fire for every role, the schema owner included)
-- -----------------------------------------------------------------------------

-- Ledgers never change (same function as the Phase 3 financial rows).
CREATE TRIGGER "package_usages_append_only"
  BEFORE UPDATE ON "package_usages"
  FOR EACH ROW EXECUTE FUNCTION financial_row_append_only();
CREATE TRIGGER "loyalty_transactions_append_only"
  BEFORE UPDATE ON "loyalty_transactions"
  FOR EACH ROW EXECUTE FUNCTION financial_row_append_only();

-- A client's package or membership keeps what was sold. It moves PENDING →
-- ACTIVE → CANCELLED, or to VOID with its sale; CANCELLED and VOID are final.
-- Only an active package's expiry may change (extended by a manager), and
-- client merges move either to the surviving profile.
CREATE OR REPLACE FUNCTION client_holding_guard_update() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  mutable text[] := ARRAY[
    'status', 'cancelled_at', 'cancelled_by_id', 'cancelled_by_name', 'cancel_reason',
    'customer_id', 'updated_at'];
  old_status text := OLD.status::text;
  new_status text := NEW.status::text;
BEGIN
  IF TG_TABLE_NAME = 'customer_packages' THEN
    mutable := array_append(mutable, 'expires_on');
    IF NEW.expires_on IS DISTINCT FROM OLD.expires_on AND old_status <> 'ACTIVE' THEN
      RAISE EXCEPTION 'package % is not active: its expiry cannot change', OLD.id
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  IF (to_jsonb(NEW) - mutable) IS DISTINCT FROM (to_jsonb(OLD) - mutable) THEN
    RAISE EXCEPTION '% % keeps what was sold', TG_TABLE_NAME, OLD.id
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF new_status <> old_status AND NOT (
       (old_status = 'PENDING' AND new_status IN ('ACTIVE', 'VOID')) OR
       (old_status = 'ACTIVE' AND new_status IN ('CANCELLED', 'VOID'))) THEN
    RAISE EXCEPTION '% % cannot go from % to %', TG_TABLE_NAME, OLD.id, old_status, new_status
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF old_status IN ('CANCELLED', 'VOID') AND
     (to_jsonb(NEW) - 'customer_id' - 'updated_at') IS DISTINCT FROM (to_jsonb(OLD) - 'customer_id' - 'updated_at') THEN
    RAISE EXCEPTION '% % is final', TG_TABLE_NAME, OLD.id
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "customer_packages_guard_update"
  BEFORE UPDATE ON "customer_packages"
  FOR EACH ROW EXECUTE FUNCTION client_holding_guard_update();
CREATE TRIGGER "customer_memberships_guard_update"
  BEFORE UPDATE ON "customer_memberships"
  FOR EACH ROW EXECUTE FUNCTION client_holding_guard_update();

-- A package item keeps its service and sessions; only `used` moves.
CREATE OR REPLACE FUNCTION customer_package_items_guard_update() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF (to_jsonb(NEW) - 'used' - 'updated_at') IS DISTINCT FROM (to_jsonb(OLD) - 'used' - 'updated_at') THEN
    RAISE EXCEPTION 'package item % keeps its service and sessions', OLD.id
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "customer_package_items_guard_update"
  BEFORE UPDATE ON "customer_package_items"
  FOR EACH ROW EXECUTE FUNCTION customer_package_items_guard_update();

-- -----------------------------------------------------------------------------
-- 3. Package balances equal purchases minus usages (Phase 5 acceptance),
--    checked at commit: an item's `used` must be the sum of its usage rows.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION customer_package_items_check_used() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  item_tenant uuid;
  item_id uuid;
  item customer_package_items%ROWTYPE;
  total integer;
BEGIN
  IF TG_TABLE_NAME = 'package_usages' THEN
    item_tenant := NEW.tenant_id;
    item_id := NEW.customer_package_item_id;
  ELSE
    item_tenant := NEW.tenant_id;
    item_id := NEW.id;
  END IF;
  SELECT * INTO item FROM customer_package_items WHERE tenant_id = item_tenant AND id = item_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT coalesce(sum(quantity), 0) INTO total
    FROM package_usages WHERE tenant_id = item_tenant AND customer_package_item_id = item_id;
  IF total <> item.used THEN
    RAISE EXCEPTION 'package item % uses % sessions but its usages add up to %', item.id, item.used, total
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER "package_usages_used_matches"
  AFTER INSERT ON "package_usages"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION customer_package_items_check_used();
CREATE CONSTRAINT TRIGGER "customer_package_items_used_matches"
  AFTER INSERT OR UPDATE ON "customer_package_items"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION customer_package_items_check_used();

-- -----------------------------------------------------------------------------
-- 4. The points balance is the sum of the ledger (Phase 5 acceptance). Each
--    new entry takes a per-client lock (the same key the service uses), and
--    its balance_after is set here from the committed ledger: the running
--    balance is always derivable and a redemption can never overdraw it.
--    Reversals and adjustments may leave it negative (points spent before a
--    refund took them back); future earnings make that up.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION loyalty_transactions_balance() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  previous integer;
BEGIN
  PERFORM pg_advisory_xact_lock(
    hashtextextended('loyalty:' || NEW.tenant_id::text || ':' || NEW.customer_id::text, 0));
  SELECT coalesce(sum(points), 0) INTO previous
    FROM loyalty_transactions WHERE tenant_id = NEW.tenant_id AND customer_id = NEW.customer_id;
  NEW.balance_after := previous + NEW.points;
  IF NEW.type = 'REDEEM' AND NEW.balance_after < 0 THEN
    RAISE EXCEPTION 'not enough loyalty points: % held, % asked', previous, -NEW.points
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "loyalty_transactions_balance"
  BEFORE INSERT ON "loyalty_transactions"
  FOR EACH ROW EXECUTE FUNCTION loyalty_transactions_balance();

-- -----------------------------------------------------------------------------
-- 5. Runtime role (salon_app): least privilege. Usages and points are
--    insert-only ledgers.
-- -----------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE         ON "service_packages"       TO salon_app;
GRANT SELECT, INSERT, DELETE         ON "package_services"       TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "customer_packages"      TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "customer_package_items" TO salon_app;
GRANT SELECT, INSERT                 ON "package_usages"         TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "membership_plans"       TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "customer_memberships"   TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "loyalty_programs"       TO salon_app;
GRANT SELECT, INSERT                 ON "loyalty_transactions"   TO salon_app;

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
-- 6. Row-level security: every new table is tenant-owned.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'service_packages', 'package_services', 'customer_packages', 'customer_package_items',
    'package_usages', 'membership_plans', 'customer_memberships', 'loyalty_programs',
    'loyalty_transactions'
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
-- 7. Phase 5 permissions for businesses created before this release (same
--    one-off approach as Phases 2–4; the Business Owner needs no rows).
-- -----------------------------------------------------------------------------
INSERT INTO "permissions" ("id", "key", "scope", "description", "created_at", "updated_at")
SELECT gen_random_uuid(), p.key, 'TENANT', p.description, now(), now()
FROM (VALUES
  ('packages.view', 'View the package catalogue and the packages clients hold, with their sessions'),
  ('packages.manage', 'Create and change packages; extend or cancel a client''s package'),
  ('memberships.view', 'View membership plans and the memberships clients hold'),
  ('memberships.manage', 'Create and change membership plans; cancel a client''s membership'),
  ('loyalty.view', 'View the loyalty programme and clients'' points'),
  ('loyalty.manage', 'Set up the loyalty programme and adjust clients'' points by hand')
) AS p(key, description)
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT r."tenant_id", r."id", p."id"
FROM "roles" r
JOIN (VALUES
  ('business-admin', 'packages.manage'),
  ('business-admin', 'memberships.manage'),
  ('business-admin', 'loyalty.manage')
) AS g(role_key, permission_key) ON g.role_key = r."key"
JOIN "permissions" p ON p."key" = g.permission_key
WHERE r."is_system"
ON CONFLICT DO NOTHING;

-- What clients hold is read at the front desk, by managers and by accountants.
INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT r."tenant_id", r."id", p."id"
FROM "roles" r
JOIN "permissions" p ON p."key" IN ('packages.view', 'memberships.view', 'loyalty.view')
WHERE r."is_system" AND r."key" IN ('business-admin', 'branch-manager', 'receptionist', 'accountant')
ON CONFLICT DO NOTHING;
