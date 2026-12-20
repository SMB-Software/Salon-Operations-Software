-- Migration: phase2_salon_operations (Phase 2)
-- Generated part: prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma
-- CreateEnum
CREATE TYPE "gender" AS ENUM ('FEMALE', 'MALE', 'OTHER');

-- CreateEnum
CREATE TYPE "employee_status" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "leave_type" AS ENUM ('ANNUAL', 'SICK', 'CASUAL', 'UNPAID', 'OTHER');

-- CreateEnum
CREATE TYPE "resource_type" AS ENUM ('ROOM', 'CHAIR', 'BED', 'STATION', 'EQUIPMENT', 'OTHER');

-- CreateEnum
CREATE TYPE "appointment_status" AS ENUM ('BOOKED', 'CONFIRMED', 'CHECKED_IN', 'IN_SERVICE', 'COMPLETED', 'CANCELLED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "appointment_source" AS ENUM ('FRONT_DESK', 'PHONE', 'WALK_IN', 'ONLINE');

-- CreateTable
CREATE TABLE "branch_business_hours" (
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "weekday" SMALLINT NOT NULL,
    "open_minute" SMALLINT NOT NULL,
    "close_minute" SMALLINT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "branch_business_hours_pkey" PRIMARY KEY ("tenant_id","branch_id","weekday")
);

-- CreateTable
CREATE TABLE "branch_closures" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "reason" VARCHAR(150),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "branch_closures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customers" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "full_name" VARCHAR(150) NOT NULL,
    "phone" VARCHAR(20),
    "email" VARCHAR(254),
    "gender" "gender",
    "date_of_birth" DATE,
    "address_line1" VARCHAR(200),
    "city" VARCHAR(100),
    "allergies" VARCHAR(1000),
    "preferred_locale" VARCHAR(16),
    "marketing_sms" BOOLEAN NOT NULL DEFAULT false,
    "marketing_whatsapp" BOOLEAN NOT NULL DEFAULT false,
    "marketing_email" BOOLEAN NOT NULL DEFAULT false,
    "consent_updated_at" TIMESTAMPTZ(6),
    "merged_into_id" UUID,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_notes" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "body" VARCHAR(2000) NOT NULL,
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "author_user_id" UUID,
    "author_name" VARCHAR(150),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "customer_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resources" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "type" "resource_type" NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "resources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_categories" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "service_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "services" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "category_id" UUID,
    "name" VARCHAR(150) NOT NULL,
    "description" VARCHAR(1000),
    "duration_minutes" SMALLINT NOT NULL,
    "price" DECIMAL(14,2) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_branch_prices" (
    "tenant_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "price" DECIMAL(14,2) NOT NULL,
    "duration_minutes" SMALLINT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "service_branch_prices_pkey" PRIMARY KEY ("tenant_id","service_id","branch_id")
);

-- CreateTable
CREATE TABLE "service_addons" (
    "tenant_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "addon_service_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_addons_pkey" PRIMARY KEY ("tenant_id","service_id","addon_service_id")
);

-- CreateTable
CREATE TABLE "service_resources" (
    "tenant_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "resource_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_resources_pkey" PRIMARY KEY ("tenant_id","service_id","resource_id")
);

-- CreateTable
CREATE TABLE "employees" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "user_id" UUID,
    "full_name" VARCHAR(150) NOT NULL,
    "job_title" VARCHAR(100),
    "phone" VARCHAR(20),
    "email" VARCHAR(254),
    "status" "employee_status" NOT NULL DEFAULT 'ACTIVE',
    "bookable" BOOLEAN NOT NULL DEFAULT true,
    "hired_on" DATE,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_services" (
    "tenant_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_services_pkey" PRIMARY KEY ("tenant_id","employee_id","service_id")
);

