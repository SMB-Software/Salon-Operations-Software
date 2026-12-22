import { Injectable } from '@nestjs/common';
import { businessRule } from '../../common/errors/reasoned.exception.js';
import type { TenantTransaction } from '../../database/prisma.service.js';

type Tx = TenantTransaction;

/**
 * Checkout ports (Phase 5). The point of sale sells packages and memberships,
 * redeems package sessions, applies membership discounts and takes loyalty
 * points as a payment, all inside the checkout transaction. Those modules sit
 * above sales and register their implementation at start-up, so sales never
 * depends on them (docs/10 boundary rule 6, ADR-018). Their reactions to a
 * sale being paid, voided or refunded go through the settlement participants
 * (sales.participants.ts), like commissions. Inventory (Phase 6) takes stock
 * for retail products and services' recipes the same way.
 */

/** A PACKAGE or MEMBERSHIP line just written: the record it sells is created from it. */
export interface SoldLine {
  invoiceId: string;
  invoiceItemId: string;
  branchId: string;
  customerId: string;
  /** Local date of the sale at the branch. */
  businessDate: string;
  /** The catalogue price the line was sold at (before discounts). */
  unitPrice: string;
}

/** What a catalogue line is sold as: its frozen name and price. */
export interface Quote {
  description: string;
  unitPrice: string;
}

export interface PackageCheckoutPort {
  /** Name and price of an active package (422 UNKNOWN_PACKAGE otherwise). */
  quotePackage(tx: Tx, packageId: string): Promise<Quote>;
  /** Creates the client's package a PACKAGE line sold: PENDING until the invoice is paid. */
  sellPackage(tx: Tx, line: SoldLine & { packageId: string }): Promise<void>;
  /**
   * Checks the client can use these sessions on `businessDate` (their own,
   * active, not expired, enough left; quantities are totals per item) and
   * locks the items. Returns the service and package of each item.
   */
  checkRedemptions(
    tx: Tx,
    input: {
      customerId: string;
      businessDate: string;
      redemptions: { customerPackageItemId: string; quantity: number }[];
    },
  ): Promise<Map<string, RedeemableItem>>;
  /** Uses sessions for a price-0 service line. */
  redeem(
    tx: Tx,
    usage: {
      customerPackageItemId: string;
      quantity: number;
      invoiceId: string;
      invoiceItemId: string;
      employeeId: string | null;
      businessDate: string;
    },
  ): Promise<void>;
}

export interface RedeemableItem {
  serviceId: string;
  serviceName: string;
  customerPackageId: string;
  packageName: string;
}

export interface MembershipCheckoutPort {
  /** Name and price of an active plan (422 UNKNOWN_PLAN otherwise). */
  quotePlan(tx: Tx, planId: string): Promise<Quote>;
  /** Creates the membership a MEMBERSHIP line sold: PENDING until the invoice is paid. */
  sellMembership(tx: Tx, line: SoldLine & { planId: string }): Promise<void>;
  /** The best discount of the client's current memberships on `businessDate`, or null. */
  memberDiscount(
    tx: Tx,
    customerId: string,
    businessDate: string,
  ): Promise<{ customerMembershipId: string; rate: string } | null>;
}

export interface PointsMovement {
  invoiceId: string;
  invoiceNumber: string;
  branchId: string;
  businessDate: string;
}

export interface LoyaltyPaymentPort {
  /**
   * Takes the points that pay `amount` from the invoice's client, for the
   * payment just written. 422 when the programme is off, there is no client,
   * the amount is not a whole number of points or the client has too few.
   */
  redeem(
    tx: Tx,
    input: PointsMovement & { customerId: string | null; amount: string; paymentId: string },
  ): Promise<number>;
  /** Gives back the points of a points payment that a void reversed. */
  restore(
    tx: Tx,
    input: PointsMovement & { paymentId: string; reversalPaymentId: string },
  ): Promise<void>;
}

