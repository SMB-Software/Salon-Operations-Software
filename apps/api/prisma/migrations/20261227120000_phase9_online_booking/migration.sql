-- Migration: phase9_online_booking (Phase 9)
-- Generated part: prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma
-- AlterEnum (new values are not used in this migration)
ALTER TYPE "staff_notification_kind" ADD VALUE 'ONLINE_BOOKING';
ALTER TYPE "staff_notification_kind" ADD VALUE 'WAITLIST';

-- CreateEnum
CREATE TYPE "deposit_mode" AS ENUM ('NONE', 'FIXED', 'PERCENT');

-- CreateEnum
CREATE TYPE "online_booking_status" AS ENUM ('PENDING_PAYMENT', 'CONFIRMED', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "booking_deposit_status" AS ENUM ('PENDING', 'PAID', 'FAILED', 'EXPIRED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "waitlist_status" AS ENUM ('WAITING', 'OFFERED', 'BOOKED', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "waitlist_source" AS ENUM ('FRONT_DESK', 'ONLINE');

-- AlterEnum
ALTER TYPE "payment_method_type" ADD VALUE 'ONLINE_DEPOSIT';

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "booking_deposit_id" UUID;

-- CreateTable
CREATE TABLE "online_booking_settings" (
    "tenant_id" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "lead_time_minutes" SMALLINT NOT NULL DEFAULT 120,
    "horizon_days" SMALLINT NOT NULL DEFAULT 60,
    "cancellation_hours" SMALLINT NOT NULL DEFAULT 24,
    "allow_staff_choice" BOOLEAN NOT NULL DEFAULT true,
    "deposit_mode" "deposit_mode" NOT NULL DEFAULT 'NONE',
    "deposit_value" DECIMAL(14,4),
    "deposit_hold_minutes" SMALLINT NOT NULL DEFAULT 30,
    "welcome_message" VARCHAR(500),
    "policy" VARCHAR(1000),
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "online_booking_settings_pkey" PRIMARY KEY ("tenant_id")
);

-- CreateTable
CREATE TABLE "online_booking_services" (
    "tenant_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "online_booking_services_pkey" PRIMARY KEY ("tenant_id","service_id")
);

-- CreateTable
CREATE TABLE "online_bookings" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "appointment_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "reference" VARCHAR(8) NOT NULL,
    "status" "online_booking_status" NOT NULL,
    "hold_expires_at" TIMESTAMPTZ(6),
    "confirmed_at" TIMESTAMPTZ(6),
    "cancelled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "online_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_deposits" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "online_booking_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency_code" CHAR(3) NOT NULL,
    "status" "booking_deposit_status" NOT NULL DEFAULT 'PENDING',
    "provider" VARCHAR(32) NOT NULL,
    "provider_payment_id" VARCHAR(128),
    "paid_at" TIMESTAMPTZ(6),
    "last_error" VARCHAR(255),
    "refunded_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "refunded_at" TIMESTAMPTZ(6),
    "refund_reference" VARCHAR(100),
    "refunded_by_id" UUID,
    "refunded_by_name" VARCHAR(150),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "booking_deposits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "waitlist_entries" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "employee_id" UUID,
    "date" DATE NOT NULL,
    "from_minute" SMALLINT,
    "to_minute" SMALLINT,
    "notes" VARCHAR(500),
    "status" "waitlist_status" NOT NULL DEFAULT 'WAITING',
    "source" "waitlist_source" NOT NULL DEFAULT 'FRONT_DESK',
    "offered_at" TIMESTAMPTZ(6),
    "appointment_id" UUID,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "waitlist_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "online_bookings_tenant_id_customer_id_idx" ON "online_bookings"("tenant_id", "customer_id");

-- CreateIndex
CREATE INDEX "online_bookings_tenant_id_status_hold_expires_at_idx" ON "online_bookings"("tenant_id", "status", "hold_expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "online_bookings_tenant_id_id_key" ON "online_bookings"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "online_bookings_tenant_id_appointment_id_key" ON "online_bookings"("tenant_id", "appointment_id");

-- CreateIndex
CREATE UNIQUE INDEX "online_bookings_tenant_id_reference_key" ON "online_bookings"("tenant_id", "reference");

-- CreateIndex
CREATE INDEX "booking_deposits_tenant_id_customer_id_status_idx" ON "booking_deposits"("tenant_id", "customer_id", "status");

-- CreateIndex
CREATE INDEX "booking_deposits_tenant_id_status_created_at_idx" ON "booking_deposits"("tenant_id", "status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "booking_deposits_tenant_id_id_key" ON "booking_deposits"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "booking_deposits_tenant_id_online_booking_id_key" ON "booking_deposits"("tenant_id", "online_booking_id");

-- CreateIndex
CREATE INDEX "waitlist_entries_tenant_id_branch_id_date_status_idx" ON "waitlist_entries"("tenant_id", "branch_id", "date", "status");

-- CreateIndex
CREATE INDEX "waitlist_entries_tenant_id_customer_id_idx" ON "waitlist_entries"("tenant_id", "customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "waitlist_entries_tenant_id_id_key" ON "waitlist_entries"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "payments_tenant_id_booking_deposit_id_idx" ON "payments"("tenant_id", "booking_deposit_id");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_tenant_id_booking_deposit_id_fkey" FOREIGN KEY ("tenant_id", "booking_deposit_id") REFERENCES "booking_deposits"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_booking_settings" ADD CONSTRAINT "online_booking_settings_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_booking_services" ADD CONSTRAINT "online_booking_services_tenant_id_service_id_fkey" FOREIGN KEY ("tenant_id", "service_id") REFERENCES "services"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_bookings" ADD CONSTRAINT "online_bookings_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_bookings" ADD CONSTRAINT "online_bookings_tenant_id_appointment_id_fkey" FOREIGN KEY ("tenant_id", "appointment_id") REFERENCES "appointments"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_bookings" ADD CONSTRAINT "online_bookings_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_deposits" ADD CONSTRAINT "booking_deposits_tenant_id_online_booking_id_fkey" FOREIGN KEY ("tenant_id", "online_booking_id") REFERENCES "online_bookings"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_deposits" ADD CONSTRAINT "booking_deposits_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_deposits" ADD CONSTRAINT "booking_deposits_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_tenant_id_service_id_fkey" FOREIGN KEY ("tenant_id", "service_id") REFERENCES "services"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_tenant_id_appointment_id_fkey" FOREIGN KEY ("tenant_id", "appointment_id") REFERENCES "appointments"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =============================================================================
-- Hand-written part (docs/19-module-development-guidelines.md): constraints,
-- state guards, the deposit ledger, grants, row-level security, permissions.
--
-- The enum value added above (ONLINE_DEPOSIT) cannot be used as an enum
-- literal in the transaction that adds it, so the checks below compare
-- method_type as text.
--
-- The deposit is the client's money: what the till uses of it (ONLINE_DEPOSIT
-- payments less their reversals) plus what was paid back never exceeds what
-- was paid, and only a paid deposit can be used. Checked here at commit,
-- whatever the code does (Phase 9 acceptance).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Constraints
-- -----------------------------------------------------------------------------
ALTER TABLE "online_booking_settings"
  ADD CONSTRAINT "online_booking_settings_lead_time" CHECK ("lead_time_minutes" BETWEEN 0 AND 10080),
  ADD CONSTRAINT "online_booking_settings_horizon" CHECK ("horizon_days" BETWEEN 1 AND 365),
  ADD CONSTRAINT "online_booking_settings_cancellation" CHECK ("cancellation_hours" BETWEEN 0 AND 336),
  ADD CONSTRAINT "online_booking_settings_hold" CHECK ("deposit_hold_minutes" BETWEEN 10 AND 120),
  ADD CONSTRAINT "online_booking_settings_deposit" CHECK (
    ("deposit_mode" = 'NONE' AND "deposit_value" IS NULL) OR
    ("deposit_mode" = 'FIXED' AND "deposit_value" > 0 AND "deposit_value" = round("deposit_value", 2)) OR
    ("deposit_mode" = 'PERCENT' AND "deposit_value" > 0 AND "deposit_value" <= 100));

ALTER TABLE "online_bookings"
  ADD CONSTRAINT "online_bookings_reference_format" CHECK ("reference" ~ '^[A-HJKMNP-Z2-9]{8}$'),
  ADD CONSTRAINT "online_bookings_hold_while_pending" CHECK (
    "status" <> 'PENDING_PAYMENT' OR "hold_expires_at" IS NOT NULL);

ALTER TABLE "booking_deposits"
  ADD CONSTRAINT "booking_deposits_amount_positive" CHECK ("amount" > 0),
  ADD CONSTRAINT "booking_deposits_refund_range" CHECK ("refunded_amount" >= 0 AND "refunded_amount" <= "amount"),
  ADD CONSTRAINT "booking_deposits_paid_at" CHECK ("status" NOT IN ('PAID', 'REFUNDED') OR "paid_at" IS NOT NULL),
  ADD CONSTRAINT "booking_deposits_refunded" CHECK (
    ("status" = 'REFUNDED') = ("refunded_at" IS NOT NULL) AND
    ("status" <> 'REFUNDED' OR "refunded_amount" > 0));

ALTER TABLE "waitlist_entries"
  ADD CONSTRAINT "waitlist_entries_minutes" CHECK (
    ("from_minute" IS NULL OR "from_minute" BETWEEN 0 AND 1439) AND
    ("to_minute" IS NULL OR "to_minute" BETWEEN 0 AND 1439) AND
    ("from_minute" IS NULL OR "to_minute" IS NULL OR "from_minute" <= "to_minute")),
  ADD CONSTRAINT "waitlist_entries_booked" CHECK (("status" = 'BOOKED') = ("appointment_id" IS NOT NULL));
-- One open entry per client, service and day.
CREATE UNIQUE INDEX "waitlist_entries_one_open" ON "waitlist_entries" ("tenant_id", "customer_id", "service_id", "date")
  WHERE "status" IN ('WAITING', 'OFFERED');

-- An online deposit payment names the deposit it uses; nothing else names one.
ALTER TABLE "payments"
  ADD CONSTRAINT "payments_deposit_named" CHECK (
    ("method_type"::text = 'ONLINE_DEPOSIT') = ("booking_deposit_id" IS NOT NULL));

-- -----------------------------------------------------------------------------
-- 2. State guards (fire for every role)
-- -----------------------------------------------------------------------------

-- A booking keeps its reference and appointment; its status only moves on:
-- PENDING_PAYMENT → CONFIRMED | EXPIRED | CANCELLED, CONFIRMED → CANCELLED.
CREATE OR REPLACE FUNCTION online_bookings_guard_update() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.reference IS DISTINCT FROM OLD.reference OR NEW.appointment_id IS DISTINCT FROM OLD.appointment_id OR
     NEW.branch_id IS DISTINCT FROM OLD.branch_id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'online booking % keeps its reference, appointment and branch', OLD.id
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status = 'PENDING_PAYMENT' AND NEW.status IN ('CONFIRMED', 'EXPIRED', 'CANCELLED')) OR
       (OLD.status = 'CONFIRMED' AND NEW.status = 'CANCELLED')) THEN
    RAISE EXCEPTION 'online booking % cannot go from % to %', OLD.id, OLD.status, NEW.status
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "online_bookings_guard_update"
  BEFORE UPDATE ON "online_bookings"
  FOR EACH ROW EXECUTE FUNCTION online_bookings_guard_update();

-- A deposit keeps its amount and booking; the client changes only by a merge.
-- PENDING → PAID | FAILED | EXPIRED, FAILED → PAID | EXPIRED, EXPIRED → PAID
-- (paid after the hold), PAID → REFUNDED. A provider payment id, once
-- recorded, stays; refunds only ever grow.
CREATE OR REPLACE FUNCTION booking_deposits_guard_update() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.amount IS DISTINCT FROM OLD.amount OR NEW.currency_code IS DISTINCT FROM OLD.currency_code OR
     NEW.online_booking_id IS DISTINCT FROM OLD.online_booking_id OR NEW.branch_id IS DISTINCT FROM OLD.branch_id OR
     NEW.provider IS DISTINCT FROM OLD.provider OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'deposit % keeps its amount, booking and provider', OLD.id
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.provider_payment_id IS NOT NULL AND NEW.provider_payment_id IS DISTINCT FROM OLD.provider_payment_id THEN
    RAISE EXCEPTION 'deposit % keeps the provider payment it was paid with', OLD.id
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.refunded_amount < OLD.refunded_amount THEN
    RAISE EXCEPTION 'deposit % refunds cannot shrink', OLD.id
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status = 'PENDING' AND NEW.status IN ('PAID', 'FAILED', 'EXPIRED')) OR
       (OLD.status = 'FAILED' AND NEW.status IN ('PAID', 'EXPIRED')) OR
       (OLD.status = 'EXPIRED' AND NEW.status = 'PAID') OR
       (OLD.status = 'PAID' AND NEW.status = 'REFUNDED')) THEN
    RAISE EXCEPTION 'deposit % cannot go from % to %', OLD.id, OLD.status, NEW.status
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "booking_deposits_guard_update"
  BEFORE UPDATE ON "booking_deposits"
  FOR EACH ROW EXECUTE FUNCTION booking_deposits_guard_update();

