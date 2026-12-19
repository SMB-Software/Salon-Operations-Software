-- Migration: phase1_core_platform (Phase 1)
-- Generated part: prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma
-- CreateEnum
CREATE TYPE "verification_purpose" AS ENUM ('SIGN_UP', 'EMAIL_VERIFICATION', 'PASSWORD_RESET', 'INVITATION');

-- CreateEnum
CREATE TYPE "time_format" AS ENUM ('H12', 'H24');

-- AlterTable
ALTER TABLE "tenants" ADD COLUMN     "status_changed_at" TIMESTAMPTZ(6),
ADD COLUMN     "status_reason" VARCHAR(255);

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "failed_sign_in_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "locked_until" TIMESTAMPTZ(6),
ADD COLUMN     "password_changed_at" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "business_settings" (
    "tenant_id" UUID NOT NULL,
    "email" VARCHAR(254),
    "phone" VARCHAR(20),
    "website" VARCHAR(200),
    "address_line1" VARCHAR(200),
    "address_line2" VARCHAR(200),
    "city" VARCHAR(100),
    "region" VARCHAR(100),
    "postal_code" VARCHAR(20),
    "registration_number" VARCHAR(50),
    "tax_registration_number" VARCHAR(50),
    "invoice_prefix" VARCHAR(10) NOT NULL DEFAULT 'INV',
    "invoice_footer" VARCHAR(500),
    "service_charge_rate" DECIMAL(7,4),
    "prices_include_tax" BOOLEAN NOT NULL DEFAULT false,
    "brand_color" CHAR(7),
    "time_format" "time_format",
    "week_starts_on" SMALLINT NOT NULL DEFAULT 1,
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "business_settings_pkey" PRIMARY KEY ("tenant_id")
);

-- CreateTable
CREATE TABLE "branch_settings" (
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "invoice_prefix" VARCHAR(10),
    "invoice_footer" VARCHAR(500),
    "service_charge_rate" DECIMAL(7,4),
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "branch_settings_pkey" PRIMARY KEY ("tenant_id","branch_id")
);