-- CreateTable
CREATE TABLE "employee_shifts" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "weekday" SMALLINT,
    "date" DATE,
    "start_minute" SMALLINT NOT NULL,
    "end_minute" SMALLINT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "employee_shifts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_leaves" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "type" "leave_type" NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "reason" VARCHAR(255),
    "created_by_id" UUID,
    "cancelled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "employee_leaves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_attendance" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "clock_in_at" TIMESTAMPTZ(6) NOT NULL,
    "clock_out_at" TIMESTAMPTZ(6),
    "note" VARCHAR(255),
    "recorded_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "employee_attendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointments" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "customer_id" UUID,
    "guest_name" VARCHAR(150),
    "status" "appointment_status" NOT NULL DEFAULT 'BOOKED',
    "source" "appointment_source" NOT NULL DEFAULT 'FRONT_DESK',
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "notes" VARCHAR(1000),
    "cancellation_reason" VARCHAR(255),
    "checked_in_at" TIMESTAMPTZ(6),
    "started_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "cancelled_at" TIMESTAMPTZ(6),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "appointments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_services" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "appointment_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "resource_id" UUID,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "price" DECIMAL(14,2) NOT NULL,
    "blocks_time" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "appointment_services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_status_history" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "appointment_id" UUID NOT NULL,
    "from_status" "appointment_status",
    "to_status" "appointment_status" NOT NULL,
    "reason" VARCHAR(255),
    "changed_by_id" UUID,
    "changed_by_name" VARCHAR(150),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "appointment_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "branch_closures_tenant_id_branch_id_date_key" ON "branch_closures"("tenant_id", "branch_id", "date");

-- CreateIndex
CREATE INDEX "customers_tenant_id_phone_idx" ON "customers"("tenant_id", "phone");

-- CreateIndex
CREATE INDEX "customers_tenant_id_full_name_idx" ON "customers"("tenant_id", "full_name");

-- CreateIndex
CREATE UNIQUE INDEX "customers_tenant_id_id_key" ON "customers"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "customer_notes_tenant_id_customer_id_created_at_idx" ON "customer_notes"("tenant_id", "customer_id", "created_at");

