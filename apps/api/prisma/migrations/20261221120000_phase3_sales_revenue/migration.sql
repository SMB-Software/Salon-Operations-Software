-- Migration: phase3_sales_revenue (Phase 3)
-- Generated part: prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma
-- CreateEnum
CREATE TYPE "document_type" AS ENUM ('INVOICE', 'CREDIT_NOTE');

-- CreateEnum
CREATE TYPE "invoice_status" AS ENUM ('ISSUED', 'PAID', 'VOID');

-- CreateEnum
CREATE TYPE "invoice_item_type" AS ENUM ('SERVICE', 'GIFT_VOUCHER', 'CUSTOM');

-- CreateEnum
CREATE TYPE "discount_type" AS ENUM ('PERCENT', 'AMOUNT');

-- CreateEnum
CREATE TYPE "payment_method_type" AS ENUM ('CASH', 'CARD', 'BANK_TRANSFER', 'QR', 'GIFT_VOUCHER', 'OTHER');

-- CreateEnum
CREATE TYPE "payment_kind" AS ENUM ('PAYMENT', 'REFUND');

-- CreateEnum
CREATE TYPE "gift_voucher_status" AS ENUM ('PENDING', 'ACTIVE', 'VOID');

-- CreateEnum
CREATE TYPE "gift_voucher_transaction_type" AS ENUM ('ISSUE', 'REDEEM', 'RESTORE', 'VOID');

-- CreateEnum
CREATE TYPE "cash_drawer_status" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "cash_movement_type" AS ENUM ('PAY_IN', 'PAY_OUT');

-- CreateTable
CREATE TABLE "document_sequences" (
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "document_type" "document_type" NOT NULL,
    "last_number" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_sequences_pkey" PRIMARY KEY ("tenant_id","branch_id","document_type")
);