-- CreateTable
CREATE TABLE "auth_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "active_tenant_id" UUID,
    "refresh_token_hash" CHAR(64) NOT NULL,
    "previous_token_hash" CHAR(64),
    "rotated_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "absolute_expires_at" TIMESTAMPTZ(6) NOT NULL,
    "last_used_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_reason" VARCHAR(32),
    "ip_address" VARCHAR(45),
    "user_agent" VARCHAR(255),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verification_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "purpose" "verification_purpose" NOT NULL,
    "tenant_id" UUID,
    "token_hash" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "consumed_at" TIMESTAMPTZ(6),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "verification_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "actor_user_id" UUID,
    "actor_name" VARCHAR(150),
    "actor_email" VARCHAR(254),
    "action" VARCHAR(100) NOT NULL,
    "entity_type" VARCHAR(50) NOT NULL,
    "entity_id" VARCHAR(64),
    "before" JSONB,
    "after" JSONB,
    "metadata" JSONB,
    "request_id" VARCHAR(128),
    "ip_address" VARCHAR(45),
    "user_agent" VARCHAR(255),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "auth_sessions_refresh_token_hash_key" ON "auth_sessions"("refresh_token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "auth_sessions_previous_token_hash_key" ON "auth_sessions"("previous_token_hash");

-- CreateIndex
CREATE INDEX "auth_sessions_user_id_revoked_at_idx" ON "auth_sessions"("user_id", "revoked_at");

-- CreateIndex
CREATE UNIQUE INDEX "verification_tokens_token_hash_key" ON "verification_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "verification_tokens_user_id_purpose_created_at_idx" ON "verification_tokens"("user_id", "purpose", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_tenant_id_created_at_id_idx" ON "audit_logs"("tenant_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "audit_logs_tenant_id_entity_type_entity_id_idx" ON "audit_logs"("tenant_id", "entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "audit_logs_actor_user_id_idx" ON "audit_logs"("actor_user_id");

-- AddForeignKey
ALTER TABLE "business_settings" ADD CONSTRAINT "business_settings_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_settings" ADD CONSTRAINT "branch_settings_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification_tokens" ADD CONSTRAINT "verification_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;



-- =============================================================================
-- Hand-written section (not generated by Prisma). Keep in step with
-- docs/05-multi-tenancy-design.md, docs/06-database-design.md and
-- docs/08-authentication-authorization.md.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Constraints Prisma cannot express
-- -----------------------------------------------------------------------------
ALTER TABLE "users" ADD CONSTRAINT "users_failed_sign_in_count_non_negative"
  CHECK ("failed_sign_in_count" >= 0);

ALTER TABLE "business_settings"
  ADD CONSTRAINT "business_settings_invoice_prefix_format" CHECK ("invoice_prefix" ~ '^[A-Z0-9-]{1,10}$'),
  ADD CONSTRAINT "business_settings_service_charge_range"  CHECK ("service_charge_rate" IS NULL OR ("service_charge_rate" >= 0 AND "service_charge_rate" <= 100)),
  ADD CONSTRAINT "business_settings_brand_color_format"    CHECK ("brand_color" IS NULL OR "brand_color" ~ '^#[0-9A-F]{6}$'),
  ADD CONSTRAINT "business_settings_week_starts_on_range"  CHECK ("week_starts_on" BETWEEN 1 AND 7);

ALTER TABLE "branch_settings"
  ADD CONSTRAINT "branch_settings_invoice_prefix_format" CHECK ("invoice_prefix" IS NULL OR "invoice_prefix" ~ '^[A-Z0-9-]{1,10}$'),
  ADD CONSTRAINT "branch_settings_service_charge_range"  CHECK ("service_charge_rate" IS NULL OR ("service_charge_rate" >= 0 AND "service_charge_rate" <= 100));

ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_expiry_order"
  CHECK ("expires_at" <= "absolute_expires_at");

-- Invitations always name a tenant; other purposes never do.
ALTER TABLE "verification_tokens" ADD CONSTRAINT "verification_tokens_tenant_matches_purpose"
  CHECK (("purpose" = 'INVITATION') = ("tenant_id" IS NOT NULL));

ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_action_format"
  CHECK ("action" ~ '^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$');

-- -----------------------------------------------------------------------------
-- 2. Audit log is append-only, for every role (owner included). Retention
--    purges, if ever needed, are a reviewed migration that disables the trigger.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION audit_logs_block_mutation() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only (% blocked)', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END
$$;

CREATE TRIGGER "audit_logs_append_only"
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION audit_logs_block_mutation();

CREATE TRIGGER "audit_logs_no_truncate"
  BEFORE TRUNCATE ON "audit_logs"
  FOR EACH STATEMENT EXECUTE FUNCTION audit_logs_block_mutation();

-- -----------------------------------------------------------------------------
-- 3. System role. Used only by SystemPrismaService (DATABASE_SYSTEM_URL) for
--    work that is cross-tenant by nature: sign-in, sessions, emailed tokens,
--    onboarding and platform administration. BYPASSRLS, but never a superuser
--    and never a table owner. Created NOLOGIN; each environment enables login
--    once (infrastructure/docker/postgres/init locally, scripts/db/ hosted).
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'salon_system') THEN
    CREATE ROLE salon_system NOLOGIN NOSUPERUSER BYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO salon_system;
GRANT SELECT, INSERT, UPDATE         ON "tenants"             TO salon_system;
GRANT SELECT, INSERT, UPDATE         ON "users"               TO salon_system;
GRANT SELECT                         ON "permissions"         TO salon_system;
GRANT SELECT, INSERT                 ON "branches"            TO salon_system;
GRANT SELECT, INSERT, UPDATE         ON "tenant_memberships"  TO salon_system;
GRANT SELECT, INSERT                 ON "membership_branches" TO salon_system;
GRANT SELECT, INSERT                 ON "roles"               TO salon_system;
GRANT SELECT, INSERT                 ON "role_permissions"    TO salon_system;
GRANT SELECT, INSERT                 ON "user_roles"          TO salon_system;
GRANT SELECT, INSERT                 ON "business_settings"   TO salon_system;
GRANT SELECT, INSERT, UPDATE, DELETE ON "auth_sessions"       TO salon_system;
GRANT SELECT, INSERT, UPDATE, DELETE ON "verification_tokens" TO salon_system;
GRANT SELECT, INSERT                 ON "audit_logs"          TO salon_system;

-- -----------------------------------------------------------------------------
-- 4. Runtime role (salon_app): least privilege on the new tables.
--    auth_sessions and verification_tokens: no grant at all.
-- -----------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE         ON "business_settings" TO salon_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "branch_settings"   TO salon_app;
GRANT SELECT, INSERT                 ON "audit_logs"        TO salon_app;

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
-- 5. Row-level security on every new table.
-- -----------------------------------------------------------------------------
ALTER TABLE "business_settings"   ENABLE ROW LEVEL SECURITY;
ALTER TABLE "branch_settings"     ENABLE ROW LEVEL SECURITY;
ALTER TABLE "auth_sessions"       ENABLE ROW LEVEL SECURITY;
ALTER TABLE "verification_tokens" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "audit_logs"          ENABLE ROW LEVEL SECURITY;

CREATE POLICY "tenant_isolation" ON "business_settings" TO salon_app
  USING ("tenant_id" = (SELECT app_current_tenant_id()))
  WITH CHECK ("tenant_id" = (SELECT app_current_tenant_id()));

CREATE POLICY "tenant_isolation" ON "branch_settings" TO salon_app
  USING ("tenant_id" = (SELECT app_current_tenant_id()))
  WITH CHECK ("tenant_id" = (SELECT app_current_tenant_id()));

-- Audit: the app reads and appends entries of the current tenant only.
-- Platform entries (tenant_id NULL) are invisible to it.
CREATE POLICY "tenant_read" ON "audit_logs" FOR SELECT TO salon_app
  USING ("tenant_id" = (SELECT app_current_tenant_id()));
CREATE POLICY "tenant_append" ON "audit_logs" FOR INSERT TO salon_app
  WITH CHECK ("tenant_id" = (SELECT app_current_tenant_id()));

-- auth_sessions and verification_tokens: no policy for salon_app, so it sees
-- nothing even if a grant were added by mistake. salon_system bypasses RLS.