-- CreateIndex
CREATE INDEX "resources_tenant_id_branch_id_idx" ON "resources"("tenant_id", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "resources_tenant_id_id_key" ON "resources"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "service_categories_tenant_id_id_key" ON "service_categories"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "service_categories_tenant_id_name_key" ON "service_categories"("tenant_id", "name");

-- CreateIndex
CREATE INDEX "services_tenant_id_category_id_idx" ON "services"("tenant_id", "category_id");

-- CreateIndex
CREATE UNIQUE INDEX "services_tenant_id_id_key" ON "services"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "service_branch_prices_tenant_id_branch_id_idx" ON "service_branch_prices"("tenant_id", "branch_id");

-- CreateIndex
CREATE INDEX "service_addons_tenant_id_addon_service_id_idx" ON "service_addons"("tenant_id", "addon_service_id");

-- CreateIndex
CREATE INDEX "service_resources_tenant_id_resource_id_idx" ON "service_resources"("tenant_id", "resource_id");

-- CreateIndex
CREATE INDEX "employees_tenant_id_branch_id_idx" ON "employees"("tenant_id", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "employees_tenant_id_id_key" ON "employees"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "employees_tenant_id_user_id_key" ON "employees"("tenant_id", "user_id");

-- CreateIndex
CREATE INDEX "employee_services_tenant_id_service_id_idx" ON "employee_services"("tenant_id", "service_id");

-- CreateIndex
CREATE INDEX "employee_shifts_tenant_id_employee_id_idx" ON "employee_shifts"("tenant_id", "employee_id");

-- CreateIndex
CREATE INDEX "employee_shifts_tenant_id_branch_id_date_idx" ON "employee_shifts"("tenant_id", "branch_id", "date");

-- CreateIndex
CREATE INDEX "employee_leaves_tenant_id_employee_id_starts_at_idx" ON "employee_leaves"("tenant_id", "employee_id", "starts_at");

-- CreateIndex
CREATE INDEX "employee_attendance_tenant_id_employee_id_clock_in_at_idx" ON "employee_attendance"("tenant_id", "employee_id", "clock_in_at");

-- CreateIndex
CREATE INDEX "employee_attendance_tenant_id_branch_id_clock_in_at_idx" ON "employee_attendance"("tenant_id", "branch_id", "clock_in_at");

-- CreateIndex
CREATE INDEX "appointments_tenant_id_branch_id_starts_at_idx" ON "appointments"("tenant_id", "branch_id", "starts_at");

-- CreateIndex
CREATE INDEX "appointments_tenant_id_customer_id_starts_at_idx" ON "appointments"("tenant_id", "customer_id", "starts_at");

-- CreateIndex
CREATE UNIQUE INDEX "appointments_tenant_id_id_key" ON "appointments"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "appointment_services_tenant_id_appointment_id_idx" ON "appointment_services"("tenant_id", "appointment_id");

-- CreateIndex
CREATE INDEX "appointment_services_tenant_id_employee_id_starts_at_idx" ON "appointment_services"("tenant_id", "employee_id", "starts_at");

-- CreateIndex
CREATE INDEX "appointment_services_tenant_id_resource_id_starts_at_idx" ON "appointment_services"("tenant_id", "resource_id", "starts_at");

-- CreateIndex
CREATE INDEX "appointment_status_history_tenant_id_appointment_id_created_idx" ON "appointment_status_history"("tenant_id", "appointment_id", "created_at");

-- AddForeignKey
ALTER TABLE "branch_business_hours" ADD CONSTRAINT "branch_business_hours_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_closures" ADD CONSTRAINT "branch_closures_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_tenant_id_merged_into_id_fkey" FOREIGN KEY ("tenant_id", "merged_into_id") REFERENCES "customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_notes" ADD CONSTRAINT "customer_notes_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resources" ADD CONSTRAINT "resources_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_categories" ADD CONSTRAINT "service_categories_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "services" ADD CONSTRAINT "services_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "services" ADD CONSTRAINT "services_tenant_id_category_id_fkey" FOREIGN KEY ("tenant_id", "category_id") REFERENCES "service_categories"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_branch_prices" ADD CONSTRAINT "service_branch_prices_tenant_id_service_id_fkey" FOREIGN KEY ("tenant_id", "service_id") REFERENCES "services"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_branch_prices" ADD CONSTRAINT "service_branch_prices_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_addons" ADD CONSTRAINT "service_addons_tenant_id_service_id_fkey" FOREIGN KEY ("tenant_id", "service_id") REFERENCES "services"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_addons" ADD CONSTRAINT "service_addons_tenant_id_addon_service_id_fkey" FOREIGN KEY ("tenant_id", "addon_service_id") REFERENCES "services"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_resources" ADD CONSTRAINT "service_resources_tenant_id_service_id_fkey" FOREIGN KEY ("tenant_id", "service_id") REFERENCES "services"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_resources" ADD CONSTRAINT "service_resources_tenant_id_resource_id_fkey" FOREIGN KEY ("tenant_id", "resource_id") REFERENCES "resources"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_services" ADD CONSTRAINT "employee_services_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_services" ADD CONSTRAINT "employee_services_tenant_id_service_id_fkey" FOREIGN KEY ("tenant_id", "service_id") REFERENCES "services"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_shifts" ADD CONSTRAINT "employee_shifts_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_shifts" ADD CONSTRAINT "employee_shifts_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_leaves" ADD CONSTRAINT "employee_leaves_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_attendance" ADD CONSTRAINT "employee_attendance_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_attendance" ADD CONSTRAINT "employee_attendance_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_services" ADD CONSTRAINT "appointment_services_tenant_id_appointment_id_fkey" FOREIGN KEY ("tenant_id", "appointment_id") REFERENCES "appointments"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_services" ADD CONSTRAINT "appointment_services_tenant_id_service_id_fkey" FOREIGN KEY ("tenant_id", "service_id") REFERENCES "services"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_services" ADD CONSTRAINT "appointment_services_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_services" ADD CONSTRAINT "appointment_services_tenant_id_resource_id_fkey" FOREIGN KEY ("tenant_id", "resource_id") REFERENCES "resources"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_status_history" ADD CONSTRAINT "appointment_status_history_tenant_id_appointment_id_fkey" FOREIGN KEY ("tenant_id", "appointment_id") REFERENCES "appointments"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;



-- =============================================================================
-- Hand-written section (not generated by Prisma). Keep in step with
-- docs/05-multi-tenancy-design.md, docs/06-database-design.md and
-- docs/08-authentication-authorization.md.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Constraints Prisma cannot express
-- -----------------------------------------------------------------------------
ALTER TABLE "branch_business_hours"
  ADD CONSTRAINT "branch_business_hours_weekday_range" CHECK ("weekday" BETWEEN 1 AND 7),
  ADD CONSTRAINT "branch_business_hours_times"        CHECK ("open_minute" >= 0 AND "open_minute" < "close_minute" AND "close_minute" <= 1440);

ALTER TABLE "customers"
  ADD CONSTRAINT "customers_full_name_present" CHECK (length(btrim("full_name")) > 0),
  ADD CONSTRAINT "customers_phone_e164"        CHECK ("phone" IS NULL OR "phone" ~ '^\+[1-9][0-9]{6,14}$'),
  ADD CONSTRAINT "customers_email_lowercase"   CHECK ("email" IS NULL OR "email" = lower("email")),
  -- A merged profile is always soft-deleted, and never merged into itself.
  ADD CONSTRAINT "customers_merge_state"       CHECK ("merged_into_id" IS NULL OR ("deleted_at" IS NOT NULL AND "merged_into_id" <> "id"));

ALTER TABLE "customer_notes"
  ADD CONSTRAINT "customer_notes_body_present" CHECK (length(btrim("body")) > 0);

ALTER TABLE "resources"
  ADD CONSTRAINT "resources_name_present" CHECK (length(btrim("name")) > 0);

ALTER TABLE "service_categories"
  ADD CONSTRAINT "service_categories_name_present" CHECK (length(btrim("name")) > 0);
-- "Hair" and "hair" are the same category (the service maps this to 409 CATEGORY_NAME_TAKEN).
CREATE UNIQUE INDEX "service_categories_tenant_id_lower_name_key"
  ON "service_categories" ("tenant_id", lower("name"));

ALTER TABLE "services"
  ADD CONSTRAINT "services_name_present"    CHECK (length(btrim("name")) > 0),
  ADD CONSTRAINT "services_duration_range"  CHECK ("duration_minutes" BETWEEN 5 AND 720),
  ADD CONSTRAINT "services_price_non_negative" CHECK ("price" >= 0);

ALTER TABLE "service_branch_prices"
  ADD CONSTRAINT "service_branch_prices_price_non_negative" CHECK ("price" >= 0),
  ADD CONSTRAINT "service_branch_prices_duration_range"     CHECK ("duration_minutes" IS NULL OR "duration_minutes" BETWEEN 5 AND 720);

ALTER TABLE "service_addons"
  ADD CONSTRAINT "service_addons_not_self" CHECK ("service_id" <> "addon_service_id");

ALTER TABLE "employees"
  ADD CONSTRAINT "employees_full_name_present" CHECK (length(btrim("full_name")) > 0),
  ADD CONSTRAINT "employees_phone_e164"        CHECK ("phone" IS NULL OR "phone" ~ '^\+[1-9][0-9]{6,14}$'),
  ADD CONSTRAINT "employees_email_lowercase"   CHECK ("email" IS NULL OR "email" = lower("email"));

ALTER TABLE "employee_shifts"
  ADD CONSTRAINT "employee_shifts_weekly_xor_dated" CHECK (("weekday" IS NULL) <> ("date" IS NULL)),
  ADD CONSTRAINT "employee_shifts_weekday_range"    CHECK ("weekday" IS NULL OR "weekday" BETWEEN 1 AND 7),
  ADD CONSTRAINT "employee_shifts_times"            CHECK ("start_minute" >= 0 AND "start_minute" < "end_minute" AND "end_minute" <= 1440);

ALTER TABLE "employee_leaves"
  ADD CONSTRAINT "employee_leaves_order" CHECK ("starts_at" < "ends_at");

ALTER TABLE "employee_attendance"
  ADD CONSTRAINT "employee_attendance_order" CHECK ("clock_out_at" IS NULL OR "clock_in_at" < "clock_out_at");

ALTER TABLE "appointments"
  ADD CONSTRAINT "appointments_order"             CHECK ("starts_at" < "ends_at"),
  ADD CONSTRAINT "appointments_customer_or_guest" CHECK ("customer_id" IS NOT NULL OR "guest_name" IS NOT NULL);

ALTER TABLE "appointment_services"
  ADD CONSTRAINT "appointment_services_order"              CHECK ("starts_at" < "ends_at"),
  ADD CONSTRAINT "appointment_services_price_non_negative" CHECK ("price" >= 0);

-- -----------------------------------------------------------------------------
-- 2. Double-booking prevention (R4): the database rejects overlapping lines
--    for one employee, and for one resource, while they block time. Holds
--    under concurrent requests: the second transaction waits for the first
--    and then fails with exclusion_violation (23P01), which the API turns
--    into 409 SLOT_TAKEN. Ranges are half-open, so back-to-back is allowed.
-- -----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "appointment_services" ADD CONSTRAINT "appointment_services_no_employee_overlap"
  EXCLUDE USING gist (
    "tenant_id" WITH =,
    "employee_id" WITH =,
    tstzrange("starts_at", "ends_at", '[)') WITH &&
  ) WHERE ("blocks_time");

ALTER TABLE "appointment_services" ADD CONSTRAINT "appointment_services_no_resource_overlap"
  EXCLUDE USING gist (
    "tenant_id" WITH =,
    "resource_id" WITH =,
    tstzrange("starts_at", "ends_at", '[)') WITH &&
  ) WHERE ("blocks_time" AND "resource_id" IS NOT NULL);

-- One open clock-in per employee.
CREATE UNIQUE INDEX "employee_attendance_one_open"
  ON "employee_attendance" ("tenant_id", "employee_id") WHERE "clock_out_at" IS NULL;

-- -----------------------------------------------------------------------------
-- 3. Status history is append-only: UPDATE is blocked for every role, and
--    salon_app has no DELETE grant (appointments themselves are never deleted).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION appointment_status_history_block_mutation() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'appointment_status_history is append-only (% blocked)', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END
$$;

CREATE TRIGGER "appointment_status_history_append_only"
  BEFORE UPDATE ON "appointment_status_history"
  FOR EACH ROW EXECUTE FUNCTION appointment_status_history_block_mutation();

-- -----------------------------------------------------------------------------
-- 4. Runtime role (salon_app): least privilege. Master data is soft-deleted,
--    so customers, employees, services and resources get no DELETE.
--    salon_system needs nothing here (onboarding creates none of these rows).
-- -----------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON "branch_business_hours"      TO salon_app;
GRANT SELECT, INSERT, DELETE         ON "branch_closures"            TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "customers"                  TO salon_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "customer_notes"             TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "resources"                  TO salon_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "service_categories"         TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "services"                   TO salon_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "service_branch_prices"      TO salon_app;
GRANT SELECT, INSERT, DELETE         ON "service_addons"             TO salon_app;
GRANT SELECT, INSERT, DELETE         ON "service_resources"          TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "employees"                  TO salon_app;
GRANT SELECT, INSERT, DELETE         ON "employee_services"          TO salon_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "employee_shifts"            TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "employee_leaves"            TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "employee_attendance"        TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "appointments"               TO salon_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "appointment_services"       TO salon_app;
GRANT SELECT, INSERT                 ON "appointment_status_history" TO salon_app;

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
    'branch_business_hours', 'branch_closures', 'customers', 'customer_notes',
    'resources', 'service_categories', 'services', 'service_branch_prices',
    'service_addons', 'service_resources', 'employees', 'employee_services',
    'employee_shifts', 'employee_leaves', 'employee_attendance', 'appointments',
    'appointment_services', 'appointment_status_history'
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
-- 6. Phase 2 permissions for businesses created before this release.
--    New businesses get them from SYSTEM_TENANT_ROLES (packages/shared/src/
--    roles.ts) at onboarding; this one-off grant gives existing system roles
--    the same Phase 2 defaults. It runs once, so later edits by a business
--    are never overwritten. The seed refreshes the descriptions.
--    The Business Owner role needs no rows: it holds every permission.
-- -----------------------------------------------------------------------------
INSERT INTO "permissions" ("id", "key", "scope", "description", "created_at", "updated_at")
SELECT gen_random_uuid(), p.key, 'TENANT', p.description, now(), now()
FROM (VALUES
  ('customers.view', 'View clients, their notes and history'),
  ('customers.manage', 'Add and edit clients, notes and marketing consent'),
  ('customers.merge', 'Merge duplicate client profiles'),
  ('employees.view', 'View staff profiles and rosters'),
  ('employees.manage', 'Manage staff profiles, skills, rosters and leave'),
  ('attendance.record', 'Clock staff in and out'),
  ('services.view', 'View the service catalogue and resources'),
  ('services.manage', 'Manage services, prices, add-ons and resources'),
  ('appointments.view', 'View every appointment at accessible branches'),
  ('appointments.view-own', 'View appointments you perform (staff with a login)'),
  ('appointments.create', 'Book appointments and walk-ins'),
  ('appointments.update', 'Reschedule, edit, check in and complete appointments'),
  ('appointments.cancel', 'Cancel appointments and mark no-shows')
) AS p(key, description)
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT r."tenant_id", r."id", p."id"
FROM "roles" r
JOIN (VALUES
  ('business-admin', 'customers.view'),
  ('business-admin', 'customers.manage'),
  ('business-admin', 'employees.view'),
  ('business-admin', 'attendance.record'),
  ('business-admin', 'services.view'),
  ('business-admin', 'appointments.view'),
  ('business-admin', 'appointments.view-own'),
  ('business-admin', 'appointments.create'),
  ('business-admin', 'appointments.update'),
  ('business-admin', 'appointments.cancel'),
  ('business-admin', 'customers.merge'),
  ('business-admin', 'employees.manage'),
  ('business-admin', 'services.manage'),
  ('branch-manager', 'customers.view'),
  ('branch-manager', 'customers.manage'),
  ('branch-manager', 'employees.view'),
  ('branch-manager', 'attendance.record'),
  ('branch-manager', 'services.view'),
  ('branch-manager', 'appointments.view'),
  ('branch-manager', 'appointments.view-own'),
  ('branch-manager', 'appointments.create'),
  ('branch-manager', 'appointments.update'),
  ('branch-manager', 'appointments.cancel'),
  ('branch-manager', 'customers.merge'),
  ('branch-manager', 'employees.manage'),
  ('receptionist', 'customers.view'),
  ('receptionist', 'customers.manage'),
  ('receptionist', 'employees.view'),
  ('receptionist', 'attendance.record'),
  ('receptionist', 'services.view'),
  ('receptionist', 'appointments.view'),
  ('receptionist', 'appointments.view-own'),
  ('receptionist', 'appointments.create'),
  ('receptionist', 'appointments.update'),
  ('receptionist', 'appointments.cancel'),
  ('beautician', 'services.view'),
  ('beautician', 'appointments.view-own'),
  ('accountant', 'customers.view'),
  ('accountant', 'employees.view'),
  ('accountant', 'services.view'),
  ('accountant', 'appointments.view'),
  ('inventory-manager', 'services.view')
) AS g(role_key, permission_key) ON g.role_key = r."key"
JOIN "permissions" p ON p."key" = g.permission_key
WHERE r."is_system"
ON CONFLICT DO NOTHING;