-- CreateTable
CREATE TABLE "tax_rates" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "rate" DECIMAL(7,4) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tax_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_methods" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "type" "payment_method_type" NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "payment_methods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "idempotency_keys" (
    "tenant_id" UUID NOT NULL,
    "key" VARCHAR(100) NOT NULL,
    "scope" VARCHAR(50) NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "entity_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("tenant_id","key")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "sequence_number" INTEGER NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "status" "invoice_status" NOT NULL DEFAULT 'ISSUED',
    "customer_id" UUID,
    "guest_name" VARCHAR(150),
    "appointment_id" UUID,
    "currency_code" CHAR(3) NOT NULL,
    "prices_include_tax" BOOLEAN NOT NULL,
    "service_charge_rate" DECIMAL(7,4),
    "discount_type" "discount_type",
    "discount_value" DECIMAL(14,4),
    "discount_reason" VARCHAR(255),
    "subtotal" DECIMAL(14,2) NOT NULL,
    "discount_total" DECIMAL(14,2) NOT NULL,
    "net_total" DECIMAL(14,2) NOT NULL,
    "service_charge_total" DECIMAL(14,2) NOT NULL,
    "tax_total" DECIMAL(14,2) NOT NULL,
    "total" DECIMAL(14,2) NOT NULL,
    "tip_total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "amount_paid" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "amount_refunded" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "credited_total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "business_date" DATE NOT NULL,
    "notes" VARCHAR(500),
    "issued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "issued_by_id" UUID,
    "issued_by_name" VARCHAR(150),
    "paid_at" TIMESTAMPTZ(6),
    "voided_at" TIMESTAMPTZ(6),
    "voided_by_id" UUID,
    "voided_by_name" VARCHAR(150),
    "void_reason" VARCHAR(255),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_items" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "type" "invoice_item_type" NOT NULL,
    "service_id" UUID,
    "appointment_line_id" UUID,
    "employee_id" UUID,
    "description" VARCHAR(200) NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "unit_price" DECIMAL(14,2) NOT NULL,
    "discount_type" "discount_type",
    "discount_value" DECIMAL(14,4),
    "discount_amount" DECIMAL(14,2) NOT NULL,
    "net_amount" DECIMAL(14,2) NOT NULL,
    "service_charge_amount" DECIMAL(14,2) NOT NULL,
    "tax_amount" DECIMAL(14,2) NOT NULL,
    "line_total" DECIMAL(14,2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoice_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_taxes" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "invoice_item_id" UUID NOT NULL,
    "tax_rate_id" UUID NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "rate" DECIMAL(7,4) NOT NULL,
    "taxable_amount" DECIMAL(14,2) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoice_taxes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_tips" (
    "tenant_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoice_tips_pkey" PRIMARY KEY ("tenant_id","invoice_id","employee_id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "kind" "payment_kind" NOT NULL,
    "credit_note_id" UUID,
    "reverses_payment_id" UUID,
    "payment_method_id" UUID NOT NULL,
    "method_type" "payment_method_type" NOT NULL,
    "method_name" VARCHAR(50) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "tendered_amount" DECIMAL(14,2),
    "change_amount" DECIMAL(14,2),
    "reference" VARCHAR(100),
    "gift_voucher_id" UUID,
    "cash_drawer_session_id" UUID,
    "business_date" DATE NOT NULL,
    "received_by_id" UUID,
    "received_by_name" VARCHAR(150),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credit_notes" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "sequence_number" INTEGER NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "reason" VARCHAR(255) NOT NULL,
    "net_total" DECIMAL(14,2) NOT NULL,
    "service_charge_total" DECIMAL(14,2) NOT NULL,
    "tax_total" DECIMAL(14,2) NOT NULL,
    "total" DECIMAL(14,2) NOT NULL,
    "business_date" DATE NOT NULL,
    "issued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "issued_by_id" UUID,
    "issued_by_name" VARCHAR(150),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credit_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credit_note_items" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "credit_note_id" UUID NOT NULL,
    "invoice_item_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "net_amount" DECIMAL(14,2) NOT NULL,
    "service_charge_amount" DECIMAL(14,2) NOT NULL,
    "tax_amount" DECIMAL(14,2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credit_note_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gift_vouchers" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "code" VARCHAR(16) NOT NULL,
    "status" "gift_voucher_status" NOT NULL DEFAULT 'PENDING',
    "initial_amount" DECIMAL(14,2) NOT NULL,
    "balance" DECIMAL(14,2) NOT NULL,
    "expires_on" DATE,
    "customer_id" UUID,
    "recipient_name" VARCHAR(150),
    "invoice_id" UUID NOT NULL,
    "invoice_item_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "gift_vouchers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gift_voucher_transactions" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "gift_voucher_id" UUID NOT NULL,
    "type" "gift_voucher_transaction_type" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "balance_after" DECIMAL(14,2) NOT NULL,
    "invoice_id" UUID,
    "payment_id" UUID,
    "actor_user_id" UUID,
    "actor_name" VARCHAR(150),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gift_voucher_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_drawer_sessions" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "status" "cash_drawer_status" NOT NULL DEFAULT 'OPEN',
    "business_date" DATE NOT NULL,
    "opening_float" DECIMAL(14,2) NOT NULL,
    "opened_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "opened_by_id" UUID,
    "opened_by_name" VARCHAR(150),
    "expected_cash" DECIMAL(14,2),
    "counted_cash" DECIMAL(14,2),
    "difference" DECIMAL(14,2),
    "closed_at" TIMESTAMPTZ(6),
    "closed_by_id" UUID,
    "closed_by_name" VARCHAR(150),
    "close_note" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "cash_drawer_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_drawer_movements" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "type" "cash_movement_type" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "reason" VARCHAR(255) NOT NULL,
    "created_by_id" UUID,
    "created_by_name" VARCHAR(150),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cash_drawer_movements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tax_rates_tenant_id_id_key" ON "tax_rates"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_methods_tenant_id_id_key" ON "payment_methods"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "invoices_tenant_id_branch_id_business_date_idx" ON "invoices"("tenant_id", "branch_id", "business_date");

-- CreateIndex
CREATE INDEX "invoices_tenant_id_customer_id_issued_at_idx" ON "invoices"("tenant_id", "customer_id", "issued_at");

-- CreateIndex
CREATE INDEX "invoices_tenant_id_appointment_id_idx" ON "invoices"("tenant_id", "appointment_id");

-- CreateIndex
CREATE INDEX "invoices_tenant_id_number_idx" ON "invoices"("tenant_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_tenant_id_id_key" ON "invoices"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_tenant_id_branch_id_sequence_number_key" ON "invoices"("tenant_id", "branch_id", "sequence_number");

-- CreateIndex
CREATE INDEX "invoice_items_tenant_id_invoice_id_idx" ON "invoice_items"("tenant_id", "invoice_id");

-- CreateIndex
CREATE INDEX "invoice_items_tenant_id_employee_id_idx" ON "invoice_items"("tenant_id", "employee_id");

-- CreateIndex
CREATE INDEX "invoice_items_tenant_id_service_id_idx" ON "invoice_items"("tenant_id", "service_id");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_items_tenant_id_id_key" ON "invoice_items"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "invoice_taxes_tenant_id_invoice_id_idx" ON "invoice_taxes"("tenant_id", "invoice_id");

-- CreateIndex
CREATE INDEX "invoice_taxes_tenant_id_invoice_item_id_idx" ON "invoice_taxes"("tenant_id", "invoice_item_id");

-- CreateIndex
CREATE INDEX "invoice_tips_tenant_id_employee_id_idx" ON "invoice_tips"("tenant_id", "employee_id");

-- CreateIndex
CREATE INDEX "payments_tenant_id_invoice_id_idx" ON "payments"("tenant_id", "invoice_id");

-- CreateIndex
CREATE INDEX "payments_tenant_id_branch_id_business_date_idx" ON "payments"("tenant_id", "branch_id", "business_date");

-- CreateIndex
CREATE INDEX "payments_tenant_id_cash_drawer_session_id_idx" ON "payments"("tenant_id", "cash_drawer_session_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_tenant_id_id_key" ON "payments"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "credit_notes_tenant_id_invoice_id_idx" ON "credit_notes"("tenant_id", "invoice_id");

-- CreateIndex
CREATE INDEX "credit_notes_tenant_id_branch_id_business_date_idx" ON "credit_notes"("tenant_id", "branch_id", "business_date");

-- CreateIndex
CREATE UNIQUE INDEX "credit_notes_tenant_id_id_key" ON "credit_notes"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "credit_notes_tenant_id_branch_id_sequence_number_key" ON "credit_notes"("tenant_id", "branch_id", "sequence_number");

-- CreateIndex
CREATE INDEX "credit_note_items_tenant_id_credit_note_id_idx" ON "credit_note_items"("tenant_id", "credit_note_id");

-- CreateIndex
CREATE INDEX "credit_note_items_tenant_id_invoice_item_id_idx" ON "credit_note_items"("tenant_id", "invoice_item_id");

-- CreateIndex
CREATE UNIQUE INDEX "gift_vouchers_tenant_id_id_key" ON "gift_vouchers"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "gift_vouchers_tenant_id_code_key" ON "gift_vouchers"("tenant_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "gift_vouchers_tenant_id_invoice_item_id_key" ON "gift_vouchers"("tenant_id", "invoice_item_id");

-- CreateIndex
CREATE INDEX "gift_voucher_transactions_tenant_id_gift_voucher_id_created_idx" ON "gift_voucher_transactions"("tenant_id", "gift_voucher_id", "created_at");

-- CreateIndex
CREATE INDEX "cash_drawer_sessions_tenant_id_branch_id_opened_at_idx" ON "cash_drawer_sessions"("tenant_id", "branch_id", "opened_at");

-- CreateIndex
CREATE UNIQUE INDEX "cash_drawer_sessions_tenant_id_id_key" ON "cash_drawer_sessions"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "cash_drawer_movements_tenant_id_session_id_idx" ON "cash_drawer_movements"("tenant_id", "session_id");

-- CreateIndex
CREATE UNIQUE INDEX "appointment_services_tenant_id_id_key" ON "appointment_services"("tenant_id", "id");

-- AddForeignKey
ALTER TABLE "document_sequences" ADD CONSTRAINT "document_sequences_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_rates" ADD CONSTRAINT "tax_rates_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_methods" ADD CONSTRAINT "payment_methods_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_tenant_id_appointment_id_fkey" FOREIGN KEY ("tenant_id", "appointment_id") REFERENCES "appointments"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_tenant_id_invoice_id_fkey" FOREIGN KEY ("tenant_id", "invoice_id") REFERENCES "invoices"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_tenant_id_service_id_fkey" FOREIGN KEY ("tenant_id", "service_id") REFERENCES "services"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_tenant_id_appointment_line_id_fkey" FOREIGN KEY ("tenant_id", "appointment_line_id") REFERENCES "appointment_services"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_taxes" ADD CONSTRAINT "invoice_taxes_tenant_id_invoice_id_fkey" FOREIGN KEY ("tenant_id", "invoice_id") REFERENCES "invoices"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_taxes" ADD CONSTRAINT "invoice_taxes_tenant_id_invoice_item_id_fkey" FOREIGN KEY ("tenant_id", "invoice_item_id") REFERENCES "invoice_items"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_taxes" ADD CONSTRAINT "invoice_taxes_tenant_id_tax_rate_id_fkey" FOREIGN KEY ("tenant_id", "tax_rate_id") REFERENCES "tax_rates"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_tips" ADD CONSTRAINT "invoice_tips_tenant_id_invoice_id_fkey" FOREIGN KEY ("tenant_id", "invoice_id") REFERENCES "invoices"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_tips" ADD CONSTRAINT "invoice_tips_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "employees"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_tenant_id_invoice_id_fkey" FOREIGN KEY ("tenant_id", "invoice_id") REFERENCES "invoices"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_tenant_id_credit_note_id_fkey" FOREIGN KEY ("tenant_id", "credit_note_id") REFERENCES "credit_notes"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_tenant_id_reverses_payment_id_fkey" FOREIGN KEY ("tenant_id", "reverses_payment_id") REFERENCES "payments"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_tenant_id_payment_method_id_fkey" FOREIGN KEY ("tenant_id", "payment_method_id") REFERENCES "payment_methods"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_tenant_id_gift_voucher_id_fkey" FOREIGN KEY ("tenant_id", "gift_voucher_id") REFERENCES "gift_vouchers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_tenant_id_cash_drawer_session_id_fkey" FOREIGN KEY ("tenant_id", "cash_drawer_session_id") REFERENCES "cash_drawer_sessions"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_tenant_id_invoice_id_fkey" FOREIGN KEY ("tenant_id", "invoice_id") REFERENCES "invoices"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_note_items" ADD CONSTRAINT "credit_note_items_tenant_id_credit_note_id_fkey" FOREIGN KEY ("tenant_id", "credit_note_id") REFERENCES "credit_notes"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_note_items" ADD CONSTRAINT "credit_note_items_tenant_id_invoice_item_id_fkey" FOREIGN KEY ("tenant_id", "invoice_item_id") REFERENCES "invoice_items"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gift_vouchers" ADD CONSTRAINT "gift_vouchers_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gift_vouchers" ADD CONSTRAINT "gift_vouchers_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gift_vouchers" ADD CONSTRAINT "gift_vouchers_tenant_id_invoice_id_fkey" FOREIGN KEY ("tenant_id", "invoice_id") REFERENCES "invoices"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gift_vouchers" ADD CONSTRAINT "gift_vouchers_tenant_id_invoice_item_id_fkey" FOREIGN KEY ("tenant_id", "invoice_item_id") REFERENCES "invoice_items"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gift_voucher_transactions" ADD CONSTRAINT "gift_voucher_transactions_tenant_id_gift_voucher_id_fkey" FOREIGN KEY ("tenant_id", "gift_voucher_id") REFERENCES "gift_vouchers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gift_voucher_transactions" ADD CONSTRAINT "gift_voucher_transactions_tenant_id_payment_id_fkey" FOREIGN KEY ("tenant_id", "payment_id") REFERENCES "payments"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_drawer_sessions" ADD CONSTRAINT "cash_drawer_sessions_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_drawer_movements" ADD CONSTRAINT "cash_drawer_movements_tenant_id_session_id_fkey" FOREIGN KEY ("tenant_id", "session_id") REFERENCES "cash_drawer_sessions"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- =============================================================================
-- Hand-written section (not generated by Prisma). Keep in step with
-- docs/05-multi-tenancy-design.md, docs/06-database-design.md ("Financial
-- auditability rules") and docs/08-authentication-authorization.md.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Constraints Prisma cannot express
-- -----------------------------------------------------------------------------
ALTER TABLE "document_sequences"
  ADD CONSTRAINT "document_sequences_positive" CHECK ("last_number" > 0);

ALTER TABLE "tax_rates"
  ADD CONSTRAINT "tax_rates_name_present" CHECK (length(btrim("name")) > 0),
  ADD CONSTRAINT "tax_rates_rate_range"   CHECK ("rate" >= 0 AND "rate" <= 100);

ALTER TABLE "payment_methods"
  ADD CONSTRAINT "payment_methods_name_present" CHECK (length(btrim("name")) > 0);
-- "Cash" and "cash" are the same method (the service maps this to 409 PAYMENT_METHOD_NAME_TAKEN).
CREATE UNIQUE INDEX "payment_methods_tenant_id_lower_name_key"
  ON "payment_methods" ("tenant_id", lower("name"));

ALTER TABLE "idempotency_keys"
  ADD CONSTRAINT "idempotency_keys_key_length" CHECK (length("key") BETWEEN 8 AND 100);

ALTER TABLE "invoices"
  ADD CONSTRAINT "invoices_sequence_positive"   CHECK ("sequence_number" > 0),
  ADD CONSTRAINT "invoices_currency_code"       CHECK ("currency_code" ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT "invoices_amounts_non_negative" CHECK (
    "subtotal" >= 0 AND "discount_total" >= 0 AND "net_total" >= 0 AND
    "service_charge_total" >= 0 AND "tax_total" >= 0 AND "total" >= 0 AND
    "tip_total" >= 0 AND "amount_paid" >= 0 AND "amount_refunded" >= 0 AND "credited_total" >= 0),
  ADD CONSTRAINT "invoices_total_adds_up"       CHECK ("total" = "net_total" + "service_charge_total" + "tax_total"),
  ADD CONSTRAINT "invoices_not_overpaid"        CHECK ("amount_paid" <= "total" + "tip_total"),
  ADD CONSTRAINT "invoices_refunds_within_paid" CHECK ("amount_refunded" <= "amount_paid"),
  ADD CONSTRAINT "invoices_credits_within_total" CHECK ("credited_total" <= "total"),
  ADD CONSTRAINT "invoices_discount_pair"       CHECK (("discount_type" IS NULL) = ("discount_value" IS NULL)),
  -- PAID means settled in full; VOID always records when and why.
  ADD CONSTRAINT "invoices_paid_state"          CHECK (
    "status" <> 'PAID' OR ("paid_at" IS NOT NULL AND "amount_paid" = "total" + "tip_total")),
  ADD CONSTRAINT "invoices_void_state"          CHECK (
    ("status" = 'VOID') = ("voided_at" IS NOT NULL) AND ("status" <> 'VOID' OR "void_reason" IS NOT NULL));

ALTER TABLE "invoice_items"
  ADD CONSTRAINT "invoice_items_description_present" CHECK (length(btrim("description")) > 0),
  ADD CONSTRAINT "invoice_items_quantity_positive"   CHECK ("quantity" > 0),
  ADD CONSTRAINT "invoice_items_amounts_non_negative" CHECK (
    "unit_price" >= 0 AND "discount_amount" >= 0 AND "net_amount" >= 0 AND
    "service_charge_amount" >= 0 AND "tax_amount" >= 0),
  ADD CONSTRAINT "invoice_items_total_adds_up"       CHECK ("line_total" = "net_amount" + "service_charge_amount" + "tax_amount"),
  ADD CONSTRAINT "invoice_items_discount_pair"       CHECK (("discount_type" IS NULL) = ("discount_value" IS NULL)),
  ADD CONSTRAINT "invoice_items_service_line"        CHECK ("type" <> 'SERVICE' OR "service_id" IS NOT NULL),
  -- A voucher is a liability: sold at face value, no discount, service charge or tax.
  ADD CONSTRAINT "invoice_items_voucher_line"        CHECK (
    "type" <> 'GIFT_VOUCHER' OR ("quantity" = 1 AND "discount_amount" = 0 AND
      "service_charge_amount" = 0 AND "tax_amount" = 0 AND "net_amount" = "unit_price"));

ALTER TABLE "invoice_taxes"
  ADD CONSTRAINT "invoice_taxes_amounts" CHECK ("amount" >= 0 AND "taxable_amount" >= 0 AND "rate" >= 0 AND "rate" <= 100);

ALTER TABLE "invoice_tips"
  ADD CONSTRAINT "invoice_tips_amount_positive" CHECK ("amount" > 0);

ALTER TABLE "payments"
  ADD CONSTRAINT "payments_amount_positive" CHECK ("amount" > 0),
  ADD CONSTRAINT "payments_cash_tendered"   CHECK (
    ("tendered_amount" IS NULL AND "change_amount" IS NULL) OR
    ("change_amount" >= 0 AND "tendered_amount" = "amount" + "change_amount")),
  ADD CONSTRAINT "payments_cash_in_drawer"  CHECK ("method_type" <> 'CASH' OR "cash_drawer_session_id" IS NOT NULL),
  ADD CONSTRAINT "payments_voucher_named"   CHECK ("method_type" <> 'GIFT_VOUCHER' OR "gift_voucher_id" IS NOT NULL),
  -- A refund pays out a credit note or reverses a payment of a voided invoice.
  ADD CONSTRAINT "payments_kind_links"      CHECK (
    ("kind" = 'PAYMENT' AND "credit_note_id" IS NULL AND "reverses_payment_id" IS NULL) OR
    ("kind" = 'REFUND' AND (("credit_note_id" IS NULL) <> ("reverses_payment_id" IS NULL))));
-- A payment is reversed at most once.
CREATE UNIQUE INDEX "payments_one_reversal"
  ON "payments" ("tenant_id", "reverses_payment_id") WHERE "reverses_payment_id" IS NOT NULL;

ALTER TABLE "credit_notes"
  ADD CONSTRAINT "credit_notes_sequence_positive" CHECK ("sequence_number" > 0),
  ADD CONSTRAINT "credit_notes_reason_present"    CHECK (length(btrim("reason")) > 0),
  ADD CONSTRAINT "credit_notes_total_positive"    CHECK ("total" > 0 AND "net_total" >= 0 AND "service_charge_total" >= 0 AND "tax_total" >= 0),
  ADD CONSTRAINT "credit_notes_total_adds_up"     CHECK ("total" = "net_total" + "service_charge_total" + "tax_total");

ALTER TABLE "credit_note_items"
  ADD CONSTRAINT "credit_note_items_amount_positive" CHECK (
    "amount" > 0 AND "net_amount" >= 0 AND "service_charge_amount" >= 0 AND "tax_amount" >= 0),
  ADD CONSTRAINT "credit_note_items_adds_up" CHECK ("amount" = "net_amount" + "service_charge_amount" + "tax_amount");

ALTER TABLE "gift_vouchers"
  ADD CONSTRAINT "gift_vouchers_code_format"   CHECK ("code" ~ '^[A-Z0-9]{12}$'),
  ADD CONSTRAINT "gift_vouchers_amounts"       CHECK ("initial_amount" > 0 AND "balance" >= 0 AND "balance" <= "initial_amount");

ALTER TABLE "gift_voucher_transactions"
  ADD CONSTRAINT "gift_voucher_transactions_amounts" CHECK ("amount" >= 0 AND "balance_after" >= 0);

ALTER TABLE "cash_drawer_sessions"
  ADD CONSTRAINT "cash_drawer_sessions_float_non_negative" CHECK ("opening_float" >= 0),
  ADD CONSTRAINT "cash_drawer_sessions_closed_state" CHECK (
    ("status" = 'CLOSED') = ("closed_at" IS NOT NULL) AND
    ("status" = 'OPEN' OR ("expected_cash" IS NOT NULL AND "counted_cash" >= 0 AND
      "difference" = "counted_cash" - "expected_cash")));
-- One open drawer per branch: opening a second one fails (409 DRAWER_ALREADY_OPEN).
CREATE UNIQUE INDEX "cash_drawer_sessions_one_open"
  ON "cash_drawer_sessions" ("tenant_id", "branch_id") WHERE "status" = 'OPEN';

ALTER TABLE "cash_drawer_movements"
  ADD CONSTRAINT "cash_drawer_movements_amount_positive" CHECK ("amount" > 0),
  ADD CONSTRAINT "cash_drawer_movements_reason_present"  CHECK (length(btrim("reason")) > 0);

-- At most one live invoice per appointment: checking out twice fails (409 APPOINTMENT_INVOICED).
CREATE UNIQUE INDEX "invoices_one_live_per_appointment"
  ON "invoices" ("tenant_id", "appointment_id") WHERE "appointment_id" IS NOT NULL AND "status" <> 'VOID';

-- -----------------------------------------------------------------------------
-- 2. Immutability (defence in depth on top of the service rules and grants).
--    These triggers fire for every role, the schema owner included.
-- -----------------------------------------------------------------------------

-- Lines, taxes, tips, payments, credit notes and ledgers never change.
CREATE OR REPLACE FUNCTION financial_row_append_only() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION '% rows are immutable (% blocked)', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'insufficient_privilege';
END
$$;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'invoice_items', 'invoice_taxes', 'invoice_tips', 'payments', 'credit_notes',
    'credit_note_items', 'gift_voucher_transactions', 'cash_drawer_movements', 'idempotency_keys'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION financial_row_append_only()',
      t || '_append_only', t);
  END LOOP;
END
$$;

-- An issued invoice keeps everything it was issued with. Only the payment
-- state, the void and the client link (client merges) may change, and only
-- forward: ISSUED → PAID → VOID, ISSUED → VOID. A void invoice is final.
CREATE OR REPLACE FUNCTION invoices_guard_update() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  mutable text[] := ARRAY[
    'status', 'amount_paid', 'amount_refunded', 'credited_total', 'paid_at',
    'voided_at', 'voided_by_id', 'voided_by_name', 'void_reason', 'customer_id', 'updated_at'];
BEGIN
  IF OLD.status = 'VOID' THEN
    RAISE EXCEPTION 'invoice % is void and cannot change', OLD.number
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF (to_jsonb(NEW) - mutable) IS DISTINCT FROM (to_jsonb(OLD) - mutable) THEN
    RAISE EXCEPTION 'invoice % is issued: its lines, amounts and details cannot change', OLD.number
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.status = 'ISSUED' AND OLD.status <> 'ISSUED' THEN
    RAISE EXCEPTION 'invoice % cannot go back to ISSUED', OLD.number
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "invoices_guard_update"
  BEFORE UPDATE ON "invoices"
  FOR EACH ROW EXECUTE FUNCTION invoices_guard_update();

-- A voucher keeps its code, value and origin; only its balance, status and
-- buyer link (client merges) change. A void voucher is final.
CREATE OR REPLACE FUNCTION gift_vouchers_guard_update() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  mutable text[] := ARRAY['status', 'balance', 'customer_id', 'updated_at'];
BEGIN
  IF OLD.status = 'VOID' OR (to_jsonb(NEW) - mutable) IS DISTINCT FROM (to_jsonb(OLD) - mutable) THEN
    RAISE EXCEPTION 'gift voucher % cannot change this way', OLD.code
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.status = 'PENDING' AND OLD.status <> 'PENDING' THEN
    RAISE EXCEPTION 'gift voucher % cannot go back to PENDING', OLD.code
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "gift_vouchers_guard_update"
  BEFORE UPDATE ON "gift_vouchers"
  FOR EACH ROW EXECUTE FUNCTION gift_vouchers_guard_update();

-- A closed drawer session is final; an open one only gets closed.
CREATE OR REPLACE FUNCTION cash_drawer_sessions_guard_update() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  mutable text[] := ARRAY[
    'status', 'expected_cash', 'counted_cash', 'difference', 'closed_at',
    'closed_by_id', 'closed_by_name', 'close_note', 'updated_at'];
BEGIN
  IF OLD.status = 'CLOSED' OR (to_jsonb(NEW) - mutable) IS DISTINCT FROM (to_jsonb(OLD) - mutable) THEN
    RAISE EXCEPTION 'cash drawer session % cannot change this way', OLD.id
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "cash_drawer_sessions_guard_update"
  BEFORE UPDATE ON "cash_drawer_sessions"
  FOR EACH ROW EXECUTE FUNCTION cash_drawer_sessions_guard_update();

-- -----------------------------------------------------------------------------
-- 3. Totals are reproducible from stored lines (Phase 3 acceptance). Checked
--    at commit (deferred), once the lines written in the same transaction
--    exist: an invoice or credit note whose totals don't equal the sums of its
--    lines can't be committed.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION invoices_check_totals() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  inv invoices%ROWTYPE;
  s record;
  tips numeric;
  bad_lines integer;
BEGIN
  SELECT * INTO inv FROM invoices WHERE id = NEW.id;
  SELECT count(*) AS n,
         coalesce(sum(round(quantity * unit_price, 2)), 0) AS subtotal,
         coalesce(sum(discount_amount), 0)       AS discount,
         coalesce(sum(net_amount), 0)            AS net,
         coalesce(sum(service_charge_amount), 0) AS sc,
         coalesce(sum(tax_amount), 0)            AS tax,
         coalesce(sum(line_total), 0)            AS total
    INTO s
    FROM invoice_items WHERE tenant_id = inv.tenant_id AND invoice_id = inv.id;
  SELECT coalesce(sum(amount), 0) INTO tips
    FROM invoice_tips WHERE tenant_id = inv.tenant_id AND invoice_id = inv.id;
  -- Each line's tax is the sum of its taxes; with tax-exclusive prices, its
  -- net is what is left of round(quantity × price) after the discount.
  SELECT count(*) INTO bad_lines
    FROM invoice_items i
   WHERE i.tenant_id = inv.tenant_id AND i.invoice_id = inv.id
     AND (i.tax_amount <> coalesce((SELECT sum(t.amount) FROM invoice_taxes t
                                     WHERE t.tenant_id = i.tenant_id AND t.invoice_item_id = i.id), 0)
          OR (NOT inv.prices_include_tax
              AND i.net_amount <> round(i.quantity * i.unit_price, 2) - i.discount_amount));
  IF s.n = 0 OR bad_lines > 0
     OR s.subtotal <> inv.subtotal OR s.discount <> inv.discount_total OR s.net <> inv.net_total
     OR s.sc <> inv.service_charge_total OR s.tax <> inv.tax_total OR s.total <> inv.total
     OR tips <> inv.tip_total THEN
    RAISE EXCEPTION 'invoice % totals do not match its lines', inv.number
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER "invoices_totals_match_lines"
  AFTER INSERT ON "invoices"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION invoices_check_totals();

CREATE OR REPLACE FUNCTION credit_notes_check_totals() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  s record;
BEGIN
  SELECT count(*) AS n,
         coalesce(sum(net_amount), 0) AS net,
         coalesce(sum(service_charge_amount), 0) AS sc,
         coalesce(sum(tax_amount), 0) AS tax,
         coalesce(sum(amount), 0) AS total
    INTO s
    FROM credit_note_items WHERE tenant_id = NEW.tenant_id AND credit_note_id = NEW.id;
  IF s.n = 0 OR s.net <> NEW.net_total OR s.sc <> NEW.service_charge_total
     OR s.tax <> NEW.tax_total OR s.total <> NEW.total THEN
    RAISE EXCEPTION 'credit note % totals do not match its lines', NEW.number
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER "credit_notes_totals_match_lines"
  AFTER INSERT ON "credit_notes"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION credit_notes_check_totals();

-- -----------------------------------------------------------------------------
-- 4. Runtime role (salon_app): least privilege. Financial documents and
--    ledgers are insert-only (no UPDATE except the payment state of invoices,
--    voucher balances and drawer closes; never DELETE). salon_system needs
--    nothing here.
-- -----------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE ON "document_sequences"        TO salon_app;
GRANT SELECT, INSERT, UPDATE ON "tax_rates"                 TO salon_app;
GRANT SELECT, INSERT, UPDATE ON "payment_methods"           TO salon_app;
GRANT SELECT, INSERT         ON "idempotency_keys"          TO salon_app;
GRANT SELECT, INSERT, UPDATE ON "invoices"                  TO salon_app;
GRANT SELECT, INSERT         ON "invoice_items"             TO salon_app;
GRANT SELECT, INSERT         ON "invoice_taxes"             TO salon_app;
GRANT SELECT, INSERT         ON "invoice_tips"              TO salon_app;
GRANT SELECT, INSERT         ON "payments"                  TO salon_app;
GRANT SELECT, INSERT         ON "credit_notes"              TO salon_app;
GRANT SELECT, INSERT         ON "credit_note_items"         TO salon_app;
GRANT SELECT, INSERT, UPDATE ON "gift_vouchers"             TO salon_app;
GRANT SELECT, INSERT         ON "gift_voucher_transactions" TO salon_app;
GRANT SELECT, INSERT, UPDATE ON "cash_drawer_sessions"      TO salon_app;
GRANT SELECT, INSERT         ON "cash_drawer_movements"     TO salon_app;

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
    'document_sequences', 'tax_rates', 'payment_methods', 'idempotency_keys', 'invoices',
    'invoice_items', 'invoice_taxes', 'invoice_tips', 'payments', 'credit_notes',
    'credit_note_items', 'gift_vouchers', 'gift_voucher_transactions',
    'cash_drawer_sessions', 'cash_drawer_movements'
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
-- 6. Phase 3 permissions for businesses created before this release (same
--    one-off approach as Phase 2: new businesses get them from
--    SYSTEM_TENANT_ROLES at onboarding; later edits are never overwritten).
-- -----------------------------------------------------------------------------
INSERT INTO "permissions" ("id", "key", "scope", "description", "created_at", "updated_at")
SELECT gen_random_uuid(), p.key, 'TENANT', p.description, now(), now()
FROM (VALUES
  ('sales.view', 'View invoices, payments, refunds, gift vouchers and cash drawer sessions'),
  ('sales.create', 'Check clients out: issue invoices, take payments, sell gift vouchers'),
  ('sales.discount', 'Give discounts at checkout'),
  ('sales.void', 'Void invoices (their payments are reversed)'),
  ('sales.refund', 'Refund paid invoices (credit notes)'),
  ('cash-drawer.manage', 'Open and close the cash drawer, record pay-ins and pay-outs'),
  ('reports.view', 'View sales reports')
) AS p(key, description)
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT r."tenant_id", r."id", p."id"
FROM "roles" r
JOIN (VALUES
  ('business-admin', 'sales.view'),
  ('business-admin', 'sales.create'),
  ('business-admin', 'cash-drawer.manage'),
  ('business-admin', 'sales.discount'),
  ('business-admin', 'sales.void'),
  ('business-admin', 'sales.refund'),
  ('business-admin', 'reports.view'),
  ('branch-manager', 'sales.view'),
  ('branch-manager', 'sales.create'),
  ('branch-manager', 'cash-drawer.manage'),
  ('branch-manager', 'sales.discount'),
  ('branch-manager', 'sales.void'),
  ('branch-manager', 'sales.refund'),
  ('branch-manager', 'reports.view'),
  ('receptionist', 'sales.view'),
  ('receptionist', 'sales.create'),
  ('receptionist', 'cash-drawer.manage'),
  ('accountant', 'sales.view'),
  ('accountant', 'reports.view')
) AS g(role_key, permission_key) ON g.role_key = r."key"
JOIN "permissions" p ON p."key" = g.permission_key
WHERE r."is_system"
ON CONFLICT DO NOTHING;
