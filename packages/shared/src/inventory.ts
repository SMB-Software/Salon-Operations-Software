/**
 * Phase 6: inventory and suppliers (BR-I1–I4).
 *
 * Contracts shared by the API and the web app, and the pure stock maths both
 * use: exact quantities, line costs, which batches a stock-out takes (first
 * expiry first), how a purchase order's status follows its receipts, and
 * when a product is low at a branch.
 *
 * Quantities are decimal strings with up to 3 decimals ("2", "0.5", "15.25")
 * so products can be counted in pieces or measured in ml or g. Inside, they
 * are integer thousandths (BigInt), like money in pricing.ts. Money is a
 * decimal string; local dates are `YYYY-MM-DD`.
 */
import { divRound, fromCents, toCents } from './pricing.js';

// =============================================================================
// Quantities
// =============================================================================

const QUANTITY_PATTERN = /^-?\d{1,9}(\.\d{1,3})?$/;
const QUANTITY_SCALE = 1000n;

/** Whether a string is a valid quantity (may be negative: balances and movements are signed). */
export const isSignedQuantity = (value: unknown): value is string =>
  typeof value === 'string' && QUANTITY_PATTERN.test(value);

/** Whether a string is a quantity above zero ("1", "0.5", "250.125"). */
export const isPositiveQuantity = (value: unknown): value is string =>
  isSignedQuantity(value) && !value.startsWith('-') && toMilli(value) > 0n;

/** Whether a string is a quantity of zero or more (a count, a reorder level). */
export const isNonNegativeQuantity = (value: unknown): value is string =>
  isSignedQuantity(value) && !value.startsWith('-');

/** "12.5" → 12500n thousandths; "-0.25" → -250n. */
export function toMilli(quantity: string): bigint {
  if (!QUANTITY_PATTERN.test(quantity)) throw new Error(`Invalid quantity: ${quantity}`);
  const negative = quantity.startsWith('-');
  const [whole = '0', fraction = ''] = (negative ? quantity.slice(1) : quantity).split('.');
  const value = BigInt(whole + fraction.padEnd(3, '0'));
  return negative ? -value : value;
}

/** 12500n → "12.5"; 2000n → "2"; -250n → "-0.25" (no trailing zeros). */
export function fromMilli(milli: bigint): string {
  const negative = milli < 0n;
  const abs = negative ? -milli : milli;
  const whole = abs / QUANTITY_SCALE;
  const fraction = (abs % QUANTITY_SCALE).toString().padStart(3, '0').replace(/0+$/, '');
  return `${negative && abs > 0n ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''}`;
}

/** A quantity in its shortest form ("2.000" → "2", "0.500" → "0.5"). */
export const normalizeQuantity = (quantity: string): string => fromMilli(toMilli(quantity));

export const sumQuantity = (quantities: readonly string[]): string =>
  fromMilli(quantities.reduce((sum, q) => sum + toMilli(q), 0n));

export const subtractQuantity = (a: string, b: string): string =>
  fromMilli(toMilli(a) - toMilli(b));

export const negateQuantity = (quantity: string): string => fromMilli(-toMilli(quantity));

/** −1, 0 or 1. */
export function compareQuantity(a: string, b: string): number {
  const d = toMilli(a) - toMilli(b);
  return d === 0n ? 0 : d < 0n ? -1 : 1;
}

/** a × b for two quantities (a recipe amount times the services done), exact to 3 decimals. */
export function multiplyQuantity(a: string, b: string): string {
  const product = toMilli(a) * toMilli(b);
  const negative = product < 0n;
  const rounded = divRound(negative ? -product : product, QUANTITY_SCALE);
  return fromMilli(negative ? -rounded : rounded);
}

/** quantity × unit cost, rounded half-up to the cent (a negative quantity gives a negative cost). */
export function lineCost(quantity: string, unitCost: string): string {
  const milli = toMilli(quantity);
  const abs = divRound((milli < 0n ? -milli : milli) * toCents(unitCost), QUANTITY_SCALE);
  return fromCents(milli < 0n ? -abs : abs);
}

// =============================================================================
// Catalogue (BR-I1)
// =============================================================================

