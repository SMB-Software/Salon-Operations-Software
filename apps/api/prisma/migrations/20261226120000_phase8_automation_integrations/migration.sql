-- Migration: phase8_automation_integrations (Phase 8)
-- Generated part: prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma
-- CreateEnum
CREATE TYPE "message_channel" AS ENUM ('SMS', 'WHATSAPP', 'EMAIL');

-- CreateEnum
CREATE TYPE "message_purpose" AS ENUM ('TRANSACTIONAL', 'MARKETING');

-- CreateEnum
CREATE TYPE "notification_status" AS ENUM ('PENDING', 'SENDING', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'SKIPPED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "delivery_kind" AS ENUM ('ATTEMPT', 'RECEIPT');

-- CreateEnum
CREATE TYPE "campaign_status" AS ENUM ('DRAFT', 'SCHEDULED', 'SENDING', 'SENT', 'CANCELLED');

-- CreateEnum
CREATE TYPE "staff_notification_kind" AS ENUM ('LOW_STOCK', 'CAMPAIGN_SENT', 'MESSAGES_FAILING');

-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "reminders_email" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "reminders_sms" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "reminders_whatsapp" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "outbox_events" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "type" VARCHAR(64) NOT NULL,
    "aggregate_id" UUID,
    "payload" JSONB NOT NULL,
    "available_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dispatched_at" TIMESTAMPTZ(6),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_settings" (
    "tenant_id" UUID NOT NULL,
    "sms_enabled" BOOLEAN NOT NULL DEFAULT true,
    "whatsapp_enabled" BOOLEAN NOT NULL DEFAULT true,
    "email_enabled" BOOLEAN NOT NULL DEFAULT true,
    "channel_order" "message_channel"[] DEFAULT ARRAY['WHATSAPP', 'SMS', 'EMAIL']::"message_channel"[],
    "confirmations" BOOLEAN NOT NULL DEFAULT true,
    "reschedules" BOOLEAN NOT NULL DEFAULT true,
    "cancellations" BOOLEAN NOT NULL DEFAULT true,
    "reminders" BOOLEAN NOT NULL DEFAULT true,
    "reminder_hours_before" SMALLINT NOT NULL DEFAULT 24,
    "expiry_notices" BOOLEAN NOT NULL DEFAULT true,
    "quiet_hours_start" SMALLINT,
    "quiet_hours_end" SMALLINT,
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "notification_settings_pkey" PRIMARY KEY ("tenant_id")
);

-- CreateTable
CREATE TABLE "notification_templates" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "event" VARCHAR(64) NOT NULL,
    "channel" "message_channel" NOT NULL,
    "locale" VARCHAR(16) NOT NULL,
    "subject" VARCHAR(150),
    "body" VARCHAR(1600) NOT NULL,
    "whatsapp_template_name" VARCHAR(100),
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "notification_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "customer_id" UUID,
    "branch_id" UUID,
    "appointment_id" UUID,
    "campaign_id" UUID,
    "channel" "message_channel",
    "purpose" "message_purpose" NOT NULL,
    "event" VARCHAR(64) NOT NULL,
    "locale" VARCHAR(16) NOT NULL,
    "recipient" VARCHAR(254),
    "subject" VARCHAR(150),
    "body" VARCHAR(2000) NOT NULL,
    "status" "notification_status" NOT NULL DEFAULT 'PENDING',
    "skip_reason" VARCHAR(32),
    "provider_template" JSONB,
    "dedupe_key" VARCHAR(200) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "provider" VARCHAR(32),
    "provider_message_id" VARCHAR(128),
    "last_error" VARCHAR(500),
    "send_after" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sending_since" TIMESTAMPTZ(6),
    "sent_at" TIMESTAMPTZ(6),
    "delivered_at" TIMESTAMPTZ(6),
    "read_at" TIMESTAMPTZ(6),
    "failed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "message_deliveries" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "notification_id" UUID NOT NULL,
    "kind" "delivery_kind" NOT NULL,
    "status" "notification_status" NOT NULL,
    "provider" VARCHAR(32) NOT NULL,
    "provider_message_id" VARCHAR(128),
    "error" VARCHAR(500),
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "message_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_notifications" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID,
    "kind" "staff_notification_kind" NOT NULL,
    "permission" VARCHAR(64) NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "body" VARCHAR(1000) NOT NULL,
    "link" VARCHAR(300),
    "dedupe_key" VARCHAR(200) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_notification_reads" (
    "tenant_id" UUID NOT NULL,
    "notification_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "read_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_notification_reads_pkey" PRIMARY KEY ("tenant_id","notification_id","user_id")
);