/** A line of a sale that takes stock: a retail product, or a service with a recipe. */
export interface StockLine {
  invoiceItemId: string;
  type: 'PRODUCT' | 'SERVICE';
  productId: string | null;
  serviceId: string | null;
  /** Units sold, or services done. */
  quantity: number;
}

/**
 * Inventory (Phase 6, ADR-019). Retail products are sold as PRODUCT lines at
 * their till price, and a sale takes its products, and the products its
 * services' recipes use, from the branch's stock in the sale's transaction.
 * Voids and refunds put stock back through the settlement participants.
 */
export interface InventoryCheckoutPort {
  /** Name and till price of active retail products, by id (422 UNKNOWN_PRODUCT otherwise). */
  quoteProducts(tx: Tx, productIds: readonly string[]): Promise<Map<string, Quote>>;
  /**
   * Takes the sale's stock at its branch, after its lines are written. 422
   * INSUFFICIENT_STOCK when a product is short and the business does not
   * allow negative stock (services' recipes are always taken).
   */
  stockOut(
    tx: Tx,
    sale: { invoiceId: string; branchId: string; businessDate: string; lines: StockLine[] },
  ): Promise<void>;
}

/**
 * Online booking (Phase 9). A deposit the client paid when booking online is
 * their money held by the business; the till uses it as an ONLINE_DEPOSIT
 * payment naming it. What is left of it is the deposit less those payments
 * (net of reversals) and refunds, so voids give it back by themselves. The
 * database checks the same at commit.
 */
export interface DepositPaymentPort {
  /**
   * Locks the deposit for a payment of `amount` on an invoice of `customerId`.
   * 422 when it is not this client's, not paid, or has less than `amount` left.
   */
  lockForUse(
    tx: Tx,
    input: { bookingDepositId: string | undefined; customerId: string | null; amount: string },
  ): Promise<void>;
}

/** Where the modules above sales plug into checkout. */
@Injectable()
export class SalesPorts {
  private packagePort: PackageCheckoutPort | null = null;
  private membershipPort: MembershipCheckoutPort | null = null;
  private loyaltyPort: LoyaltyPaymentPort | null = null;
  private inventoryPort: InventoryCheckoutPort | null = null;
  private depositPort: DepositPaymentPort | null = null;

  registerPackages(port: PackageCheckoutPort): void {
    this.packagePort = port;
  }

  registerMemberships(port: MembershipCheckoutPort): void {
    this.membershipPort = port;
  }

  registerLoyalty(port: LoyaltyPaymentPort): void {
    this.loyaltyPort = port;
  }

  registerInventory(port: InventoryCheckoutPort): void {
    this.inventoryPort = port;
  }

  registerDeposits(port: DepositPaymentPort): void {
    this.depositPort = port;
  }

  deposits(): DepositPaymentPort {
    if (!this.depositPort) throw unavailable('Online deposits');
    return this.depositPort;
  }

  /** Null when inventory is not loaded: sales then take no stock (services still sell). */
  get inventory(): InventoryCheckoutPort | null {
    return this.inventoryPort;
  }

  /** For PRODUCT lines, which need inventory. */
  products(): InventoryCheckoutPort {
    if (!this.inventoryPort) throw unavailable('Products');
    return this.inventoryPort;
  }

  get memberships(): MembershipCheckoutPort | null {
    return this.membershipPort;
  }

  packages(): PackageCheckoutPort {
    if (!this.packagePort) throw unavailable('Packages');
    return this.packagePort;
  }

  membershipSales(): MembershipCheckoutPort {
    if (!this.membershipPort) throw unavailable('Memberships');
    return this.membershipPort;
  }

  loyalty(): LoyaltyPaymentPort {
    if (!this.loyaltyPort) throw unavailable('Loyalty points');
    return this.loyaltyPort;
  }
}

const unavailable = (what: string) =>
  businessRule('NOT_AVAILABLE', `${what} cannot be sold or used here`);