/** Units offered in forms; any short unit may be typed. */
export const SUGGESTED_PRODUCT_UNITS = ['pcs', 'ml', 'l', 'g', 'kg', 'bottle', 'box', 'pack'];

export interface ProductCategory {
  id: string;
  name: string;
  sortOrder: number;
  /** Products in the category (retired ones included). */
  productCount: number;
}

export interface ProductSummary {
  id: string;
  name: string;
  sku: string | null;
  unit: string;
}

/**
 * A product the business stocks. Retail products are sold at the till;
 * consumables are used up by services (recipes). A product may be both.
 */
export interface Product extends ProductSummary {
  categoryId: string | null;
  categoryName: string | null;
  description: string | null;
  barcode: string | null;
  isRetail: boolean;
  isConsumable: boolean;
  /** Till price (retail products). */
  retailPrice: string | null;
  /** Cost of one unit: set by hand, updated by each goods receipt. */
  costPrice: string | null;
  /** Receipts record a batch number and expiry; stock-outs take the first expiry first. */
  trackBatches: boolean;
  /** Low-stock threshold at every branch, unless a branch sets its own. */
  reorderLevel: string | null;
  isActive: boolean;
  /** On hand across the branches the user can access. */
  onHand: string;
  createdAt: string;
  updatedAt: string;
}

/** A product the till can sell, with what the branch has. */
export interface RetailProduct extends ProductSummary {
  barcode: string | null;
  retailPrice: string;
  categoryName: string | null;
  /** On hand at the branch asked about. */
  onHand: string;
}

/** Products a service uses each time it is done (BR-I1 consumption). */
export interface ServiceRecipeLine {
  productId: string;
  productName: string;
  unit: string;
  /** Used per service, in the product's unit. */
  quantity: string;
}

export interface ServiceRecipe {
  serviceId: string;
  serviceName: string;
  items: ServiceRecipeLine[];
}

// =============================================================================
// Stock (BR-I2, BR-I4)
// =============================================================================

/** What a branch holds of a product. The balance is the sum of its movements. */
export interface StockLevel {
  product: ProductSummary & { categoryName: string | null; isActive: boolean };
  branch: { id: string; name: string };
  quantity: string;
  /** The branch's own threshold, or the product's. Null: no alert. */
  reorderLevel: string | null;
  /** The branch's own threshold (null when it follows the product). */
  branchReorderLevel: string | null;
  low: boolean;
  /** quantity × cost price (0 when negative or no cost is known). */
  value: string;
}

/**
 * RECEIPT: goods received. SALE / SALE_RETURN: sold at the till, and put back
 * by a void or refund. CONSUMPTION / CONSUMPTION_RETURN: used by a service,
 * and given back by a void. ADJUSTMENT: counted, damaged, expired... with a
 * reason. TRANSFER_OUT / TRANSFER_IN: moved between branches.
 */
export const STOCK_MOVEMENT_TYPES = [
  'RECEIPT',
  'SALE',
  'SALE_RETURN',
  'CONSUMPTION',
  'CONSUMPTION_RETURN',
  'ADJUSTMENT',
  'TRANSFER_OUT',
  'TRANSFER_IN',
] as const;
export type StockMovementType = (typeof STOCK_MOVEMENT_TYPES)[number];

export interface StockBatch {
  id: string;
  batchNumber: string;
  expiresOn: string | null;
}

/** One row of the append-only stock ledger. */
export interface StockMovement {
  id: string;
  type: StockMovementType;
  product: ProductSummary;
  branch: { id: string; name: string };
  batch: StockBatch | null;
  /** Signed: positive in, negative out. */
  quantity: string;
  /** The branch's balance of the product after this movement. */
  balanceAfter: string;
  unitCost: string | null;
  /** The document that moved the stock. */
  document: { type: StockDocumentType; id: string; number: string } | null;
  reason: StockAdjustmentReason | null;
  note: string | null;
  businessDate: string;
  actorName: string | null;
  createdAt: string;
}

export type StockDocumentType =
  'INVOICE' | 'CREDIT_NOTE' | 'GOODS_RECEIPT' | 'STOCK_ADJUSTMENT' | 'STOCK_TRANSFER';

/** What is left of each batch of a product at a branch (batch-tracked products). */
export interface BatchLevel extends StockBatch {
  quantity: string;
  receivedOn: string;
}