-- CreateTable
CREATE TABLE "customer_segments" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(255),
    "rules" JSONB NOT NULL,
    "archived_at" TIMESTAMPTZ(6),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "customer_segments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaigns" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "segment_id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "channel" "message_channel" NOT NULL,
    "subject" VARCHAR(150),
    "body" VARCHAR(1600) NOT NULL,
    "status" "campaign_status" NOT NULL DEFAULT 'DRAFT',
    "scheduled_at" TIMESTAMPTZ(6),
    "started_at" TIMESTAMPTZ(6),
    "recipient_count" INTEGER,
    "completed_at" TIMESTAMPTZ(6),
    "cancelled_at" TIMESTAMPTZ(6),
    "created_by_id" UUID,
    "created_by_name" VARCHAR(150),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "outbox_events_tenant_id_created_at_idx" ON "outbox_events"("tenant_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "notification_templates_tenant_id_event_channel_locale_key" ON "notification_templates"("tenant_id", "event", "channel", "locale");

-- CreateIndex
CREATE INDEX "notifications_tenant_id_created_at_idx" ON "notifications"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX "notifications_tenant_id_customer_id_created_at_idx" ON "notifications"("tenant_id", "customer_id", "created_at");

-- CreateIndex
CREATE INDEX "notifications_tenant_id_appointment_id_idx" ON "notifications"("tenant_id", "appointment_id");

-- CreateIndex
CREATE INDEX "notifications_tenant_id_campaign_id_status_idx" ON "notifications"("tenant_id", "campaign_id", "status");

-- CreateIndex
CREATE INDEX "notifications_provider_provider_message_id_idx" ON "notifications"("provider", "provider_message_id");

-- CreateIndex
CREATE INDEX "notifications_status_send_after_idx" ON "notifications"("status", "send_after");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_tenant_id_id_key" ON "notifications"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_tenant_id_dedupe_key_key" ON "notifications"("tenant_id", "dedupe_key");

-- CreateIndex
CREATE INDEX "message_deliveries_tenant_id_notification_id_occurred_at_idx" ON "message_deliveries"("tenant_id", "notification_id", "occurred_at");

-- CreateIndex
CREATE INDEX "staff_notifications_tenant_id_created_at_idx" ON "staff_notifications"("tenant_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "staff_notifications_tenant_id_id_key" ON "staff_notifications"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "staff_notifications_tenant_id_dedupe_key_key" ON "staff_notifications"("tenant_id", "dedupe_key");

-- CreateIndex
CREATE INDEX "staff_notification_reads_tenant_id_user_id_idx" ON "staff_notification_reads"("tenant_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_segments_tenant_id_id_key" ON "customer_segments"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "campaigns_tenant_id_created_at_idx" ON "campaigns"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX "campaigns_status_scheduled_at_idx" ON "campaigns"("status", "scheduled_at");

-- CreateIndex
CREATE UNIQUE INDEX "campaigns_tenant_id_id_key" ON "campaigns"("tenant_id", "id");

-- AddForeignKey
ALTER TABLE "outbox_events" ADD CONSTRAINT "outbox_events_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_settings" ADD CONSTRAINT "notification_settings_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_templates" ADD CONSTRAINT "notification_templates_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_tenant_id_appointment_id_fkey" FOREIGN KEY ("tenant_id", "appointment_id") REFERENCES "appointments"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_tenant_id_campaign_id_fkey" FOREIGN KEY ("tenant_id", "campaign_id") REFERENCES "campaigns"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_deliveries" ADD CONSTRAINT "message_deliveries_tenant_id_notification_id_fkey" FOREIGN KEY ("tenant_id", "notification_id") REFERENCES "notifications"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_notifications" ADD CONSTRAINT "staff_notifications_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_notifications" ADD CONSTRAINT "staff_notifications_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_notification_reads" ADD CONSTRAINT "staff_notification_reads_tenant_id_notification_id_fkey" FOREIGN KEY ("tenant_id", "notification_id") REFERENCES "staff_notifications"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_notification_reads" ADD CONSTRAINT "staff_notification_reads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_segments" ADD CONSTRAINT "customer_segments_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_tenant_id_segment_id_fkey" FOREIGN KEY ("tenant_id", "segment_id") REFERENCES "customer_segments"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =============================================================================
-- Hand-written part (docs/19-module-development-guidelines.md): constraints,
-- the consent guard, state guards, grants, row-level security, permissions.
--
-- Consent is checked twice: by the API when a message is planned and again
-- here, by a trigger, at the moment a message is claimed for sending. A
-- message to a client who has not agreed to its purpose on its channel
-- cannot reach SENDING, whatever the code does (Phase 8 acceptance).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Constraints
-- -----------------------------------------------------------------------------

ALTER TABLE "outbox_events"
  ADD CONSTRAINT "outbox_events_type_format" CHECK ("type" ~ '^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$'),
  ADD CONSTRAINT "outbox_events_payload_object" CHECK (jsonb_typeof("payload") = 'object'),
  ADD CONSTRAINT "outbox_events_attempts" CHECK ("attempts" >= 0);
-- What the relay scans: undispatched events, oldest first.
CREATE INDEX "outbox_events_pending_idx" ON "outbox_events" ("available_at")
  WHERE "dispatched_at" IS NULL;

ALTER TABLE "notification_settings"
  ADD CONSTRAINT "notification_settings_reminder_hours" CHECK ("reminder_hours_before" BETWEEN 1 AND 168),
  ADD CONSTRAINT "notification_settings_quiet_hours" CHECK (
    ("quiet_hours_start" IS NULL) = ("quiet_hours_end" IS NULL) AND
    ("quiet_hours_start" IS NULL OR ("quiet_hours_start" BETWEEN 0 AND 1439 AND
                                     "quiet_hours_end" BETWEEN 0 AND 1439))),
  ADD CONSTRAINT "notification_settings_channel_order" CHECK (cardinality("channel_order") BETWEEN 1 AND 3);

ALTER TABLE "notification_templates"
  ADD CONSTRAINT "notification_templates_body_present" CHECK (length(btrim("body")) > 0),
  ADD CONSTRAINT "notification_templates_locale" CHECK ("locale" IN ('en-LK', 'si-LK', 'ta-LK')),
  -- Email needs a subject; SMS and WhatsApp have none.
  ADD CONSTRAINT "notification_templates_subject" CHECK (
    ("channel"::text = 'EMAIL') = ("subject" IS NOT NULL AND length(btrim("subject")) > 0));

ALTER TABLE "notifications"
  ADD CONSTRAINT "notifications_attempts" CHECK ("attempts" >= 0),
  -- A skipped message says why; nothing else carries a skip reason.
  ADD CONSTRAINT "notifications_skip_reason" CHECK (("status"::text = 'SKIPPED') = ("skip_reason" IS NOT NULL)),
  -- Only a skipped message may lack a client, a channel or an address.
  ADD CONSTRAINT "notifications_addressed" CHECK (
    "status"::text = 'SKIPPED' OR
    ("customer_id" IS NOT NULL AND "channel" IS NOT NULL AND "recipient" IS NOT NULL)),
  ADD CONSTRAINT "notifications_sent_at" CHECK (
    "status"::text NOT IN ('SENT', 'DELIVERED', 'READ') OR "sent_at" IS NOT NULL),
  ADD CONSTRAINT "notifications_sending_since" CHECK (("status"::text = 'SENDING') = ("sending_since" IS NOT NULL)),
  -- Marketing messages belong to a campaign; transactional ones never do.
  ADD CONSTRAINT "notifications_campaign" CHECK (
    ("purpose"::text = 'MARKETING') = ("campaign_id" IS NOT NULL));

ALTER TABLE "staff_notifications"
  ADD CONSTRAINT "staff_notifications_title_present" CHECK (length(btrim("title")) > 0);

ALTER TABLE "customer_segments"
  ADD CONSTRAINT "customer_segments_name_present" CHECK (length(btrim("name")) > 0),
  ADD CONSTRAINT "customer_segments_rules_object" CHECK (jsonb_typeof("rules") = 'object');
CREATE UNIQUE INDEX "customer_segments_tenant_id_lower_name_key"
  ON "customer_segments" ("tenant_id", lower("name"));

ALTER TABLE "campaigns"
  ADD CONSTRAINT "campaigns_name_present" CHECK (length(btrim("name")) > 0),
  ADD CONSTRAINT "campaigns_body_present" CHECK (length(btrim("body")) > 0),
  ADD CONSTRAINT "campaigns_subject" CHECK (
    ("channel"::text = 'EMAIL') = ("subject" IS NOT NULL AND length(btrim("subject")) > 0)),
  ADD CONSTRAINT "campaigns_scheduled" CHECK ("status"::text <> 'SCHEDULED' OR "scheduled_at" IS NOT NULL),
  ADD CONSTRAINT "campaigns_cancelled" CHECK (("status"::text = 'CANCELLED') = ("cancelled_at" IS NOT NULL)),
  ADD CONSTRAINT "campaigns_recipient_count" CHECK ("recipient_count" IS NULL OR "recipient_count" >= 0),
  ADD CONSTRAINT "campaigns_sent" CHECK ("status"::text <> 'SENT' OR ("completed_at" IS NOT NULL AND "recipient_count" IS NOT NULL));

-- -----------------------------------------------------------------------------
-- 2. The consent guard and state guards (fire for every role)
-- -----------------------------------------------------------------------------

-- A message becomes SENDING only for a client who exists, is not deleted, and
-- has agreed to messages of its purpose on its channel right now.
CREATE OR REPLACE FUNCTION notifications_require_consent() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  allowed boolean;
BEGIN
  IF NEW.status::text <> 'SENDING' OR (TG_OP = 'UPDATE' AND OLD.status::text = 'SENDING') THEN
    RETURN NEW;
  END IF;
  SELECT CASE
           WHEN NEW.purpose::text = 'MARKETING' THEN
             CASE NEW.channel::text WHEN 'SMS' THEN c.marketing_sms
                                    WHEN 'WHATSAPP' THEN c.marketing_whatsapp
                                    WHEN 'EMAIL' THEN c.marketing_email END
           ELSE
             CASE NEW.channel::text WHEN 'SMS' THEN c.reminders_sms
                                    WHEN 'WHATSAPP' THEN c.reminders_whatsapp
                                    WHEN 'EMAIL' THEN c.reminders_email END
         END
    INTO allowed
    FROM "customers" c
   WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.customer_id AND c.deleted_at IS NULL;
  IF allowed IS NOT TRUE THEN
    RAISE EXCEPTION 'no consent: % message % cannot be sent on %', NEW.purpose, NEW.id, NEW.channel
      USING ERRCODE = 'check_violation', CONSTRAINT = 'notifications_consent';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "notifications_require_consent"
  BEFORE INSERT OR UPDATE OF "status" ON "notifications"
  FOR EACH ROW EXECUTE FUNCTION notifications_require_consent();

-- What a message says and who it is for are frozen once it is made; only its
-- progress changes. A final message never goes back to PENDING except a
-- FAILED one being resent.
CREATE OR REPLACE FUNCTION notifications_guard_update() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR
     NEW.channel IS DISTINCT FROM OLD.channel OR
     NEW.purpose IS DISTINCT FROM OLD.purpose OR
     NEW.event IS DISTINCT FROM OLD.event OR
     NEW.recipient IS DISTINCT FROM OLD.recipient OR
     NEW.subject IS DISTINCT FROM OLD.subject OR
     NEW.body IS DISTINCT FROM OLD.body OR
     NEW.provider_template IS DISTINCT FROM OLD.provider_template OR
     NEW.dedupe_key IS DISTINCT FROM OLD.dedupe_key OR
     NEW.campaign_id IS DISTINCT FROM OLD.campaign_id OR
     NEW.appointment_id IS DISTINCT FROM OLD.appointment_id OR
     NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'notification % keeps its content and recipient', OLD.id
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.status::text IN ('SKIPPED', 'CANCELLED') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'notification % was %: it cannot change', OLD.id, OLD.status
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.status::text IN ('SENT', 'DELIVERED', 'READ') AND
     NEW.status::text IN ('PENDING', 'SENDING') THEN
    RAISE EXCEPTION 'notification % was sent: it is never sent again', OLD.id
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "notifications_guard_update"
  BEFORE UPDATE ON "notifications"
  FOR EACH ROW EXECUTE FUNCTION notifications_guard_update();

-- The delivery log, staff notices and outbox payloads never change.
CREATE TRIGGER "message_deliveries_append_only"
  BEFORE UPDATE ON "message_deliveries"
  FOR EACH ROW EXECUTE FUNCTION financial_row_append_only();
CREATE TRIGGER "staff_notifications_append_only"
  BEFORE UPDATE ON "staff_notifications"
  FOR EACH ROW EXECUTE FUNCTION financial_row_append_only();

CREATE OR REPLACE FUNCTION outbox_events_guard_update() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.type IS DISTINCT FROM OLD.type OR
     NEW.payload IS DISTINCT FROM OLD.payload OR NEW.aggregate_id IS DISTINCT FROM OLD.aggregate_id OR
     NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'outbox event % keeps what it announced', OLD.id
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "outbox_events_guard_update"
  BEFORE UPDATE ON "outbox_events"
  FOR EACH ROW EXECUTE FUNCTION outbox_events_guard_update();

-- A campaign's content and audience change only while it is a draft or
-- scheduled; SENT and CANCELLED are final.
CREATE OR REPLACE FUNCTION campaigns_guard_update() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status::text IN ('SENT', 'CANCELLED') THEN
    RAISE EXCEPTION 'campaign % is %: it cannot change', OLD.id, OLD.status
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.status::text = 'SENDING' AND (
       NEW.segment_id IS DISTINCT FROM OLD.segment_id OR NEW.channel IS DISTINCT FROM OLD.channel OR
       NEW.subject IS DISTINCT FROM OLD.subject OR NEW.body IS DISTINCT FROM OLD.body OR
       NEW.status::text IN ('DRAFT', 'SCHEDULED')) THEN
    RAISE EXCEPTION 'campaign % is being sent: its content is fixed', OLD.id
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.created_by_id IS DISTINCT FROM OLD.created_by_id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'campaign % keeps who created it and when', OLD.id
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "campaigns_guard_update"
  BEFORE UPDATE ON "campaigns"
  FOR EACH ROW EXECUTE FUNCTION campaigns_guard_update();

-- -----------------------------------------------------------------------------
-- 3. Runtime role (salon_app): least privilege. Messages and their log are
--    never deleted; a business's own template can be removed (back to the
--    built-in text).
-- -----------------------------------------------------------------------------
GRANT SELECT, INSERT                 ON "outbox_events"            TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "notification_settings"    TO salon_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "notification_templates"   TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "notifications"            TO salon_app;
GRANT SELECT, INSERT                 ON "message_deliveries"       TO salon_app;
GRANT SELECT, INSERT                 ON "staff_notifications"      TO salon_app;
GRANT SELECT, INSERT                 ON "staff_notification_reads" TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "customer_segments"        TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "campaigns"                TO salon_app;

-- System role (salon_system, BYPASSRLS): the worker's cross-business reads
-- only (ADR-022). It relays the outbox (and prunes what was relayed long ago),
-- finds messages whose job was lost, matches provider receipts and STOP
-- replies to a business, and finds campaigns that are due. It changes no
-- message: every change goes through salon_app inside one business's context.
GRANT SELECT, UPDATE, DELETE ON "outbox_events" TO salon_system;
GRANT SELECT ("id", "tenant_id", "customer_id", "channel", "purpose", "status", "recipient",
              "provider", "provider_message_id", "send_after", "sending_since", "updated_at",
              "created_at")
  ON "notifications" TO salon_system;
GRANT SELECT ("id", "tenant_id", "status", "scheduled_at") ON "campaigns" TO salon_system;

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
  FOREACH t IN ARRAY ARRAY['outbox_events', 'notification_settings', 'notification_templates',
                           'notifications', 'message_deliveries', 'staff_notifications',
                           'staff_notification_reads', 'customer_segments', 'campaigns'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY "tenant_isolation" ON %I TO salon_app '
      'USING ("tenant_id" = (SELECT app_current_tenant_id())) '
      'WITH CHECK ("tenant_id" = (SELECT app_current_tenant_id()))', t);
  END LOOP;
END
$$;

-- -----------------------------------------------------------------------------
-- 5. Phase 8 permissions for businesses created before this release (same
--    one-off approach as Phases 2–7; the Business Owner needs no rows).
-- -----------------------------------------------------------------------------
INSERT INTO "permissions" ("id", "key", "scope", "description", "created_at", "updated_at")
SELECT gen_random_uuid(), p.key, 'TENANT', p.description, now(), now()
FROM (VALUES
  ('notifications.view', 'View the messages sent to clients and whether they were delivered'),
  ('notifications.manage', 'Change message settings and templates, resend failed messages'),
  ('marketing.view', 'View client segments and campaigns'),
  ('marketing.manage', 'Create client segments and campaigns; send, schedule and cancel campaigns')
) AS p(key, description)
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT r."tenant_id", r."id", p."id"
FROM "roles" r
JOIN "permissions" p ON p."key" IN (
  'notifications.view', 'notifications.manage', 'marketing.view', 'marketing.manage')
WHERE r."is_system" AND r."key" = 'business-admin'
ON CONFLICT DO NOTHING;

INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT r."tenant_id", r."id", p."id"
FROM "roles" r
JOIN "permissions" p ON p."key" IN ('notifications.view', 'marketing.view')
WHERE r."is_system" AND r."key" = 'branch-manager'
ON CONFLICT DO NOTHING;

INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT r."tenant_id", r."id", p."id"
FROM "roles" r
JOIN "permissions" p ON p."key" = 'notifications.view'
WHERE r."is_system" AND r."key" = 'receptionist'
ON CONFLICT DO NOTHING;