-- The deposit ledger: applied = Σ ONLINE_DEPOSIT payments − Σ their reversals.
-- At commit: 0 ≤ applied, applied + refunded ≤ amount, and nothing is applied
-- from a deposit that was not paid.
CREATE OR REPLACE FUNCTION booking_deposits_check_balance() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  deposit_id uuid;
  d record;
  applied numeric;
BEGIN
  IF TG_TABLE_NAME = 'payments' THEN
    deposit_id := NEW.booking_deposit_id;
    IF deposit_id IS NULL THEN
      RETURN NULL;
    END IF;
  ELSE
    deposit_id := NEW.id;
  END IF;
  SELECT * INTO d FROM booking_deposits WHERE id = deposit_id;
  SELECT COALESCE(SUM(CASE WHEN kind = 'PAYMENT' THEN amount ELSE -amount END), 0)
    INTO applied
    FROM payments WHERE tenant_id = d.tenant_id AND booking_deposit_id = deposit_id;
  IF applied < 0 OR applied + d.refunded_amount > d.amount THEN
    RAISE EXCEPTION 'deposit % would be overused: % paid, % used, % refunded',
      deposit_id, d.amount, applied, d.refunded_amount
      USING ERRCODE = 'check_violation';
  END IF;
  IF applied > 0 AND d.status::text NOT IN ('PAID', 'REFUNDED') THEN
    RAISE EXCEPTION 'deposit % is % and cannot be used', deposit_id, d.status
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER "payments_deposit_balance"
  AFTER INSERT ON "payments"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION booking_deposits_check_balance();