export interface InventorySettings {
  /**
   * Whether sales, adjustments and transfers may take a branch below zero.
   * Off: they are refused when stock is short. Services always use what their
   * recipes need (a service is never blocked by a stock count); the balance
   * may then go negative until it is counted or received.
   */
  allowNegativeStock: boolean;
}

// =============================================================================
// Adjustments (stock counts and write-offs)
// =============================================================================

export const STOCK_ADJUSTMENT_REASONS = [
  'COUNT',
  'DAMAGED',
  'EXPIRED',
  'LOST',
  'INTERNAL_USE',
  'OPENING',
  'RETURNED_TO_SUPPLIER',
  'OTHER',
] as const;
export type StockAdjustmentReason = (typeof STOCK_ADJUSTMENT_REASONS)[number];

export const STOCK_ADJUSTMENT_REASON_LABELS: Record<StockAdjustmentReason, string> = {
  COUNT: 'Stock count',
  DAMAGED: 'Damaged',
  EXPIRED: 'Expired',
  LOST: 'Lost or stolen',
  INTERNAL_USE: 'Used in the salon',
  OPENING: 'Opening stock',
  RETURNED_TO_SUPPLIER: 'Returned to supplier',
  OTHER: 'Other',
};

export interface StockAdjustmentLine {
  product: ProductSummary;
  batch: StockBatch | null;
  /** Signed change. */
  quantity: string;
  balanceAfter: string;
}

export interface StockAdjustment {
  id: string;
  number: string;
  branch: { id: string; name: string };
  reason: StockAdjustmentReason;
  note: string | null;
  businessDate: string;
  lines: StockAdjustmentLine[];
  createdByName: string | null;
  createdAt: string;
}

// =============================================================================
// Suppliers and purchasing (BR-I3)
// =============================================================================

