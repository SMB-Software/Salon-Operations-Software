-- Migration: phase6_inventory_suppliers (Phase 6)
-- Generated part: prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma
-- CreateEnum
CREATE TYPE "stock_movement_type" AS ENUM ('RECEIPT', 'SALE', 'SALE_RETURN', 'CONSUMPTION', 'CONSUMPTION_RETURN', 'ADJUSTMENT', 'TRANSFER_OUT', 'TRANSFER_IN');

-- CreateEnum
CREATE TYPE "stock_adjustment_reason" AS ENUM ('COUNT', 'DAMAGED', 'EXPIRED', 'LOST', 'INTERNAL_USE', 'OPENING', 'RETURNED_TO_SUPPLIER', 'OTHER');

-- CreateEnum
CREATE TYPE "purchase_order_status" AS ENUM ('DRAFT', 'ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "stock_transfer_status" AS ENUM ('IN_TRANSIT', 'RECEIVED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "commission_item_type" ADD VALUE 'PRODUCT';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "document_type" ADD VALUE 'PURCHASE_ORDER';
ALTER TYPE "document_type" ADD VALUE 'GOODS_RECEIPT';
ALTER TYPE "document_type" ADD VALUE 'STOCK_ADJUSTMENT';
ALTER TYPE "document_type" ADD VALUE 'STOCK_TRANSFER';

-- AlterEnum
ALTER TYPE "invoice_item_type" ADD VALUE 'PRODUCT';

-- AlterTable
ALTER TABLE "credit_note_items" ADD COLUMN     "restock_quantity" DECIMAL(12,3);

-- AlterTable
ALTER TABLE "invoice_items" ADD COLUMN     "product_id" UUID;

-- CreateTable
CREATE TABLE "product_categories" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "product_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "category_id" UUID,
    "name" VARCHAR(150) NOT NULL,
    "description" VARCHAR(1000),
    "sku" VARCHAR(64),
    "barcode" VARCHAR(64),
    "unit" VARCHAR(16) NOT NULL DEFAULT 'pcs',
    "is_retail" BOOLEAN NOT NULL DEFAULT true,
    "is_consumable" BOOLEAN NOT NULL DEFAULT false,
    "retail_price" DECIMAL(14,2),
    "cost_price" DECIMAL(14,2),
    "track_batches" BOOLEAN NOT NULL DEFAULT false,
    "reorder_level" DECIMAL(12,3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_batches" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "batch_number" VARCHAR(64) NOT NULL,
    "expires_on" DATE,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_settings" (
    "tenant_id" UUID NOT NULL,
    "allow_negative_stock" BOOLEAN NOT NULL DEFAULT false,
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "inventory_settings_pkey" PRIMARY KEY ("tenant_id")
);

-- CreateTable
CREATE TABLE "service_recipe_items" (
    "tenant_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_recipe_items_pkey" PRIMARY KEY ("tenant_id","service_id","product_id")
);

-- CreateTable
CREATE TABLE "stock_balances" (
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "reorder_level" DECIMAL(12,3),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "stock_balances_pkey" PRIMARY KEY ("tenant_id","branch_id","product_id")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "batch_id" UUID,
    "type" "stock_movement_type" NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "balance_after" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "unit_cost" DECIMAL(14,2),
    "goods_receipt_id" UUID,
    "adjustment_id" UUID,
    "transfer_id" UUID,
    "invoice_id" UUID,
    "invoice_item_id" UUID,
    "credit_note_id" UUID,
    "reverses_id" UUID,
    "note" VARCHAR(255),
    "business_date" DATE NOT NULL,
    "actor_user_id" UUID,
    "actor_name" VARCHAR(150),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "suppliers" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "contact_name" VARCHAR(150),
    "phone" VARCHAR(20),
    "email" VARCHAR(254),
    "address" VARCHAR(500),
    "tax_number" VARCHAR(50),
    "notes" VARCHAR(1000),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_orders" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "sequence_number" INTEGER NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "status" "purchase_order_status" NOT NULL DEFAULT 'DRAFT',
    "expected_on" DATE,
    "notes" VARCHAR(1000),
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "ordered_at" TIMESTAMPTZ(6),
    "ordered_by_id" UUID,
    "closed_at" TIMESTAMPTZ(6),
    "closed_by_name" VARCHAR(150),
    "close_reason" VARCHAR(255),
    "created_by_id" UUID,
    "created_by_name" VARCHAR(150),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_order_items" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "purchase_order_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "quantity" DECIMAL(12,3) NOT NULL,
    "received_quantity" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "unit_cost" DECIMAL(14,2) NOT NULL,
    "line_total" DECIMAL(14,2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "purchase_order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goods_receipts" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "sequence_number" INTEGER NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "purchase_order_id" UUID,
    "supplier_id" UUID,
    "supplier_reference" VARCHAR(100),
    "received_on" DATE NOT NULL,
    "notes" VARCHAR(1000),
    "total" DECIMAL(14,2) NOT NULL,
    "created_by_id" UUID,
    "created_by_name" VARCHAR(150),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "goods_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goods_receipt_items" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "goods_receipt_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "purchase_order_item_id" UUID,
    "batch_id" UUID,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "quantity" DECIMAL(12,3) NOT NULL,
    "unit_cost" DECIMAL(14,2) NOT NULL,
    "line_total" DECIMAL(14,2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "goods_receipt_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_adjustments" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "sequence_number" INTEGER NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "reason" "stock_adjustment_reason" NOT NULL,
    "note" VARCHAR(500),
    "business_date" DATE NOT NULL,
    "created_by_id" UUID,
    "created_by_name" VARCHAR(150),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_transfers" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "from_branch_id" UUID NOT NULL,
    "to_branch_id" UUID NOT NULL,
    "sequence_number" INTEGER NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "status" "stock_transfer_status" NOT NULL DEFAULT 'IN_TRANSIT',
    "notes" VARCHAR(500),
    "sent_by_id" UUID,
    "sent_by_name" VARCHAR(150),
    "sent_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "received_by_id" UUID,
    "received_by_name" VARCHAR(150),
    "received_at" TIMESTAMPTZ(6),
    "cancelled_at" TIMESTAMPTZ(6),
    "cancelled_by_name" VARCHAR(150),
    "cancel_reason" VARCHAR(255),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "stock_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_transfer_items" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "transfer_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "batch_id" UUID,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "quantity" DECIMAL(12,3) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_transfer_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "product_categories_tenant_id_id_key" ON "product_categories"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "products_tenant_id_category_id_idx" ON "products"("tenant_id", "category_id");

-- CreateIndex
CREATE INDEX "products_tenant_id_is_active_idx" ON "products"("tenant_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "products_tenant_id_id_key" ON "products"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "product_batches_tenant_id_id_key" ON "product_batches"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "product_batches_tenant_id_product_id_batch_number_key" ON "product_batches"("tenant_id", "product_id", "batch_number");

-- CreateIndex
CREATE INDEX "service_recipe_items_tenant_id_product_id_idx" ON "service_recipe_items"("tenant_id", "product_id");

-- CreateIndex
CREATE INDEX "stock_balances_tenant_id_product_id_idx" ON "stock_balances"("tenant_id", "product_id");

-- CreateIndex
CREATE INDEX "stock_movements_tenant_id_branch_id_product_id_created_at_idx" ON "stock_movements"("tenant_id", "branch_id", "product_id", "created_at");

-- CreateIndex
CREATE INDEX "stock_movements_tenant_id_created_at_idx" ON "stock_movements"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX "stock_movements_tenant_id_invoice_id_idx" ON "stock_movements"("tenant_id", "invoice_id");

-- CreateIndex
CREATE INDEX "stock_movements_tenant_id_batch_id_idx" ON "stock_movements"("tenant_id", "batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_tenant_id_id_key" ON "stock_movements"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "suppliers_tenant_id_is_active_idx" ON "suppliers"("tenant_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_tenant_id_id_key" ON "suppliers"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "purchase_orders_tenant_id_status_idx" ON "purchase_orders"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "purchase_orders_tenant_id_supplier_id_idx" ON "purchase_orders"("tenant_id", "supplier_id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_orders_tenant_id_id_key" ON "purchase_orders"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_orders_tenant_id_branch_id_sequence_number_key" ON "purchase_orders"("tenant_id", "branch_id", "sequence_number");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_order_items_tenant_id_id_key" ON "purchase_order_items"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_order_items_tenant_id_purchase_order_id_product_id_key" ON "purchase_order_items"("tenant_id", "purchase_order_id", "product_id");

-- CreateIndex
CREATE INDEX "goods_receipts_tenant_id_purchase_order_id_idx" ON "goods_receipts"("tenant_id", "purchase_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "goods_receipts_tenant_id_id_key" ON "goods_receipts"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "goods_receipts_tenant_id_branch_id_sequence_number_key" ON "goods_receipts"("tenant_id", "branch_id", "sequence_number");

-- CreateIndex
CREATE INDEX "goods_receipt_items_tenant_id_goods_receipt_id_idx" ON "goods_receipt_items"("tenant_id", "goods_receipt_id");

-- CreateIndex
CREATE INDEX "goods_receipt_items_tenant_id_purchase_order_item_id_idx" ON "goods_receipt_items"("tenant_id", "purchase_order_item_id");

-- CreateIndex
CREATE UNIQUE INDEX "goods_receipt_items_tenant_id_id_key" ON "goods_receipt_items"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "stock_adjustments_tenant_id_branch_id_created_at_idx" ON "stock_adjustments"("tenant_id", "branch_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "stock_adjustments_tenant_id_id_key" ON "stock_adjustments"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_adjustments_tenant_id_branch_id_sequence_number_key" ON "stock_adjustments"("tenant_id", "branch_id", "sequence_number");

-- CreateIndex
CREATE INDEX "stock_transfers_tenant_id_to_branch_id_status_idx" ON "stock_transfers"("tenant_id", "to_branch_id", "status");

-- CreateIndex
CREATE INDEX "stock_transfers_tenant_id_from_branch_id_status_idx" ON "stock_transfers"("tenant_id", "from_branch_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "stock_transfers_tenant_id_id_key" ON "stock_transfers"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_transfers_tenant_id_from_branch_id_sequence_number_key" ON "stock_transfers"("tenant_id", "from_branch_id", "sequence_number");

-- CreateIndex
CREATE INDEX "stock_transfer_items_tenant_id_transfer_id_idx" ON "stock_transfer_items"("tenant_id", "transfer_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_transfer_items_tenant_id_id_key" ON "stock_transfer_items"("tenant_id", "id");

-- AddForeignKey
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_tenant_id_product_id_fkey" FOREIGN KEY ("tenant_id", "product_id") REFERENCES "products"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_categories" ADD CONSTRAINT "product_categories_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_tenant_id_category_id_fkey" FOREIGN KEY ("tenant_id", "category_id") REFERENCES "product_categories"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_batches" ADD CONSTRAINT "product_batches_tenant_id_product_id_fkey" FOREIGN KEY ("tenant_id", "product_id") REFERENCES "products"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_settings" ADD CONSTRAINT "inventory_settings_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_recipe_items" ADD CONSTRAINT "service_recipe_items_tenant_id_service_id_fkey" FOREIGN KEY ("tenant_id", "service_id") REFERENCES "services"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_recipe_items" ADD CONSTRAINT "service_recipe_items_tenant_id_product_id_fkey" FOREIGN KEY ("tenant_id", "product_id") REFERENCES "products"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_tenant_id_product_id_fkey" FOREIGN KEY ("tenant_id", "product_id") REFERENCES "products"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_tenant_id_product_id_fkey" FOREIGN KEY ("tenant_id", "product_id") REFERENCES "products"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_tenant_id_batch_id_fkey" FOREIGN KEY ("tenant_id", "batch_id") REFERENCES "product_batches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_tenant_id_goods_receipt_id_fkey" FOREIGN KEY ("tenant_id", "goods_receipt_id") REFERENCES "goods_receipts"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_tenant_id_adjustment_id_fkey" FOREIGN KEY ("tenant_id", "adjustment_id") REFERENCES "stock_adjustments"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_tenant_id_transfer_id_fkey" FOREIGN KEY ("tenant_id", "transfer_id") REFERENCES "stock_transfers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_tenant_id_invoice_id_fkey" FOREIGN KEY ("tenant_id", "invoice_id") REFERENCES "invoices"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_tenant_id_invoice_item_id_fkey" FOREIGN KEY ("tenant_id", "invoice_item_id") REFERENCES "invoice_items"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_tenant_id_credit_note_id_fkey" FOREIGN KEY ("tenant_id", "credit_note_id") REFERENCES "credit_notes"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_tenant_id_reverses_id_fkey" FOREIGN KEY ("tenant_id", "reverses_id") REFERENCES "stock_movements"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_tenant_id_supplier_id_fkey" FOREIGN KEY ("tenant_id", "supplier_id") REFERENCES "suppliers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_tenant_id_purchase_order_id_fkey" FOREIGN KEY ("tenant_id", "purchase_order_id") REFERENCES "purchase_orders"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_tenant_id_product_id_fkey" FOREIGN KEY ("tenant_id", "product_id") REFERENCES "products"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_tenant_id_purchase_order_id_fkey" FOREIGN KEY ("tenant_id", "purchase_order_id") REFERENCES "purchase_orders"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_tenant_id_supplier_id_fkey" FOREIGN KEY ("tenant_id", "supplier_id") REFERENCES "suppliers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipt_items" ADD CONSTRAINT "goods_receipt_items_tenant_id_goods_receipt_id_fkey" FOREIGN KEY ("tenant_id", "goods_receipt_id") REFERENCES "goods_receipts"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipt_items" ADD CONSTRAINT "goods_receipt_items_tenant_id_product_id_fkey" FOREIGN KEY ("tenant_id", "product_id") REFERENCES "products"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipt_items" ADD CONSTRAINT "goods_receipt_items_tenant_id_purchase_order_item_id_fkey" FOREIGN KEY ("tenant_id", "purchase_order_item_id") REFERENCES "purchase_order_items"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipt_items" ADD CONSTRAINT "goods_receipt_items_tenant_id_batch_id_fkey" FOREIGN KEY ("tenant_id", "batch_id") REFERENCES "product_batches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_tenant_id_from_branch_id_fkey" FOREIGN KEY ("tenant_id", "from_branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_tenant_id_to_branch_id_fkey" FOREIGN KEY ("tenant_id", "to_branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfer_items" ADD CONSTRAINT "stock_transfer_items_tenant_id_transfer_id_fkey" FOREIGN KEY ("tenant_id", "transfer_id") REFERENCES "stock_transfers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfer_items" ADD CONSTRAINT "stock_transfer_items_tenant_id_product_id_fkey" FOREIGN KEY ("tenant_id", "product_id") REFERENCES "products"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfer_items" ADD CONSTRAINT "stock_transfer_items_tenant_id_batch_id_fkey" FOREIGN KEY ("tenant_id", "batch_id") REFERENCES "product_batches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;




-- =============================================================================
-- Hand-written part (docs/19-module-development-guidelines.md): constraints,
-- state guards, the stock ledger, grants, row-level security, permissions.
--
-- The enum values added above (PRODUCT, the stock document types) cannot be
-- used as enum literals in the transaction that adds them, so the checks
-- below compare them as text.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Constraints
-- -----------------------------------------------------------------------------

-- A PRODUCT line sells a product (and only it); no other line names one.
ALTER TABLE "invoice_items"
  ADD CONSTRAINT "invoice_items_product_line" CHECK (
    ("type"::text = 'PRODUCT') = ("product_id" IS NOT NULL) AND
    ("type"::text <> 'PRODUCT' OR ("service_id" IS NULL AND "appointment_line_id" IS NULL)));

ALTER TABLE "credit_note_items"
  ADD CONSTRAINT "credit_note_items_restock" CHECK ("restock_quantity" IS NULL OR "restock_quantity" > 0);

-- Product commission rules apply to every product (no service or category).
ALTER TABLE "commission_rules"
  ADD CONSTRAINT "commission_rules_product_untargeted" CHECK (
    "item_type"::text <> 'PRODUCT' OR ("service_id" IS NULL AND "category_id" IS NULL));

ALTER TABLE "product_categories"
  ADD CONSTRAINT "product_categories_name_present" CHECK (length(btrim("name")) > 0);
CREATE UNIQUE INDEX "product_categories_tenant_id_lower_name_key"
  ON "product_categories" ("tenant_id", lower("name"));

ALTER TABLE "products"
  ADD CONSTRAINT "products_name_present" CHECK (length(btrim("name")) > 0),
  ADD CONSTRAINT "products_unit_present" CHECK (length(btrim("unit")) > 0),
  -- Sold, used in services, or both; a retail product has a till price.
  ADD CONSTRAINT "products_use" CHECK ("is_retail" OR "is_consumable"),
  ADD CONSTRAINT "products_retail_price" CHECK (NOT "is_retail" OR "retail_price" IS NOT NULL),
  ADD CONSTRAINT "products_amounts" CHECK (
    ("retail_price" IS NULL OR "retail_price" >= 0) AND ("cost_price" IS NULL OR "cost_price" >= 0) AND
    ("reorder_level" IS NULL OR "reorder_level" >= 0));
-- Names, codes and barcodes are unique per business, ignoring case (409).
CREATE UNIQUE INDEX "products_tenant_id_lower_name_key" ON "products" ("tenant_id", lower("name"));
CREATE UNIQUE INDEX "products_tenant_id_lower_sku_key"
  ON "products" ("tenant_id", lower("sku")) WHERE "sku" IS NOT NULL;
CREATE UNIQUE INDEX "products_tenant_id_barcode_key"
  ON "products" ("tenant_id", "barcode") WHERE "barcode" IS NOT NULL;

ALTER TABLE "product_batches"
  ADD CONSTRAINT "product_batches_number_present" CHECK (length(btrim("batch_number")) > 0);

ALTER TABLE "service_recipe_items"
  ADD CONSTRAINT "service_recipe_items_quantity" CHECK ("quantity" > 0);

ALTER TABLE "stock_balances"
  ADD CONSTRAINT "stock_balances_reorder_level" CHECK ("reorder_level" IS NULL OR "reorder_level" >= 0);

-- Every movement changes stock, in the direction of its type, and names the
-- document that caused it.
ALTER TABLE "stock_movements"
  ADD CONSTRAINT "stock_movements_sign" CHECK (
    "quantity" <> 0 AND
    ("type" NOT IN ('RECEIPT', 'SALE_RETURN', 'CONSUMPTION_RETURN', 'TRANSFER_IN') OR "quantity" > 0) AND
    ("type" NOT IN ('SALE', 'CONSUMPTION', 'TRANSFER_OUT') OR "quantity" < 0) AND
    ("unit_cost" IS NULL OR "unit_cost" >= 0)),
  ADD CONSTRAINT "stock_movements_document" CHECK (
    ("type" <> 'RECEIPT' OR "goods_receipt_id" IS NOT NULL) AND
    ("type" NOT IN ('SALE', 'SALE_RETURN', 'CONSUMPTION', 'CONSUMPTION_RETURN') OR
      ("invoice_id" IS NOT NULL AND "invoice_item_id" IS NOT NULL)) AND
    ("type" NOT IN ('SALE_RETURN', 'CONSUMPTION_RETURN') OR "reverses_id" IS NOT NULL) AND
    ("type" <> 'ADJUSTMENT' OR "adjustment_id" IS NOT NULL) AND
    ("type" NOT IN ('TRANSFER_OUT', 'TRANSFER_IN') OR "transfer_id" IS NOT NULL));

ALTER TABLE "suppliers"
  ADD CONSTRAINT "suppliers_name_present" CHECK (length(btrim("name")) > 0);
CREATE UNIQUE INDEX "suppliers_tenant_id_lower_name_key" ON "suppliers" ("tenant_id", lower("name"));

ALTER TABLE "purchase_orders"
  ADD CONSTRAINT "purchase_orders_total" CHECK ("total" >= 0),
  ADD CONSTRAINT "purchase_orders_ordered" CHECK ("status" IN ('DRAFT', 'CANCELLED') OR "ordered_at" IS NOT NULL),
  ADD CONSTRAINT "purchase_orders_closed" CHECK (
    ("status" IN ('CLOSED', 'CANCELLED')) = ("closed_at" IS NOT NULL) AND
    ("status" NOT IN ('CLOSED', 'CANCELLED') OR "close_reason" IS NOT NULL));

ALTER TABLE "purchase_order_items"
  ADD CONSTRAINT "purchase_order_items_amounts" CHECK (
    "quantity" > 0 AND "received_quantity" >= 0 AND "unit_cost" >= 0 AND "line_total" >= 0);

ALTER TABLE "goods_receipts"
  ADD CONSTRAINT "goods_receipts_total" CHECK ("total" >= 0);
ALTER TABLE "goods_receipt_items"
  ADD CONSTRAINT "goods_receipt_items_amounts" CHECK (
    "quantity" > 0 AND "unit_cost" >= 0 AND "line_total" >= 0);

ALTER TABLE "stock_transfers"
  ADD CONSTRAINT "stock_transfers_two_branches" CHECK ("from_branch_id" <> "to_branch_id"),
  ADD CONSTRAINT "stock_transfers_state" CHECK (
    ("status" = 'RECEIVED') = ("received_at" IS NOT NULL) AND
    ("status" = 'CANCELLED') = ("cancelled_at" IS NOT NULL) AND
    ("status" <> 'CANCELLED' OR "cancel_reason" IS NOT NULL));
ALTER TABLE "stock_transfer_items"
  ADD CONSTRAINT "stock_transfer_items_quantity" CHECK ("quantity" > 0);

-- -----------------------------------------------------------------------------
-- 2. State guards (fire for every role, the schema owner included)
-- -----------------------------------------------------------------------------

-- The ledger and the documents that wrote it never change (same function as
-- the Phase 3 financial rows). Batches keep their number and expiry.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'stock_movements', 'goods_receipts', 'goods_receipt_items', 'stock_adjustments',
    'stock_transfer_items', 'product_batches'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION financial_row_append_only()',
      t || '_append_only', t);
  END LOOP;
END
$$;

-- A balance keeps its branch and product; only the quantity (with a
-- movement) and the branch's reorder level change.
CREATE OR REPLACE FUNCTION stock_balances_guard_update() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF (to_jsonb(NEW) - 'quantity' - 'reorder_level' - 'updated_at') IS DISTINCT FROM
     (to_jsonb(OLD) - 'quantity' - 'reorder_level' - 'updated_at') THEN
    RAISE EXCEPTION 'stock balance keeps its branch and product'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "stock_balances_guard_update"
  BEFORE UPDATE ON "stock_balances"
  FOR EACH ROW EXECUTE FUNCTION stock_balances_guard_update();

-- A purchase order is edited only as a draft. Once ordered, only its status
-- and closing details change: DRAFT → ORDERED | CANCELLED; ORDERED →
-- PARTIALLY_RECEIVED | RECEIVED | CANCELLED; PARTIALLY_RECEIVED → RECEIVED |
-- CLOSED. RECEIVED, CLOSED and CANCELLED are final. Its branch and number never change.
CREATE OR REPLACE FUNCTION purchase_orders_guard_update() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  old_status text := OLD.status::text;
  new_status text := NEW.status::text;
BEGIN
  IF NEW.branch_id <> OLD.branch_id OR NEW.sequence_number <> OLD.sequence_number OR NEW.number <> OLD.number THEN
    RAISE EXCEPTION 'purchase order % keeps its branch and number', OLD.number
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF old_status <> 'DRAFT' AND
     (to_jsonb(NEW) - 'status' - 'closed_at' - 'closed_by_name' - 'close_reason' - 'updated_at') IS DISTINCT FROM
     (to_jsonb(OLD) - 'status' - 'closed_at' - 'closed_by_name' - 'close_reason' - 'updated_at') THEN
    RAISE EXCEPTION 'purchase order % was sent: only its status can change', OLD.number
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF new_status <> old_status AND NOT (
       (old_status = 'DRAFT' AND new_status IN ('ORDERED', 'CANCELLED')) OR
       (old_status = 'ORDERED' AND new_status IN ('PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED')) OR
       (old_status = 'PARTIALLY_RECEIVED' AND new_status IN ('RECEIVED', 'CLOSED'))) THEN
    RAISE EXCEPTION 'purchase order % cannot go from % to %', OLD.number, old_status, new_status
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "purchase_orders_guard_update"
  BEFORE UPDATE ON "purchase_orders"
  FOR EACH ROW EXECUTE FUNCTION purchase_orders_guard_update();

-- Lines are added, changed and removed only while their order is a draft;
-- after that only what was received moves.
CREATE OR REPLACE FUNCTION purchase_order_items_guard() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  line purchase_order_items%ROWTYPE;
  order_status text;
BEGIN
  IF TG_OP = 'DELETE' THEN line := OLD; ELSE line := NEW; END IF;
  SELECT status::text INTO order_status FROM purchase_orders
    WHERE tenant_id = line.tenant_id AND id = line.purchase_order_id;
  IF TG_OP = 'UPDATE' AND
     ((to_jsonb(NEW) - 'received_quantity' - 'updated_at') IS NOT DISTINCT FROM
      (to_jsonb(OLD) - 'received_quantity' - 'updated_at')) THEN
    RETURN NEW;
  END IF;
  IF order_status IS DISTINCT FROM 'DRAFT' THEN
    RAISE EXCEPTION 'the lines of a purchase order change only while it is a draft'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "purchase_order_items_guard"
  BEFORE INSERT OR UPDATE OR DELETE ON "purchase_order_items"
  FOR EACH ROW EXECUTE FUNCTION purchase_order_items_guard();

-- A transfer goes IN_TRANSIT → RECEIVED or CANCELLED, once; its branches,
-- number and lines never change.
CREATE OR REPLACE FUNCTION stock_transfers_guard_update() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  mutable text[] := ARRAY[
    'status', 'received_by_id', 'received_by_name', 'received_at', 'cancelled_at',
    'cancelled_by_name', 'cancel_reason', 'updated_at'];
BEGIN
  IF (to_jsonb(NEW) - mutable) IS DISTINCT FROM (to_jsonb(OLD) - mutable) THEN
    RAISE EXCEPTION 'transfer % keeps what was sent', OLD.number
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.status::text <> 'IN_TRANSIT' OR NEW.status::text NOT IN ('RECEIVED', 'CANCELLED') THEN
    RAISE EXCEPTION 'transfer % cannot go from % to %', OLD.number, OLD.status, NEW.status
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "stock_transfers_guard_update"
  BEFORE UPDATE ON "stock_transfers"
  FOR EACH ROW EXECUTE FUNCTION stock_transfers_guard_update();

-- -----------------------------------------------------------------------------
-- 3. The stock ledger (Phase 6 acceptance: stock balance = sum of movements).
--
--    The service moves a balance (INSERT … ON CONFLICT DO UPDATE, which locks
--    the row until commit) and then writes the movement. Here each movement
--    takes its balance_after from that row, and is refused when it would take
--    the branch below zero while the business does not allow negative stock
--    (services' consumption excepted). At commit, every balance touched must
--    equal the sum of its movements.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION stock_movements_balance() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  balance numeric;
  allow_negative boolean;
BEGIN
  SELECT quantity INTO balance FROM stock_balances
    WHERE tenant_id = NEW.tenant_id AND branch_id = NEW.branch_id AND product_id = NEW.product_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'move the stock balance before writing the movement'
      USING ERRCODE = 'check_violation';
  END IF;
  NEW.balance_after := balance;
  IF NEW.quantity < 0 AND balance < 0 AND NEW.type <> 'CONSUMPTION' THEN
    SELECT allow_negative_stock INTO allow_negative FROM inventory_settings
      WHERE tenant_id = NEW.tenant_id;
    IF NOT coalesce(allow_negative, false) THEN
      RAISE EXCEPTION 'not enough stock: the balance would be %', balance
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "stock_movements_balance"
  BEFORE INSERT ON "stock_movements"
  FOR EACH ROW EXECUTE FUNCTION stock_movements_balance();

CREATE OR REPLACE FUNCTION stock_balances_check_sum() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  held numeric;
  total numeric;
BEGIN
  SELECT quantity INTO held FROM stock_balances
    WHERE tenant_id = NEW.tenant_id AND branch_id = NEW.branch_id AND product_id = NEW.product_id;
  SELECT coalesce(sum(quantity), 0) INTO total FROM stock_movements
    WHERE tenant_id = NEW.tenant_id AND branch_id = NEW.branch_id AND product_id = NEW.product_id;
  IF coalesce(held, 0) <> total THEN
    RAISE EXCEPTION 'stock of product % at branch % is % but its movements add up to %',
      NEW.product_id, NEW.branch_id, coalesce(held, 0), total
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER "stock_movements_balance_matches"
  AFTER INSERT ON "stock_movements"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION stock_balances_check_sum();
CREATE CONSTRAINT TRIGGER "stock_balances_sum_matches"
  AFTER INSERT OR UPDATE OF "quantity" ON "stock_balances"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION stock_balances_check_sum();

-- What a purchase order line received is the sum of its receipt lines.
CREATE OR REPLACE FUNCTION purchase_order_items_check_received() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  line_tenant uuid := NEW.tenant_id;
  line_id uuid;
  received numeric;
  total numeric;
BEGIN
  IF TG_TABLE_NAME = 'goods_receipt_items' THEN
    line_id := NEW.purchase_order_item_id;
    IF line_id IS NULL THEN RETURN NULL; END IF;
  ELSE
    line_id := NEW.id;
  END IF;
  SELECT received_quantity INTO received FROM purchase_order_items
    WHERE tenant_id = line_tenant AND id = line_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT coalesce(sum(quantity), 0) INTO total FROM goods_receipt_items
    WHERE tenant_id = line_tenant AND purchase_order_item_id = line_id;
  IF received <> total THEN
    RAISE EXCEPTION 'purchase order line % received % but its receipts add up to %', line_id, received, total
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER "goods_receipt_items_received_matches"
  AFTER INSERT ON "goods_receipt_items"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION purchase_order_items_check_received();
CREATE CONSTRAINT TRIGGER "purchase_order_items_received_matches"
  AFTER INSERT OR UPDATE OF "received_quantity" ON "purchase_order_items"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION purchase_order_items_check_received();

-- -----------------------------------------------------------------------------
-- 4. Runtime role (salon_app): least privilege. The ledger and the documents
--    that write it are insert-only; balances are never deleted.
-- -----------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON "product_categories"   TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "products"             TO salon_app;
GRANT SELECT, INSERT                 ON "product_batches"      TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "inventory_settings"   TO salon_app;
GRANT SELECT, INSERT, DELETE         ON "service_recipe_items" TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "stock_balances"       TO salon_app;
GRANT SELECT, INSERT                 ON "stock_movements"      TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "suppliers"            TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "purchase_orders"      TO salon_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "purchase_order_items" TO salon_app;
GRANT SELECT, INSERT                 ON "goods_receipts"       TO salon_app;
GRANT SELECT, INSERT                 ON "goods_receipt_items"  TO salon_app;
GRANT SELECT, INSERT                 ON "stock_adjustments"    TO salon_app;
GRANT SELECT, INSERT, UPDATE         ON "stock_transfers"      TO salon_app;
GRANT SELECT, INSERT                 ON "stock_transfer_items" TO salon_app;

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
    'product_categories', 'products', 'product_batches', 'inventory_settings',
    'service_recipe_items', 'stock_balances', 'stock_movements', 'suppliers', 'purchase_orders',
    'purchase_order_items', 'goods_receipts', 'goods_receipt_items', 'stock_adjustments',
    'stock_transfers', 'stock_transfer_items'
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
-- 6. Phase 6 permissions for businesses created before this release (same
--    one-off approach as Phases 2–5; the Business Owner needs no rows).
-- -----------------------------------------------------------------------------
INSERT INTO "permissions" ("id", "key", "scope", "description", "created_at", "updated_at")
SELECT gen_random_uuid(), p.key, 'TENANT', p.description, now(), now()
FROM (VALUES
  ('inventory.view', 'View products, stock levels and movements, purchase orders, receipts and transfers'),
  ('inventory.manage', 'Manage products and categories, service recipes, reorder levels and the stock policy'),
  ('inventory.adjust', 'Adjust stock: counts, damage, expiry and other write-offs'),
  ('inventory.transfer', 'Send stock to another branch and receive transfers'),
  ('purchase-orders.manage', 'Create, send, close and cancel purchase orders'),
  ('purchase-orders.receive', 'Receive deliveries into stock (goods receipts)'),
  ('suppliers.view', 'View suppliers'),
  ('suppliers.manage', 'Add and change suppliers')
) AS p(key, description)
ON CONFLICT ("key") DO NOTHING;

-- Administrators and inventory managers run the whole stock area; branch
-- managers run stock at their branches; accountants read stock and suppliers.
INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT r."tenant_id", r."id", p."id"
FROM "roles" r
JOIN "permissions" p ON p."key" IN (
  'inventory.view', 'inventory.manage', 'inventory.adjust', 'inventory.transfer',
  'purchase-orders.manage', 'purchase-orders.receive', 'suppliers.view', 'suppliers.manage')
WHERE r."is_system" AND r."key" IN ('business-admin', 'inventory-manager')
ON CONFLICT DO NOTHING;

INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT r."tenant_id", r."id", p."id"
FROM "roles" r
JOIN "permissions" p ON p."key" IN (
  'inventory.view', 'inventory.adjust', 'inventory.transfer', 'purchase-orders.manage',
  'purchase-orders.receive', 'suppliers.view')
WHERE r."is_system" AND r."key" = 'branch-manager'
ON CONFLICT DO NOTHING;

INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_id")
SELECT r."tenant_id", r."id", p."id"
FROM "roles" r
JOIN "permissions" p ON p."key" IN ('inventory.view', 'suppliers.view')
WHERE r."is_system" AND r."key" = 'accountant'
ON CONFLICT DO NOTHING;