CREATE CONSTRAINT TRIGGER "booking_deposits_balance"
  AFTER UPDATE ON "booking_deposits"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION booking_deposits_check_balance();

-- -----------------------------------------------------------------------------
-- 3. Runtime role (salon_app): least privilege. Bookings, deposits and
--    waitlist entries are never deleted (they end in a status); the services
--    offered online are a set the settings replace.
-- -----------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE         ON "online_booking_settings" TO salon_app;
GRANT SELECT, INSERT, DELETE         ON "online_booking_services" TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "online_bookings"         TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "booking_deposits"        TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "waitlist_entries"        TO salon_app;

-- System role (salon_system, BYPASSRLS): a payment provider's notice names a
-- deposit, not a business; the webhook finds the business from the deposit
-- id, then works inside it through salon_app (ADR-022 pattern).
GRANT SELECT ("id", "tenant_id", "status") ON "booking_deposits" TO salon_system;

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
  FOREACH t IN ARRAY ARRAY['online_booking_settings', 'online_booking_services', 'online_bookings',
                           'booking_deposits', 'waitlist_entries'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY "tenant_isolation" ON %I TO salon_app '
      'USING ("tenant_id" = (SELECT app_current_tenant_id())) '
      'WITH CHECK ("tenant_id" = (SELECT app_current_tenant_id()))', t);
  END LOOP;
END
$$;

-- -----------------------------------------------------------------------------
-- 5. Phase 9 permissions for businesses created before this release (same
--    one-off approach as Phases 2–8; the Business Owner needs no rows).
-- -----------------------------------------------------------------------------
INSERT INTO "permissions" ("id", "key", "scope", "description", "created_at", "updated_at")
SELECT gen_random_uuid(), p.key, 'TENANT', p.description, now(), now()
FROM (VALUES
  ('online-booking.manage',
   'Turn online booking on or off and set its rules: services offered, booking window, deposits')
) AS p(key, description)
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT r."tenant_id", r."id", p."id"
FROM "roles" r
JOIN "permissions" p ON p."key" = 'online-booking.manage'
WHERE r."is_system" AND r."key" = 'business-admin'
ON CONFLICT DO NOTHING;