export interface Supplier {
  id: string;
  name: string;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  taxNumber: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * DRAFT: being prepared. ORDERED: sent to the supplier. PARTIALLY_RECEIVED:
 * some goods arrived. RECEIVED: everything arrived. CLOSED: closed short (the
 * rest will not come). CANCELLED: called off before anything arrived.
 */
export const PURCHASE_ORDER_STATUSES = [
  'DRAFT',
  'ORDERED',
  'PARTIALLY_RECEIVED',
  'RECEIVED',
  'CLOSED',
  'CANCELLED',
] as const;
export type PurchaseOrderStatus = (typeof PURCHASE_ORDER_STATUSES)[number];

/** Orders that can still receive goods. */
export const RECEIVABLE_PO_STATUSES: readonly PurchaseOrderStatus[] = [
  'ORDERED',
  'PARTIALLY_RECEIVED',
];

export interface PurchaseOrderLine {
  id: string;
  product: ProductSummary;
  quantity: string;
  receivedQuantity: string;
  /** quantity − received (never below 0). */
  outstanding: string;
  unitCost: string;
  lineTotal: string;
}

export interface PurchaseOrderSummary {
  id: string;
  number: string;
  status: PurchaseOrderStatus;
  supplier: { id: string; name: string };
  branch: { id: string; name: string };
  expectedOn: string | null;
  total: string;
  orderedAt: string | null;
  createdAt: string;
}

export interface PurchaseOrder extends PurchaseOrderSummary {
  notes: string | null;
  lines: PurchaseOrderLine[];
  receipts: { id: string; number: string; receivedOn: string; total: string }[];
  createdByName: string | null;
  closedAt: string | null;
  closeReason: string | null;
}

export interface GoodsReceiptLine {
  id: string;
  product: ProductSummary;
  purchaseOrderLineId: string | null;
  quantity: string;
  unitCost: string;
  lineTotal: string;
  batch: StockBatch | null;
}

export interface GoodsReceipt {
  id: string;
  number: string;
  branch: { id: string; name: string };
  purchaseOrder: { id: string; number: string } | null;
  supplier: { id: string; name: string } | null;
  /** The supplier's delivery note or invoice number. */
  supplierReference: string | null;
  receivedOn: string;
  notes: string | null;
  total: string;
  lines: GoodsReceiptLine[];
  createdByName: string | null;
  createdAt: string;
}

// =============================================================================
// Transfers between branches
// =============================================================================

/** IN_TRANSIT: left the sending branch. RECEIVED: arrived. CANCELLED: went back. */
export const STOCK_TRANSFER_STATUSES = ['IN_TRANSIT', 'RECEIVED', 'CANCELLED'] as const;
export type StockTransferStatus = (typeof STOCK_TRANSFER_STATUSES)[number];

export interface StockTransferLine {
  id: string;
  product: ProductSummary;
  batch: StockBatch | null;
  quantity: string;
}

export interface StockTransfer {
  id: string;
  number: string;
  status: StockTransferStatus;
  fromBranch: { id: string; name: string };
  toBranch: { id: string; name: string };
  notes: string | null;
  lines: StockTransferLine[];
  sentByName: string | null;
  sentAt: string;
  receivedByName: string | null;
  receivedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
}

// =============================================================================
// Pure rules
// =============================================================================

/** Low when a threshold is set and the balance is at or below it (BR-I4). */
export function isLowStock(quantity: string, reorderLevel: string | null): boolean {
  return reorderLevel !== null && compareQuantity(quantity, reorderLevel) <= 0;
}

/** The status of an ordered purchase order once `received` of each line has arrived. */
export function receivedStatus(
  lines: readonly { quantity: string; receivedQuantity: string }[],
): Extract<PurchaseOrderStatus, 'ORDERED' | 'PARTIALLY_RECEIVED' | 'RECEIVED'> {
  const any = lines.some((l) => toMilli(l.receivedQuantity) > 0n);
  if (!any) return 'ORDERED';
  const all = lines.every((l) => toMilli(l.receivedQuantity) >= toMilli(l.quantity));
  return all ? 'RECEIVED' : 'PARTIALLY_RECEIVED';
}

/** What is still to come on a purchase order line (never negative: more may arrive). */
export function outstanding(quantity: string, received: string): string {
  const left = toMilli(quantity) - toMilli(received);
  return fromMilli(left > 0n ? left : 0n);
}

export interface BatchStock {
  id: string;
  expiresOn: string | null;
  /** On hand of this batch at the branch. */
  quantity: string;
}

/**
 * Which batches a stock-out of `needed` takes: first expiry first (no expiry
 * last), then the oldest batch. Batches with nothing left are skipped. What
 * the batches cannot cover comes back with `batchId: null` (stock not
 * recorded against a batch, or a shortfall the negative stock policy allows).
 */
export function allocateFefo(
  batches: readonly BatchStock[],
  needed: string,
): { batchId: string | null; quantity: string }[] {
  let left = toMilli(needed);
  const ordered = [...batches]
    .filter((b) => toMilli(b.quantity) > 0n)
    .sort((a, b) => {
      if (a.expiresOn === b.expiresOn) return a.id < b.id ? -1 : 1;
      if (a.expiresOn === null) return 1;
      if (b.expiresOn === null) return -1;
      return a.expiresOn < b.expiresOn ? -1 : 1;
    });
  const taken: { batchId: string | null; quantity: string }[] = [];
  for (const batch of ordered) {
    if (left <= 0n) break;
    const take = toMilli(batch.quantity) < left ? toMilli(batch.quantity) : left;
    taken.push({ batchId: batch.id, quantity: fromMilli(take) });
    left -= take;
  }
  if (left > 0n) taken.push({ batchId: null, quantity: fromMilli(left) });
  return taken;
}

/**
 * What a sale or service takes from stock, one total per product: retail
 * lines take their quantity; service lines take their recipe times the
 * services done.
 */
export function stockNeeded(
  lines: readonly (
    | { kind: 'product'; productId: string; quantity: string }
    | {
        kind: 'service';
        recipe: readonly { productId: string; quantity: string }[];
        quantity: string;
      }
  )[],
): Map<string, string> {
  const totals = new Map<string, bigint>();
  const add = (productId: string, quantity: string) =>
    totals.set(productId, (totals.get(productId) ?? 0n) + toMilli(quantity));
  for (const line of lines) {
    if (line.kind === 'product') add(line.productId, line.quantity);
    else for (const r of line.recipe) add(r.productId, multiplyQuantity(r.quantity, line.quantity));
  }
  return new Map([...totals].map(([id, milli]) => [id, fromMilli(milli)]));
}
