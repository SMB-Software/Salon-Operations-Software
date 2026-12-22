/**
 * The demo business at work (Phases 3–9), on top of what seed-demo.ts made:
 *
 * - Set-up: VAT, payment methods, loyalty programme, packages, membership
 *   plans, commission rules, payroll rules and salaries, products with
 *   service recipes, suppliers, expense categories, online booking and
 *   message settings.
 * - A day-by-day run over the appointment history: cash drawers opened and
 *   closed, stock received, moved and counted, expenses paid, packages,
 *   memberships and gift vouchers sold, and every completed appointment
 *   checked out (invoices with service charge and VAT, discounts, member
 *   discounts, package sessions, retail products, tips, split payments with
 *   cash, card, QR, vouchers, points and online deposits). Each checkout
 *   writes what the API's settlement participants would: commissions, the
 *   loyalty ledger, package usages and stock movements.
 * - A refund (credit note), a voided sale, an unpaid invoice and an
 *   appointment still waiting at the till today.
 * - Locked payroll runs for the previous months, with EPF/ETF and advances.
 * - Online bookings and deposits, the waitlist, client messages, segments
 *   and campaigns, and staff notices.
 *
 * Every row satisfies the database's own checks (totals that equal their
 * lines, ledgers that equal their balances, state machines), because they
 * run on this data too. Randomness comes from the caller's seeded generator.
 */
import {
  addDays,
  type AppointmentSource,
  type AppointmentStatus,
  BOOKING_REFERENCE_ALPHABET,
  commissionReversal,
  computeCommission,
  computePayslip,
  DEFAULT_EXPENSE_CATEGORIES,
  defaultTemplate,
  depositAmount,
  firstName,
  fromCents,
  type InvoiceItemType,
  isoWeekday,
  lineCost,
  matchCommissionRule,
  maxPointsPayment,
  type MessageChannel,
  type MessageEvent,
  membershipEndsOn,
  monthRange,
  type NotificationStatus,
  packageExpiresOn,
  type PaymentMethodType,
  pointsEarned,
  pointsToReverse,
  priceInvoice,
  renderTemplate,
  splitRefund,
  subtractMoney,
  sumMoney,
  type TemplateValues,
  toCents,
  toZonedParts,
  zonedTimeToUtc,
} from '@salon/shared';
import { Prisma } from '../src/generated/prisma/client.js';

type Tx = Prisma.TransactionClient;
type BranchCode = 'COL' | 'KDY';

// --- What seed-demo.ts hands over ---------------------------------------------------------

export interface DemoCustomerRow {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  locale: string | null;
  marketing: { sms: boolean; whatsapp: boolean; email: boolean };
  reminders: { sms: boolean; whatsapp: boolean; email: boolean };
  dateOfBirth: Date | null;
}

export interface DemoAppointment {
  id: string;
  branch: BranchCode;
  date: string;
  customerId: string | null;
  guestName: string | null;
  status: AppointmentStatus;
  source: AppointmentSource;
  hold: 'PENDING' | 'EXPIRED' | null;
  startsAt: Date;
  endsAt: Date;
  createdAt: Date;
  cancelledAt: Date | null;
  lines: {
    id: string;
    serviceKey: string;
    serviceId: string;
    employeeId: string;
    price: string;
    startsAt: Date;
    endsAt: Date;
  }[];
}

interface Person {
  id: string;
  name: string;
}

export interface OperationsContext {
  tenantId: string;
  today: string;
  timezone: string;
  /** First day of the appointment history. */
  firstDay: string;
  random: () => number;
  users: { owner: Person; receptionist: Person; kandyManager: Person; accountant: Person };
  branches: {
    code: BranchCode;
    id: string;
    name: string;
    phone: string;
    /** ISO weekday → [open, close] in minutes. */
    hours: Record<number, readonly [number, number]>;
    closedOn: string[];
  }[];
  categoryIds: Map<string, string>;
  services: {
    id: string;
    key: string;
    name: string;
    category: string;
    price: number;
    kandyPrice: number;
  }[];
  staff: {
    id: string;
    fullName: string;
    branch: BranchCode;
    jobTitle: string;
    skills: readonly string[];
    hiredOn: string;
  }[];
  customers: DemoCustomerRow[];
  appointments: DemoAppointment[];
}

// --- Catalogues --------------------------------------------------------------------------

const BUSINESS_NAME = 'Lotus Hair & Beauty';
const INVOICE_PREFIX = 'LHB';
const SERVICE_CHARGE_RATE = '10.0000';
const VAT = { name: 'VAT', rate: '18.0000' };
const DEPOSIT_RATE = '25.0000';
const OPENING_FLOAT = '10000.00';

const PAYMENT_METHODS: readonly { key: string; name: string; type: PaymentMethodType }[] = [
  { key: 'cash', name: 'Cash', type: 'CASH' },
  { key: 'card', name: 'Card', type: 'CARD' },
  { key: 'qr', name: 'QR payment', type: 'QR' },
  { key: 'transfer', name: 'Bank transfer', type: 'BANK_TRANSFER' },
  { key: 'voucher', name: 'Gift voucher', type: 'GIFT_VOUCHER' },
  { key: 'points', name: 'Loyalty points', type: 'LOYALTY_POINTS' },
  { key: 'deposit', name: 'Online deposit', type: 'ONLINE_DEPOSIT' },
];
type MethodKey = (typeof PAYMENT_METHODS)[number]['key'];

const LOYALTY = {
  name: 'Lotus Rewards',
  spendPerPoint: '100.00',
  pointValue: '1.00',
  minRedeemPoints: 200,
};

interface PackageDef {
  name: string;
  description: string;
  price: number;
  validityDays: number | null;
  services: readonly [key: string, sessions: number][];
  isActive?: boolean;
}
const PACKAGES: readonly PackageDef[] = [
  {
    name: 'Hair spa × 5',
    description: 'Five hair spa treatments for the price of four and a bit.',
    price: 27500,
    validityDays: 180,
    services: [['hair-spa', 5]],
  },
  {
    name: 'Glow facial course',
    description: 'Four brightening facials with eyebrow threading each visit.',
    price: 36000,
    validityDays: 120,
    services: [
      ['bright-facial', 4],
      ['threading', 4],
    ],
  },
  {
    name: 'Mani-pedi bundle',
    description: 'Three manicures and three pedicures.',
    price: 18000,
    validityDays: 90,
    services: [
      ['manicure', 3],
      ['pedicure', 3],
    ],
  },
  {
    name: 'Monsoon hair rescue (2025)',
    description: 'Last season’s offer, no longer sold.',
    price: 15000,
    validityDays: 60,
    services: [['hair-spa', 3]],
    isActive: false,
  },
];

const MEMBERSHIP_PLANS = [
  {
    key: 'silver',
    name: 'Lotus Silver',
    description: '10% off every service for six months.',
    price: 12000,
    months: 6,
    rate: '10.0000',
  },
  {
    key: 'gold',
    name: 'Lotus Gold',
    description: '15% off every service for a year, and priority booking.',
    price: 30000,
    months: 12,
    rate: '15.0000',
  },
] as const;

interface ProductDef {
  key: string;
  name: string;
  category: string;
  sku: string;
  barcode?: string;
  unit: string;
  retailPrice?: number;
  cost: number;
  consumable?: boolean;
  retail?: boolean;
  trackBatches?: boolean;
  reorder?: number;
  /** Opening stock per branch, and the batch it opens with (tracked products). */
  opening: { COL: number; KDY: number };
  openingBatch?: { number: string; expiresInDays: number };
  /** Services that sell it at the till: products clients of these services buy. */
  soldWith?: readonly string[];
}

const PRODUCT_CATEGORIES = ['Hair care', 'Colour', 'Nail care', 'Skin care', 'Salon supplies'];

const PRODUCTS: readonly ProductDef[] = [
  // Retail.
  {
    key: 'argan-shampoo',
    name: 'Argan oil shampoo 250 ml',
    category: 'Hair care',
    sku: 'HC-ARG-SH250',
    barcode: '4796001200014',
    unit: 'pcs',
    retailPrice: 2800,
    cost: 1650,
    reorder: 6,
    opening: { COL: 24, KDY: 12 },
    soldWith: ['ladies-cut', 'gents-cut', 'blow-dry', 'hair-spa'],
  },
  {
    key: 'argan-conditioner',
    name: 'Argan oil conditioner 250 ml',
    category: 'Hair care',
    sku: 'HC-ARG-CO250',
    barcode: '4796001200021',
    unit: 'pcs',
    retailPrice: 2900,
    cost: 1700,
    reorder: 6,
    opening: { COL: 18, KDY: 10 },
    soldWith: ['ladies-cut', 'hair-spa', 'global-colour'],
  },
  {
    key: 'keratin-mask',
    name: 'Keratin repair mask 200 ml',
    category: 'Hair care',
    sku: 'HC-KER-MS200',
    barcode: '4796001200038',
    unit: 'pcs',
    retailPrice: 4200,
    cost: 2400,
    reorder: 4,
    opening: { COL: 12, KDY: 5 },
    soldWith: ['hair-spa', 'global-colour', 'highlights', 'root-touch'],
  },
  {
    key: 'heat-protect',
    name: 'Heat protect spray 150 ml',
    category: 'Hair care',
    sku: 'HC-HTP-SP150',
    unit: 'pcs',
    retailPrice: 2500,
    cost: 1300,
    reorder: 4,
    opening: { COL: 14, KDY: 6 },
    soldWith: ['blow-dry', 'ladies-cut'],
  },
  {
    key: 'cuticle-oil',
    name: 'Cuticle oil 15 ml',
    category: 'Nail care',
    sku: 'NC-CUT-OI15',
    unit: 'pcs',
    retailPrice: 1500,
    cost: 700,
    reorder: 5,
    opening: { COL: 16, KDY: 8 },
    soldWith: ['manicure', 'pedicure', 'gel-polish'],
  },
  {
    key: 'vitamin-c-serum',
    name: 'Vitamin C serum 30 ml',
    category: 'Skin care',
    sku: 'SC-VTC-SE30',
    unit: 'pcs',
    retailPrice: 6500,
    cost: 3800,
    reorder: 3,
    trackBatches: true,
    opening: { COL: 6, KDY: 3 },
    openingBatch: { number: 'VC-2609', expiresInDays: 25 },
    soldWith: ['facial', 'bright-facial'],
  },
  {
    key: 'sunscreen',
    name: 'Sunscreen SPF 50 50 ml',
    category: 'Skin care',
    sku: 'SC-SPF-50ML',
    unit: 'pcs',
    retailPrice: 3800,
    cost: 2100,
    reorder: 4,
    trackBatches: true,
    opening: { COL: 10, KDY: 5 },
    openingBatch: { number: 'SPF-2605', expiresInDays: 150 },
    soldWith: ['facial', 'bright-facial', 'threading'],
  },
  // Back bar: used up by services.
  {
    key: 'salon-shampoo',
    name: 'Salon shampoo (5 L)',
    category: 'Salon supplies',
    sku: 'SS-SHAMPOO-5L',
    unit: 'ml',
    cost: 0.95,
    consumable: true,
    retail: false,
    reorder: 3000,
    opening: { COL: 12000, KDY: 6000 },
  },
  {
    key: 'colour-tube',
    name: 'Permanent hair colour tube 60 ml',
    category: 'Colour',
    sku: 'CL-PERM-60',
    unit: 'pcs',
    cost: 1450,
    consumable: true,
    retail: false,
    trackBatches: true,
    reorder: 10,
    opening: { COL: 50, KDY: 30 },
    openingBatch: { number: 'LOT-C2604', expiresInDays: 60 },
  },
  {
    key: 'developer',
    name: 'Cream developer 6% (1 L)',
    category: 'Colour',
    sku: 'CL-DEV-6-1L',
    unit: 'ml',
    cost: 1.4,
    consumable: true,
    retail: false,
    reorder: 1500,
    opening: { COL: 5000, KDY: 3000 },
  },
  {
    key: 'cleanser',
    name: 'Professional facial cleanser (500 ml)',
    category: 'Skin care',
    sku: 'SC-PRO-CL500',
    unit: 'ml',
    cost: 4.5,
    consumable: true,
    retail: false,
    reorder: 500,
    opening: { COL: 2000, KDY: 1500 },
  },
  {
    key: 'towels',
    name: 'Disposable towels',
    category: 'Salon supplies',
    sku: 'SS-TOWEL-DSP',
    unit: 'pcs',
    cost: 18,
    consumable: true,
    retail: false,
    reorder: 150,
    opening: { COL: 600, KDY: 300 },
  },
  {
    key: 'massage-oil',
    name: 'Massage oil (1 L)',
    category: 'Salon supplies',
    sku: 'SS-MSG-OIL1L',
    unit: 'ml',
    cost: 2.2,
    consumable: true,
    retail: false,
    reorder: 800,
    opening: { COL: 3000, KDY: 2000 },
  },
  {
    key: 'gel-top-coat',
    name: 'Gel top coat (15 ml)',
    category: 'Nail care',
    sku: 'NC-GEL-TOP15',
    unit: 'ml',
    cost: 120,
    consumable: true,
    retail: false,
    reorder: 30,
    opening: { COL: 120, KDY: 45 },
  },
  {
    key: 'lash-set',
    name: 'False lash set',
    category: 'Salon supplies',
    sku: 'SS-LASH-SET',
    unit: 'pcs',
    cost: 650,
    consumable: true,
    retail: false,
    reorder: 5,
    opening: { COL: 30, KDY: 0 },
  },
];

/** Service → products used each time (in the product's unit). */
const RECIPES: Record<string, readonly [product: string, quantity: string][]> = {
  'ladies-cut': [['salon-shampoo', '25']],
  'gents-cut': [['salon-shampoo', '15']],
  'hair-spa': [
    ['salon-shampoo', '30'],
    ['towels', '1'],
  ],
  'root-touch': [
    ['colour-tube', '1'],
    ['developer', '60'],
  ],
  'global-colour': [
    ['colour-tube', '2'],
    ['developer', '120'],
    ['salon-shampoo', '30'],
  ],
  highlights: [
    ['colour-tube', '2'],
    ['developer', '120'],
  ],
  facial: [
    ['cleanser', '15'],
    ['towels', '2'],
  ],
  'bright-facial': [
    ['cleanser', '15'],
    ['towels', '2'],
  ],
  pedicure: [
    ['towels', '2'],
    ['massage-oil', '10'],
  ],
  massage: [
    ['massage-oil', '20'],
    ['towels', '1'],
  ],
  'gel-polish': [['gel-top-coat', '1']],
  bridal: [['lash-set', '1']],
  'party-makeup': [['lash-set', '1']],
};

const SUPPLIERS = [
  {
    key: 'ceylon',
    name: 'Ceylon Beauty Distributors (Pvt) Ltd',
    contactName: 'Chaminda Perera',
    phone: '+94112556677',
    email: 'orders@ceylonbeauty.example.com',
    address: '118 Baseline Road, Colombo 09',
    taxNumber: 'VAT 114455667-7000',
    notes: 'Hair care and colour. Delivers Tuesdays and Fridays; 30 days credit.',
  },
  {
    key: 'island-spa',
    name: 'Island Spa Supplies',
    contactName: 'Fathima Rizvi',
    phone: '+94114998877',
    email: 'sales@islandspa.example.com',
    address: '27 Galle Road, Dehiwala',
    notes: 'Skin care, towels and oils. Minimum order LKR 15,000.',
  },
  {
    key: 'nailpro',
    name: 'NailPro Lanka',
    contactName: 'Dushan Silva',
    phone: '+94771234567',
    email: 'hello@nailpro.example.com',
    address: '5/2 Kandy Road, Kadawatha',
  },
  {
    key: 'old-town',
    name: 'Old Town Traders',
    contactName: 'K. Rajendran',
    phone: '+94812234455',
    notes: 'Stopped supplying in 2025.',
    isActive: false,
  },
] as const;
type SupplierKey = (typeof SUPPLIERS)[number]['key'];

const SALARIES: Record<
  string,
  { basic: number; allowances: readonly [string, number, boolean][]; welfare?: number }
> = {
  'Kumari Silva': {
    basic: 95000,
    allowances: [
      ['Cost of living allowance', 7500, true],
      ['Travel allowance', 6000, false],
    ],
    welfare: 500,
  },
  'Nuwan Rathnayake': {
    basic: 70000,
    allowances: [
      ['Cost of living allowance', 7500, true],
      ['Travel allowance', 4000, false],
    ],
    welfare: 500,
  },
  'Ishara Wickramasinghe': {
    basic: 58000,
    allowances: [['Cost of living allowance', 7500, true]],
    welfare: 500,
  },
  'Tharushi Bandara': {
    basic: 75000,
    allowances: [
      ['Cost of living allowance', 7500, true],
      ['Travel allowance', 5000, false],
    ],
    welfare: 500,
  },
  'Chamari Herath': {
    basic: 65000,
    allowances: [
      ['Cost of living allowance', 7500, true],
      ['Travel allowance', 3000, false],
    ],
  },
  'Dinithi Gunawardena': {
    basic: 55000,
    allowances: [['Cost of living allowance', 7500, true]],
  },
};

const PROVIDERS: Record<MessageChannel, string> = {
  SMS: 'notifylk',
  WHATSAPP: 'whatsapp-cloud',
  EMAIL: 'email',
};

// --- Helpers -----------------------------------------------------------------------------

const money = (n: number): string => n.toFixed(2);
const dateColumn = (date: string) => new Date(`${date}T00:00:00Z`);
const isPositive = (amount: string) => toCents(amount) > 0n;
const minMoney = (a: string, b: string) => (toCents(a) <= toCents(b) ? a : b);
const monthOf = (date: string) => date.slice(0, 7);
/** "12.5" → 12500n (thousandths, the stock ledger's precision). */
const milli = (quantity: string | number): bigint => {
  const [whole = '0', fraction = ''] = String(quantity).split('.');
  return BigInt(whole + fraction.padEnd(3, '0').slice(0, 3));
};
const fromMilli = (m: bigint): string => {
  const negative = m < 0n;
  const abs = negative ? -m : m;
  return `${negative ? '-' : ''}${abs / 1000n}.${(abs % 1000n).toString().padStart(3, '0')}`;
};

interface PricedItem {
  id: string;
  type: InvoiceItemType;
  description: string;
  serviceId: string | null;
  employeeId: string | null;
  quantity: string;
  netAmount: string;
  serviceChargeAmount: string;
  taxAmount: string;
  lineTotal: string;
}

interface InvoiceRecord {
  id: string;
  number: string;
  branchId: string;
  businessDate: string;
  customerId: string | null;
  total: string;
  items: PricedItem[];
  /** The COMMISSION entry each line earned. */
  commissionByItem: Map<string, { id: string; amount: string; baseAmount: string }>;
  earned: { id: string; points: number; baseAmount: string } | null;
}

interface HeldPackage {
  id: string;
  name: string;
  purchasedOn: string;
  expiresOn: string | null;
  status: 'ACTIVE' | 'CANCELLED';
  items: { id: string; serviceId: string; serviceName: string; quantity: number; used: number }[];
}

interface HeldVoucher {
  id: string;
  code: string;
  balance: string;
  soldOn: string;
  redeemer: string | null;
}

interface HeldDeposit {
  id: string;
  amount: string;
  usable: boolean;
}

interface LineSpec {
  type: InvoiceItemType;
  description: string;
  unitPrice: string;
  quantity?: string;
  serviceId?: string | null;
  serviceKey?: string | null;
  productKey?: string | null;
  appointmentLineId?: string | null;
  employeeId?: string | null;
  /** A package session paid by this price-0 line. */
  redeems?: { pkg: HeldPackage; item: HeldPackage['items'][number] } | null;
  /** What the line sells, created when the invoice is paid. */
  sells?:
    | { kind: 'package'; def: PackageDef; packageId: string }
    | { kind: 'membership'; plan: (typeof MEMBERSHIP_PLANS)[number]; planId: string }
    | { kind: 'voucher'; recipientName: string | null; redeemer: string | null };
}

interface PaymentSpec {
  method: MethodKey;
  amount: string;
  reference?: string | null;
  voucher?: HeldVoucher;
  deposit?: HeldDeposit;
  points?: number;
}

// =============================================================================

export async function seedOperations(tx: Tx, ctx: OperationsContext) {
  const { tenantId, today, timezone: TZ, random } = ctx;
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
  const chance = (p: number) => random() < p;
  const between = (lo: number, hi: number) => lo + Math.floor(random() * (hi - lo + 1));
  const at = (date: string, minute: number) => zonedTimeToUtc(date, minute, TZ);
  const now = new Date();
  const nowMinute = toZonedParts(now, TZ).minute;
  /** An instant, never later than now (history can't lie in the future). */
  const past = (instant: Date) => new Date(Math.min(instant.getTime(), now.getTime() - 60_000));
  const randomCode = (length: number) =>
    Array.from(
      { length },
      () => BOOKING_REFERENCE_ALPHABET[Math.floor(random() * BOOKING_REFERENCE_ALPHABET.length)],
    ).join('');

  const branch = new Map(ctx.branches.map((b) => [b.code, b]));
  const serviceByKey = new Map(ctx.services.map((s) => [s.key, s]));
  const serviceById = new Map(ctx.services.map((s) => [s.id, s]));
  const staffById = new Map(ctx.staff.map((s) => [s.id, s]));
  const customerById = new Map(ctx.customers.map((c) => [c.id, c]));
  const cashierAt = (code: BranchCode): Person =>
    code === 'COL' ? ctx.users.receptionist : ctx.users.kandyManager;
  const isOpen = (code: BranchCode, date: string) =>
    !!branch.get(code)!.hours[isoWeekday(date)] && !branch.get(code)!.closedOn.includes(date);

  const counts = {
    invoices: 0,
    payments: 0,
    drawerSessions: 0,
    products: PRODUCTS.length,
    stockMovements: 0,
    purchaseOrders: 0,
    commissions: 0,
    payrollRuns: 0,
    expenses: 0,
    packagesSold: 0,
    membershipsSold: 0,
    giftVouchers: 0,
    onlineBookings: 0,
    waitlist: 0,
    notifications: 0,
    campaigns: 0,
  };

  // Gap-free numbers per branch and document type, written at the end.
  const sequences = new Map<string, number>();
  const nextNumber = (
    branchId: string,
    type: Prisma.DocumentSequenceCreateManyInput['documentType'],
  ) => {
    const key = `${branchId}|${type}`;
    const n = (sequences.get(key) ?? 0) + 1;
    sequences.set(key, n);
    return n;
  };
  const formatNumber = (prefix: string, code: string, n: number) =>
    `${prefix}-${code}-${String(n).padStart(6, '0')}`;

  // ---------------------------------------------------------------------------
  // 1. Sales set-up
  // ---------------------------------------------------------------------------

  const vat = await tx.taxRate.create({
    data: { tenantId, name: VAT.name, rate: VAT.rate, sortOrder: 0 },
  });
  await tx.taxRate.create({
    // Kept for history; switched off when SSCL moved into prices.
    data: { tenantId, name: 'SSCL', rate: '2.5000', isActive: false, sortOrder: 1 },
  });
  const methods = new Map<MethodKey, { id: string; name: string; type: PaymentMethodType }>();
  for (const [i, m] of PAYMENT_METHODS.entries()) {
    const row = await tx.paymentMethod.create({
      data: { tenantId, name: m.name, type: m.type, sortOrder: i },
    });
    methods.set(m.key, { id: row.id, name: m.name, type: m.type });
  }
  await tx.loyaltyProgram.create({
    data: {
      tenantId,
      name: LOYALTY.name,
      isEnabled: true,
      spendPerPoint: LOYALTY.spendPerPoint,
      pointValue: LOYALTY.pointValue,
      minRedeemPoints: LOYALTY.minRedeemPoints,
    },
  });

  const packageIds = new Map<string, string>();
  for (const [i, p] of PACKAGES.entries()) {
    const row = await tx.servicePackage.create({
      data: {
        tenantId,
        name: p.name,
        description: p.description,
        price: money(p.price),
        validityDays: p.validityDays,
        isActive: p.isActive ?? true,
        sortOrder: i,
        createdById: ctx.users.owner.id,
      },
    });
    packageIds.set(p.name, row.id);
    await tx.packageService.createMany({
      data: p.services.map(([key, quantity], sortOrder) => ({
        tenantId,
        packageId: row.id,
        serviceId: serviceByKey.get(key)!.id,
        quantity,
        sortOrder,
      })),
    });
  }
  const planIds = new Map<string, string>();
  for (const [i, plan] of MEMBERSHIP_PLANS.entries()) {
    const row = await tx.membershipPlan.create({
      data: {
        tenantId,
        name: plan.name,
        description: plan.description,
        price: money(plan.price),
        durationMonths: plan.months,
        discountRate: plan.rate,
        sortOrder: i,
      },
    });
    planIds.set(plan.key, row.id);
  }

  // ---------------------------------------------------------------------------
  // 2. Commission rules, payroll rules, salaries
  // ---------------------------------------------------------------------------

  const kumari = ctx.staff.find((s) => s.fullName.startsWith('Kumari'))!;
  const nuwan = ctx.staff.find((s) => s.fullName.startsWith('Nuwan'))!;
  const ishara = ctx.staff.find((s) => s.fullName.startsWith('Ishara'))!;
  const tharushi = ctx.staff.find((s) => s.fullName.startsWith('Tharushi'))!;

  interface RuleRow {
    id: string;
    name: string;
    itemType: 'SERVICE' | 'CUSTOM' | 'PRODUCT';
    employeeId: string | null;
    serviceId: string | null;
    categoryId: string | null;
    calcType: 'PERCENT' | 'FIXED';
    rate: string | null;
    fixedAmount: string | null;
    tiers: { fromAmount: string; rate: string }[];
  }
  const rules: RuleRow[] = [];
  const ruleDefs: (Omit<RuleRow, 'id'> & { isActive?: boolean })[] = [
    {
      name: 'Standard service commission',
      itemType: 'SERVICE',
      employeeId: null,
      serviceId: null,
      categoryId: null,
      calcType: 'PERCENT',
      rate: '10.0000',
      fixedAmount: null,
      tiers: [],
    },
    {
      name: 'Colour services',
      itemType: 'SERVICE',
      employeeId: null,
      serviceId: null,
      categoryId: ctx.categoryIds.get('Colour')!,
      calcType: 'PERCENT',
      rate: '12.0000',
      fixedAmount: null,
      tiers: [],
    },
    {
      name: 'Bridal makeup (per bride)',
      itemType: 'SERVICE',
      employeeId: null,
      serviceId: serviceByKey.get('bridal')!.id,
      categoryId: null,
      calcType: 'FIXED',
      rate: null,
      fixedAmount: '5000.00',
      tiers: [],
    },
    {
      name: 'Kumari: senior stylist ladder',
      itemType: 'SERVICE',
      employeeId: kumari.id,
      serviceId: null,
      categoryId: null,
      calcType: 'PERCENT',
      rate: '12.0000',
      fixedAmount: null,
      tiers: [
        { fromAmount: '150000.00', rate: '15.0000' },
        { fromAmount: '300000.00', rate: '18.0000' },
      ],
    },
    {
      name: 'Retail sales',
      itemType: 'PRODUCT',
      employeeId: null,
      serviceId: null,
      categoryId: null,
      calcType: 'PERCENT',
      rate: '5.0000',
      fixedAmount: null,
      tiers: [],
    },
    {
      name: 'Standard service commission (2025)',
      itemType: 'SERVICE',
      employeeId: null,
      serviceId: null,
      categoryId: null,
      calcType: 'PERCENT',
      rate: '8.0000',
      fixedAmount: null,
      tiers: [],
      isActive: false,
    },
  ];
  for (const def of ruleDefs) {
    const { tiers, isActive, ...data } = def;
    const row = await tx.commissionRule.create({
      data: { tenantId, ...data, isActive: isActive ?? true, createdById: ctx.users.owner.id },
    });
    if (tiers.length) {
      await tx.commissionRuleTier.createMany({
        data: tiers.map((t) => ({ tenantId, ruleId: row.id, ...t })),
      });
    }
    if (isActive !== false) rules.push({ id: row.id, ...data, tiers });
  }

  const contributionDefs = [
    { name: 'EPF (employee 8%)', kind: 'EMPLOYEE_DEDUCTION', rate: '8.0000' },
    { name: 'EPF (employer 12%)', kind: 'EMPLOYER_CONTRIBUTION', rate: '12.0000' },
    { name: 'ETF (3%)', kind: 'EMPLOYER_CONTRIBUTION', rate: '3.0000' },
  ] as const;
  const contributions: {
    id: string;
    name: string;
    kind: 'EMPLOYEE_DEDUCTION' | 'EMPLOYER_CONTRIBUTION';
    rate: string;
    includesCommission: boolean;
  }[] = [];
  for (const [i, c] of contributionDefs.entries()) {
    const row = await tx.payrollContributionRule.create({
      data: { tenantId, ...c, includesCommission: false, sortOrder: i },
    });
    contributions.push({ id: row.id, ...c, includesCommission: false });
  }

  const structures = new Map<
    string,
    {
      basic: string;
      items: { type: 'EARNING' | 'DEDUCTION'; name: string; amount: string; statutory: boolean }[];
    }
  >();
  for (const person of ctx.staff) {
    const salary = SALARIES[person.fullName]!;
    const items = [
      ...salary.allowances.map(([name, amount, statutory]) => ({
        type: 'EARNING' as const,
        name,
        amount: money(amount),
        statutory,
      })),
      ...(salary.welfare
        ? [
            {
              type: 'DEDUCTION' as const,
              name: 'Staff welfare fund',
              amount: money(salary.welfare),
              statutory: false,
            },
          ]
        : []),
    ];
    // The salary before this year's raise, and the current one.
    const previous = await tx.salaryStructure.create({
      data: {
        tenantId,
        employeeId: person.id,
        effectiveFrom: dateColumn(person.hiredOn),
        basicSalary: money(salary.basic - 5000),
        notes: 'Starting salary',
        createdById: ctx.users.owner.id,
      },
    });
    await tx.salaryStructureItem.createMany({
      data: items.map((item, sortOrder) => ({
        tenantId,
        structureId: previous.id,
        ...item,
        sortOrder,
      })),
    });
    const raise = addDays(ctx.firstDay, -120);
    if (raise > person.hiredOn) {
      const current = await tx.salaryStructure.create({
        data: {
          tenantId,
          employeeId: person.id,
          effectiveFrom: dateColumn(raise),
          basicSalary: money(salary.basic),
          notes: 'Annual increment',
          createdById: ctx.users.owner.id,
        },
      });
      await tx.salaryStructureItem.createMany({
        data: items.map((item, sortOrder) => ({
          tenantId,
          structureId: current.id,
          ...item,
          sortOrder,
        })),
      });
    }
    structures.set(person.id, {
      basic: money(raise > person.hiredOn ? salary.basic : salary.basic - 5000),
      items,
    });
  }

  // Advances: one being recovered in installments, one new, one called off.
  const advances: {
    id: string;
    employeeId: string;
    amount: string;
    issuedOn: string;
    installment: string | null;
    recovered: string;
  }[] = [];
  for (const a of [
    {
      employee: nuwan,
      amount: '30000.00',
      issuedOn: addDays(ctx.firstDay, 2),
      installment: '10000.00',
      reason: 'Medical bills',
    },
    {
      employee: ishara,
      amount: '15000.00',
      issuedOn: addDays(today, -5),
      installment: null,
      reason: 'School fees',
    },
  ]) {
    const row = await tx.employeeAdvance.create({
      data: {
        tenantId,
        employeeId: a.employee.id,
        amount: a.amount,
        issuedOn: dateColumn(a.issuedOn),
        reason: a.reason,
        installmentAmount: a.installment,
        createdById: ctx.users.owner.id,
        createdByName: ctx.users.owner.name,
        createdAt: at(a.issuedOn, 660),
      },
    });
    advances.push({
      id: row.id,
      employeeId: a.employee.id,
      amount: a.amount,
      issuedOn: a.issuedOn,
      installment: a.installment,
      recovered: '0.00',
    });
  }
  await tx.employeeAdvance.create({
    data: {
      tenantId,
      employeeId: tharushi.id,
      amount: '10000.00',
      issuedOn: dateColumn(addDays(today, -20)),
      reason: 'Travel to a bridal fair',
      status: 'CANCELLED',
      cancelledAt: at(addDays(today, -19), 600),
      createdById: ctx.users.owner.id,
      createdByName: ctx.users.owner.name,
    },
  });

  // ---------------------------------------------------------------------------
  // 3. Products, recipes, suppliers, stock ledger
  // ---------------------------------------------------------------------------

  await tx.inventorySetting.create({
    data: { tenantId, allowNegativeStock: false, updatedById: ctx.users.owner.id },
  });
  const productCategoryIds = new Map<string, string>();
  for (const [i, name] of PRODUCT_CATEGORIES.entries()) {
    const row = await tx.productCategory.create({ data: { tenantId, name, sortOrder: i } });
    productCategoryIds.set(name, row.id);
  }
  const products = new Map<
    string,
    ProductDef & { id: string; costNow: string; batches: Map<string, string> }
  >();
  for (const p of PRODUCTS) {
    const isRetail = p.retail ?? true;
    const row = await tx.product.create({
      data: {
        tenantId,
        categoryId: productCategoryIds.get(p.category)!,
        name: p.name,
        sku: p.sku,
        barcode: p.barcode ?? null,
        unit: p.unit,
        isRetail,
        isConsumable: p.consumable ?? false,
        retailPrice: isRetail && p.retailPrice ? money(p.retailPrice) : null,
        costPrice: money(p.cost),
        trackBatches: p.trackBatches ?? false,
        reorderLevel: p.reorder !== undefined ? String(p.reorder) : null,
        createdById: ctx.users.owner.id,
      },
    });
    products.set(p.key, { ...p, id: row.id, costNow: money(p.cost), batches: new Map() });
  }
  // A product no longer sold, kept for its history.
  await tx.product.create({
    data: {
      tenantId,
      categoryId: productCategoryIds.get('Hair care')!,
      name: 'Hibiscus hair oil 100 ml',
      sku: 'HC-HIB-OI100',
      unit: 'pcs',
      isRetail: true,
      retailPrice: '1200.00',
      costPrice: '550.00',
      isActive: false,
      createdById: ctx.users.owner.id,
    },
  });
  counts.products += 1;
  for (const [serviceKey, items] of Object.entries(RECIPES)) {
    await tx.serviceRecipeItem.createMany({
      data: items.map(([productKey, quantity], sortOrder) => ({
        tenantId,
        serviceId: serviceByKey.get(serviceKey)!.id,
        productId: products.get(productKey)!.id,
        quantity,
        sortOrder,
      })),
    });
  }

  const supplierIds = new Map<SupplierKey, string>();
  for (const s of SUPPLIERS) {
    const { key, ...data } = s;
    const row = await tx.supplier.create({ data: { tenantId, ...data } });
    supplierIds.set(key, row.id);
  }

  // The ledger, kept in step with stock_balances and per-batch stock (FEFO).
  const onHand = new Map<string, bigint>(); // `${branchId}|${productId}`
  const batchStock = new Map<string, { id: string; expiresOn: string; qty: bigint }[]>();
  const stockKey = (branchId: string, productId: string) => `${branchId}|${productId}`;

  const batchExpiry = new Map<string, string>();
  async function batchFor(productKey: string, number: string, expiresOn: string): Promise<string> {
    const product = products.get(productKey)!;
    let id = product.batches.get(number);
    if (!id) {
      const row = await tx.productBatch.create({
        data: {
          tenantId,
          productId: product.id,
          batchNumber: number,
          expiresOn: dateColumn(expiresOn),
        },
      });
      id = row.id;
      product.batches.set(number, id);
      batchExpiry.set(id, expiresOn);
    }
    return id;
  }

  interface MoveRefs {
    goodsReceiptId?: string;
    adjustmentId?: string;
    transferId?: string;
    invoiceId?: string;
    invoiceItemId?: string;
    note?: string | null;
    unitCost?: string | null;
  }
  async function moveOne(
    branchId: string,
    productKey: string,
    qty: bigint,
    type: Prisma.StockMovementCreateManyInput['type'],
    date: string,
    when: Date,
    actor: Person,
    refs: MoveRefs,
    batchId: string | null,
  ) {
    const product = products.get(productKey)!;
    const key = stockKey(branchId, product.id);
    onHand.set(key, (onHand.get(key) ?? 0n) + qty);
    if (batchId) {
      const list = batchStock.get(key) ?? [];
      let entry = list.find((b) => b.id === batchId);
      if (!entry)
        list.push((entry = { id: batchId, expiresOn: batchExpiry.get(batchId)!, qty: 0n }));
      entry.qty += qty;
      batchStock.set(key, list);
    }
    await tx.stockBalance.upsert({
      where: { tenantId_branchId_productId: { tenantId, branchId, productId: product.id } },
      create: { tenantId, branchId, productId: product.id, quantity: fromMilli(qty) },
      update: { quantity: { increment: fromMilli(qty) } },
    });
    await tx.stockMovement.create({
      data: {
        tenantId,
        branchId,
        productId: product.id,
        batchId,
        type,
        quantity: fromMilli(qty),
        unitCost: refs.unitCost ?? product.costNow,
        goodsReceiptId: refs.goodsReceiptId ?? null,
        adjustmentId: refs.adjustmentId ?? null,
        transferId: refs.transferId ?? null,
        invoiceId: refs.invoiceId ?? null,
        invoiceItemId: refs.invoiceItemId ?? null,
        note: refs.note ?? null,
        businessDate: dateColumn(date),
        actorUserId: actor.id,
        actorName: actor.name,
        createdAt: when,
      },
    });
    counts.stockMovements += 1;
  }
  /** A stock change; outgoing tracked stock is taken first-expiry-first across batches. */
  async function move(
    branchId: string,
    productKey: string,
    qty: bigint,
    type: Prisma.StockMovementCreateManyInput['type'],
    date: string,
    when: Date,
    actor: Person,
    refs: MoveRefs = {},
    batchId: string | null = null,
  ) {
    const product = products.get(productKey)!;
    if (!product.trackBatches || qty > 0n || batchId) {
      await moveOne(branchId, productKey, qty, type, date, when, actor, refs, batchId);
      return;
    }
    let left = -qty;
    const list = [...(batchStock.get(stockKey(branchId, product.id)) ?? [])]
      .filter((b) => b.qty > 0n)
      .sort((a, b) => a.expiresOn.localeCompare(b.expiresOn));
    for (const b of list) {
      if (left === 0n) break;
      const take = b.qty < left ? b.qty : left;
      await moveOne(branchId, productKey, -take, type, date, when, actor, refs, b.id);
      left -= take;
    }
    if (left > 0n) await moveOne(branchId, productKey, -left, type, date, when, actor, refs, null);
  }
  const held = (branchId: string, productKey: string) =>
    onHand.get(stockKey(branchId, products.get(productKey)!.id)) ?? 0n;

  // Things that happen on a given day (stock documents, a package stopped), run in the daily loop.
  const dayEvents = new Map<string, (() => Promise<void>)[]>();
  const onDay = (date: string, run: () => Promise<void>) => {
    if (date < ctx.firstDay || date > today) return;
    dayEvents.set(date, [...(dayEvents.get(date) ?? []), run]);
  };

  // Opening count, the morning the history starts.
  for (const b of ctx.branches) {
    onDay(ctx.firstDay, async () => {
      const actor = b.code === 'COL' ? ctx.users.owner : ctx.users.kandyManager;
      const n = nextNumber(b.id, 'STOCK_ADJUSTMENT');
      const when = at(ctx.firstDay, 500);
      const adjustment = await tx.stockAdjustment.create({
        data: {
          tenantId,
          branchId: b.id,
          sequenceNumber: n,
          number: formatNumber('ADJ', b.code, n),
          reason: 'OPENING',
          note: 'Opening stock count when inventory went live',
          businessDate: dateColumn(ctx.firstDay),
          createdById: actor.id,
          createdByName: actor.name,
          createdAt: when,
        },
      });
      for (const p of PRODUCTS) {
        const qty = milli(p.opening[b.code]);
        if (!qty) continue;
        const batchId = p.openingBatch
          ? await batchFor(
              p.key,
              p.openingBatch.number,
              addDays(today, p.openingBatch.expiresInDays),
            )
          : null;
        await move(
          b.id,
          p.key,
          qty,
          'ADJUSTMENT',
          ctx.firstDay,
          when,
          actor,
          {
            adjustmentId: adjustment.id,
          },
          batchId,
        );
      }
    });
  }

  interface PoLine {
    product: string;
    quantity: number;
    unitCost: number;
    receive?: number[];
    batch?: { number: string; expiresInDays: number };
  }
  /**
   * A purchase order and its deliveries. Lines are written while it is a
   * draft, then it is sent and filled in, as the database allows.
   */
  function purchaseOrder(o: {
    branch: BranchCode;
    supplier: SupplierKey;
    createdOn: string;
    orderedOn: string | null;
    expectedOn?: string;
    deliveries: { on: string; reference: string }[];
    lines: PoLine[];
    notes?: string;
    cancel?: { on: string; reason: string };
  }) {
    const b = branch.get(o.branch)!;
    const actor = o.branch === 'COL' ? ctx.users.owner : ctx.users.kandyManager;
    let order: { id: string; number: string; items: Map<string, string> } | null = null;
    const received = new Map<string, number>();
    onDay(o.createdOn, async () => {
      const n = nextNumber(b.id, 'PURCHASE_ORDER');
      const total = sumMoney(o.lines.map((l) => lineCost(String(l.quantity), money(l.unitCost))));
      const row = await tx.purchaseOrder.create({
        data: {
          tenantId,
          branchId: b.id,
          supplierId: supplierIds.get(o.supplier)!,
          sequenceNumber: n,
          number: formatNumber('PO', b.code, n),
          expectedOn: o.expectedOn ? dateColumn(o.expectedOn) : null,
          notes: o.notes ?? null,
          total,
          createdById: actor.id,
          createdByName: actor.name,
          createdAt: at(o.createdOn, 600),
        },
      });
      const items = new Map<string, string>();
      for (const [sortOrder, l] of o.lines.entries()) {
        const item = await tx.purchaseOrderItem.create({
          data: {
            tenantId,
            purchaseOrderId: row.id,
            productId: products.get(l.product)!.id,
            sortOrder,
            quantity: String(l.quantity),
            unitCost: money(l.unitCost),
            lineTotal: lineCost(String(l.quantity), money(l.unitCost)),
          },
        });
        items.set(l.product, item.id);
      }
      order = { id: row.id, number: row.number, items };
      counts.purchaseOrders += 1;
    });
    if (o.orderedOn) {
      onDay(o.orderedOn, async () => {
        await tx.purchaseOrder.update({
          where: { id: order!.id },
          data: { status: 'ORDERED', orderedAt: at(o.orderedOn!, 630), orderedById: actor.id },
        });
      });
    }
    for (const [d, delivery] of o.deliveries.entries()) {
      onDay(delivery.on, async () => {
        const n = nextNumber(b.id, 'GOODS_RECEIPT');
        const lines = o.lines.filter((l) => (l.receive?.[d] ?? (d === 0 ? l.quantity : 0)) > 0);
        const qtyOf = (l: PoLine) => l.receive?.[d] ?? (d === 0 ? l.quantity : 0);
        const when = at(delivery.on, 690);
        const receipt = await tx.goodsReceipt.create({
          data: {
            tenantId,
            branchId: b.id,
            sequenceNumber: n,
            number: formatNumber('GRN', b.code, n),
            purchaseOrderId: order!.id,
            supplierId: supplierIds.get(o.supplier)!,
            supplierReference: delivery.reference,
            receivedOn: dateColumn(delivery.on),
            total: sumMoney(lines.map((l) => lineCost(String(qtyOf(l)), money(l.unitCost)))),
            createdById: actor.id,
            createdByName: actor.name,
            createdAt: when,
          },
        });
        for (const [sortOrder, l] of lines.entries()) {
          const qty = qtyOf(l);
          const batchId = l.batch
            ? await batchFor(l.product, l.batch.number, addDays(today, l.batch.expiresInDays))
            : null;
          const itemId = order!.items.get(l.product)!;
          await tx.goodsReceiptItem.create({
            data: {
              tenantId,
              goodsReceiptId: receipt.id,
              productId: products.get(l.product)!.id,
              purchaseOrderItemId: itemId,
              batchId,
              sortOrder,
              quantity: String(qty),
              unitCost: money(l.unitCost),
              lineTotal: lineCost(String(qty), money(l.unitCost)),
            },
          });
          received.set(l.product, (received.get(l.product) ?? 0) + qty);
          await tx.purchaseOrderItem.update({
            where: { id: itemId },
            data: { receivedQuantity: String(received.get(l.product)) },
          });
          // The latest receipt's cost becomes the product's cost.
          const product = products.get(l.product)!;
          product.costNow = money(l.unitCost);
          await tx.product.update({
            where: { id: product.id },
            data: { costPrice: product.costNow },
          });
          await move(
            b.id,
            l.product,
            milli(qty),
            'RECEIPT',
            delivery.on,
            when,
            actor,
            {
              goodsReceiptId: receipt.id,
              unitCost: money(l.unitCost),
            },
            batchId,
          );
        }
        const complete = o.lines.every((l) => (received.get(l.product) ?? 0) >= l.quantity);
        await tx.purchaseOrder.update({
          where: { id: order!.id },
          data: { status: complete ? 'RECEIVED' : 'PARTIALLY_RECEIVED' },
        });
      });
    }
    if (o.cancel) {
      onDay(o.cancel.on, async () => {
        await tx.purchaseOrder.update({
          where: { id: order!.id },
          data: {
            status: 'CANCELLED',
            closedAt: at(o.cancel!.on, 900),
            closedByName: actor.name,
            closeReason: o.cancel!.reason,
          },
        });
      });
    }
  }

  const d = (offset: number) => addDays(today, offset);
  purchaseOrder({
    branch: 'COL',
    supplier: 'ceylon',
    createdOn: d(-46),
    orderedOn: d(-45),
    expectedOn: d(-42),
    deliveries: [{ on: d(-41), reference: 'CBD-INV-55102' }],
    lines: [
      { product: 'argan-shampoo', quantity: 36, unitCost: 1650 },
      { product: 'argan-conditioner', quantity: 24, unitCost: 1700 },
      { product: 'keratin-mask', quantity: 18, unitCost: 2450 },
      { product: 'salon-shampoo', quantity: 15000, unitCost: 0.95 },
      {
        product: 'colour-tube',
        quantity: 140,
        unitCost: 1480,
        batch: { number: 'LOT-C2611', expiresInDays: 300 },
      },
      { product: 'developer', quantity: 8000, unitCost: 1.4 },
    ],
  });
  purchaseOrder({
    branch: 'KDY',
    supplier: 'ceylon',
    createdOn: d(-38),
    orderedOn: d(-38),
    deliveries: [{ on: d(-35), reference: 'CBD-INV-55187' }],
    lines: [
      { product: 'argan-shampoo', quantity: 18, unitCost: 1650 },
      { product: 'argan-conditioner', quantity: 12, unitCost: 1700 },
      {
        product: 'colour-tube',
        quantity: 60,
        unitCost: 1480,
        batch: { number: 'LOT-C2611', expiresInDays: 300 },
      },
      { product: 'salon-shampoo', quantity: 8000, unitCost: 0.95 },
      { product: 'developer', quantity: 5000, unitCost: 1.4 },
    ],
  });
  purchaseOrder({
    branch: 'KDY',
    supplier: 'island-spa',
    createdOn: d(-25),
    orderedOn: d(-25),
    deliveries: [],
    lines: [
      { product: 'massage-oil', quantity: 2000, unitCost: 2.2 },
      { product: 'towels', quantity: 500, unitCost: 18 },
    ],
    cancel: { on: d(-24), reason: 'Supplier out of stock; Colombo sends towels instead' },
  });
  purchaseOrder({
    branch: 'COL',
    supplier: 'island-spa',
    createdOn: d(-14),
    orderedOn: d(-14),
    expectedOn: d(-10),
    notes: 'Massage oil follows in the next delivery.',
    deliveries: [{ on: d(-10), reference: 'ISS-7781' }],
    lines: [
      { product: 'cleanser', quantity: 3000, unitCost: 4.5, receive: [3000] },
      { product: 'towels', quantity: 1000, unitCost: 17.5, receive: [500] },
      { product: 'massage-oil', quantity: 3000, unitCost: 2.25, receive: [0] },
      { product: 'lash-set', quantity: 60, unitCost: 640, receive: [60] },
      {
        product: 'vitamin-c-serum',
        quantity: 12,
        unitCost: 3800,
        receive: [12],
        batch: { number: 'VC-2612', expiresInDays: 200 },
      },
      {
        product: 'sunscreen',
        quantity: 24,
        unitCost: 2150,
        receive: [12],
        batch: { number: 'SPF-2612', expiresInDays: 400 },
      },
    ],
  });
  purchaseOrder({
    branch: 'COL',
    supplier: 'nailpro',
    createdOn: d(-2),
    orderedOn: d(-2),
    expectedOn: d(3),
    deliveries: [],
    lines: [
      { product: 'gel-top-coat', quantity: 300, unitCost: 118 },
      { product: 'cuticle-oil', quantity: 24, unitCost: 700 },
    ],
  });
  purchaseOrder({
    branch: 'COL',
    supplier: 'ceylon',
    createdOn: d(0),
    orderedOn: null,
    notes: 'Check the new keratin range price before sending.',
    deliveries: [],
    lines: [
      { product: 'keratin-mask', quantity: 12, unitCost: 2450 },
      { product: 'heat-protect', quantity: 12, unitCost: 1300 },
    ],
  });

  // A delivery without an order: towels bought locally in Kandy.
  onDay(d(-20), async () => {
    const b = branch.get('KDY')!;
    const n = nextNumber(b.id, 'GOODS_RECEIPT');
    const when = at(d(-20), 720);
    const receipt = await tx.goodsReceipt.create({
      data: {
        tenantId,
        branchId: b.id,
        sequenceNumber: n,
        number: formatNumber('GRN', 'KDY', n),
        supplierId: supplierIds.get('island-spa')!,
        supplierReference: 'CASH-1182',
        receivedOn: dateColumn(d(-20)),
        notes: 'Bought at the Kandy outlet while the order was cancelled.',
        total: lineCost('200', '19.00'),
        createdById: ctx.users.kandyManager.id,
        createdByName: ctx.users.kandyManager.name,
        createdAt: when,
      },
    });
    await tx.goodsReceiptItem.create({
      data: {
        tenantId,
        goodsReceiptId: receipt.id,
        productId: products.get('towels')!.id,
        quantity: '200',
        unitCost: '19.00',
        lineTotal: lineCost('200', '19.00'),
      },
    });
    await move(b.id, 'towels', milli(200), 'RECEIPT', d(-20), when, ctx.users.kandyManager, {
      goodsReceiptId: receipt.id,
      unitCost: '19.00',
    });
  });

  /** Stock sent from Colombo to Kandy; received the next day unless still on the way. */
  function transfer(o: {
    sentOn: string;
    lines: [string, number][];
    receivedOn: string | null;
    notes: string;
  }) {
    onDay(o.sentOn, async () => {
      const from = branch.get('COL')!;
      const to = branch.get('KDY')!;
      const lines = o.lines.filter(([p, q]) => held(from.id, p) >= milli(q));
      if (!lines.length) return;
      const n = nextNumber(from.id, 'STOCK_TRANSFER');
      const sentAt = at(o.sentOn, 840);
      const receivedAt = o.receivedOn ? at(o.receivedOn, 600) : null;
      const row = await tx.stockTransfer.create({
        data: {
          tenantId,
          fromBranchId: from.id,
          toBranchId: to.id,
          sequenceNumber: n,
          number: formatNumber('TRF', 'COL', n),
          status: receivedAt ? 'RECEIVED' : 'IN_TRANSIT',
          notes: o.notes,
          sentById: ctx.users.owner.id,
          sentByName: ctx.users.owner.name,
          sentAt,
          receivedById: receivedAt ? ctx.users.kandyManager.id : null,
          receivedByName: receivedAt ? ctx.users.kandyManager.name : null,
          receivedAt,
          createdAt: sentAt,
        },
      });
      for (const [sortOrder, [p, q]] of lines.entries()) {
        const product = products.get(p)!;
        // Tracked stock travels as its first-expiring batch.
        const batch = product.trackBatches
          ? [...(batchStock.get(stockKey(from.id, product.id)) ?? [])]
              .filter((b) => b.qty >= milli(q))
              .sort((a, b) => a.expiresOn.localeCompare(b.expiresOn))[0]
          : undefined;
        await tx.stockTransferItem.create({
          data: {
            tenantId,
            transferId: row.id,
            productId: product.id,
            batchId: batch?.id ?? null,
            sortOrder,
            quantity: String(q),
          },
        });
        await move(
          from.id,
          p,
          -milli(q),
          'TRANSFER_OUT',
          o.sentOn,
          sentAt,
          ctx.users.owner,
          {
            transferId: row.id,
          },
          batch?.id ?? null,
        );
        if (receivedAt) {
          // Arrives on the receiving day; written here so both sides stay with the document.
          await move(
            to.id,
            p,
            milli(q),
            'TRANSFER_IN',
            o.receivedOn!,
            receivedAt,
            ctx.users.kandyManager,
            {
              transferId: row.id,
            },
            batch?.id ?? null,
          );
        }
      }
    });
  }
  transfer({
    sentOn: d(-18),
    receivedOn: d(-17),
    notes: 'Colour and towels for Kandy while their order was cancelled.',
    lines: [
      ['colour-tube', 10],
      ['towels', 150],
      ['cleanser', 500],
      ['keratin-mask', 2],
    ],
  });
  transfer({
    sentOn: d(-1),
    receivedOn: null,
    notes: 'Weekly top-up: sent with the afternoon courier.',
    lines: [
      ['salon-shampoo', 3000],
      ['sunscreen', 2],
    ],
  });

  /** A reason-coded count or write-off; skipped lines that would take stock below zero. */
  function adjustment(o: {
    branch: BranchCode;
    on: string;
    reason: Prisma.StockAdjustmentCreateManyInput['reason'];
    note: string;
    lines: [string, number][];
  }) {
    onDay(o.on, async () => {
      const b = branch.get(o.branch)!;
      const lines = o.lines.filter(([p, q]) => q > 0 || held(b.id, p) >= milli(-q));
      if (!lines.length) return;
      const actor = o.branch === 'COL' ? ctx.users.receptionist : ctx.users.kandyManager;
      const n = nextNumber(b.id, 'STOCK_ADJUSTMENT');
      const when = at(o.on, 1080);
      const row = await tx.stockAdjustment.create({
        data: {
          tenantId,
          branchId: b.id,
          sequenceNumber: n,
          number: formatNumber('ADJ', b.code, n),
          reason: o.reason,
          note: o.note,
          businessDate: dateColumn(o.on),
          createdById: actor.id,
          createdByName: actor.name,
          createdAt: when,
        },
      });
      for (const [p, q] of lines) {
        await move(b.id, p, milli(q), 'ADJUSTMENT', o.on, when, actor, { adjustmentId: row.id });
      }
    });
  }
  adjustment({
    branch: 'COL',
    on: d(-30),
    reason: 'DAMAGED',
    note: 'Bottle dropped while restocking the shelf.',
    lines: [['heat-protect', -1]],
  });
  adjustment({
    branch: 'KDY',
    on: d(-7),
    reason: 'INTERNAL_USE',
    note: 'Used at the staff massage training session.',
    lines: [['massage-oil', -200]],
  });
  adjustment({
    branch: 'COL',
    on: d(-4),
    reason: 'COUNT',
    note: 'Month-end count: towels short, one extra cuticle oil found.',
    lines: [
      ['towels', -14],
      ['cuticle-oil', 1],
    ],
  });

  // ---------------------------------------------------------------------------
  // 4. Online booking: settings, and the bookings behind ONLINE appointments
  // ---------------------------------------------------------------------------

  await tx.onlineBookingSetting.create({
    data: {
      tenantId,
      enabled: true,
      leadTimeMinutes: 120,
      horizonDays: 60,
      cancellationHours: 24,
      allowStaffChoice: true,
      depositMode: 'PERCENT',
      depositValue: DEPOSIT_RATE,
      depositHoldMinutes: 30,
      welcomeMessage:
        'Book your next visit at Lotus in a minute. Pick a service, a time and, if you like, your stylist.',
      policy:
        'A 25% deposit holds your booking and comes off your bill. Cancel online up to 24 hours before for a full refund; later cancellations and no-shows keep the deposit.',
      updatedById: ctx.users.owner.id,
    },
  });
  await tx.onlineBookingService.createMany({
    data: ctx.services
      .filter((s) => !['bridal', 'highlights'].includes(s.key))
      .map((s) => ({ tenantId, serviceId: s.id })),
  });

  const deposits = new Map<string, HeldDeposit>(); // appointment id → deposit
  const references = new Set<string>();
  const staffNotices: Prisma.StaffNotificationCreateManyInput[] = [];
  const cancelledOnline = ctx.appointments
    .filter(
      (a) => a.source === 'ONLINE' && a.status === 'CANCELLED' && a.hold === null && a.cancelledAt,
    )
    .sort((x, y) => y.cancelledAt!.getTime() - x.cancelledAt!.getTime())
    .slice(0, 3)
    .map((a) => a.id);
  for (const a of ctx.appointments.filter((x) => x.source === 'ONLINE' && x.customerId)) {
    const b = branch.get(a.branch)!;
    let reference = randomCode(8);
    while (references.has(reference)) reference = randomCode(8);
    references.add(reference);
    const total = sumMoney(a.lines.map((l) => l.price));
    const amount = depositAmount('PERCENT', DEPOSIT_RATE, total);
    const paidAt = new Date(a.createdAt.getTime() + 2 * 60_000);
    const holdExpiresAt = new Date(a.createdAt.getTime() + 30 * 60_000);
    let status: 'PENDING_PAYMENT' | 'CONFIRMED' | 'EXPIRED' | 'CANCELLED';
    let depositStatus: 'PENDING' | 'PAID' | 'EXPIRED' | 'REFUNDED';
    if (a.hold === 'PENDING') [status, depositStatus] = ['PENDING_PAYMENT', 'PENDING'];
    else if (a.hold === 'EXPIRED') [status, depositStatus] = ['EXPIRED', 'EXPIRED'];
    else if (a.status === 'CANCELLED') {
      status = 'CANCELLED';
      // Cancelled in time: the deposit is paid back.
      const inTime =
        a.cancelledAt !== null && a.startsAt.getTime() - a.cancelledAt.getTime() >= 24 * 3_600_000;
      depositStatus = inTime ? 'REFUNDED' : 'PAID';
    } else [status, depositStatus] = ['CONFIRMED', 'PAID'];
    const paid = depositStatus === 'PAID' || depositStatus === 'REFUNDED';
    const booking = await tx.onlineBooking.create({
      data: {
        tenantId,
        branchId: b.id,
        appointmentId: a.id,
        customerId: a.customerId!,
        reference,
        status,
        holdExpiresAt,
        confirmedAt: paid ? new Date(paidAt.getTime() + 60_000) : null,
        cancelledAt: status === 'CANCELLED' ? a.cancelledAt : null,
        createdAt: a.createdAt,
      },
    });
    const refundedAt =
      depositStatus === 'REFUNDED'
        ? past(new Date(a.cancelledAt!.getTime() + 2 * 3_600_000))
        : null;
    const deposit = await tx.bookingDeposit.create({
      data: {
        tenantId,
        onlineBookingId: booking.id,
        branchId: b.id,
        customerId: a.customerId!,
        amount,
        currencyCode: 'LKR',
        status: depositStatus,
        provider: 'payhere',
        providerPaymentId: paid ? `32049${String(between(100000, 999999))}` : null,
        paidAt: paid ? paidAt : null,
        lastError: depositStatus === 'EXPIRED' ? 'The client left the payment page' : null,
        refundedAmount: depositStatus === 'REFUNDED' ? amount : '0.00',
        refundedAt,
        refundReference: refundedAt ? `PH-RF-${randomCode(6)}` : null,
        refundedById: refundedAt ? ctx.users.owner.id : null,
        refundedByName: refundedAt ? ctx.users.owner.name : null,
        createdAt: a.createdAt,
      },
    });
    deposits.set(a.id, { id: deposit.id, amount, usable: depositStatus === 'PAID' });
    counts.onlineBookings += 1;
    if (cancelledOnline.includes(a.id)) {
      const client = customerById.get(a.customerId!)!;
      staffNotices.push({
        tenantId,
        branchId: b.id,
        kind: 'ONLINE_BOOKING',
        permission: 'appointments.view',
        title: `${client.name} cancelled online (${reference.slice(0, 4)}-${reference.slice(4)})`,
        body:
          depositStatus === 'PAID'
            ? `The deposit of LKR ${amount} was paid: it can be used at the till or refunded.`
            : 'The time is free again.',
        link: '/appointments',
        dedupeKey: `online-booking.cancelled:${booking.id}`,
        createdAt: a.cancelledAt!,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 5. The till: invoices with everything a paid sale settles
  // ---------------------------------------------------------------------------

  const points = new Map<string, number>(); // client → balance
  const memberships = new Map<
    string,
    { id: string; rate: string; startsOn: string; endsOn: string }[]
  >();
  const packages = new Map<string, HeldPackage[]>();
  const vouchers: HeldVoucher[] = [];
  const records: InvoiceRecord[] = [];
  const monthSales = new Map<string, string>(); // `${employee}|${YYYY-MM}` → commission base so far
  const commissionLedger: {
    id: string;
    employeeId: string;
    earnedOn: string;
    amount: string;
    kind: string;
  }[] = [];
  const drawers = new Map<
    string,
    { id: string; cashIn: bigint; cashOut: bigint; payIns: bigint; payOuts: bigint; date: string }
  >();

  async function writeLoyalty(data: Omit<Prisma.LoyaltyTransactionCreateManyInput, 'tenantId'>) {
    const row = await tx.loyaltyTransaction.create({ data: { tenantId, ...data } });
    points.set(data.customerId, (points.get(data.customerId) ?? 0) + data.points);
    return row;
  }

  async function writeCommission(data: Omit<Prisma.CommissionCreateManyInput, 'tenantId'>) {
    const row = await tx.commission.create({ data: { tenantId, ...data } });
    commissionLedger.push({
      id: row.id,
      employeeId: data.employeeId,
      earnedOn: row.earnedOn.toISOString().slice(0, 10),
      amount: row.amount.toFixed(2),
      kind: data.kind,
    });
    counts.commissions += 1;
    return row;
  }

  /**
   * Issues an invoice at `issuedAt`, takes its payments, and (when paid)
   * settles it the way the API's participants do.
   */
  async function sell(o: {
    branch: BranchCode;
    date: string;
    issuedAt: Date;
    customerId: string | null;
    guestName?: string | null;
    appointmentId?: string | null;
    lines: LineSpec[];
    invoiceDiscount?: { type: 'PERCENT' | 'AMOUNT'; value: string; reason: string } | null;
    membership?: { id: string; rate: string } | null;
    tips?: { employeeId: string; amount: string }[];
    state: 'PAID' | 'ISSUED' | 'VOID';
    payments: (due: string) => PaymentSpec[];
    voidReason?: string;
    notes?: string | null;
  }): Promise<InvoiceRecord> {
    const b = branch.get(o.branch)!;
    const cashier = cashierAt(o.branch);
    const priced = priceInvoice({
      pricesIncludeTax: false,
      serviceChargeRate: SERVICE_CHARGE_RATE,
      taxes: [{ id: vat.id, name: VAT.name, rate: VAT.rate }],
      lines: o.lines.map((l) => ({
        type: l.type,
        quantity: l.quantity ?? '1',
        unitPrice: l.unitPrice,
      })),
      invoiceDiscount: o.invoiceDiscount ?? null,
      memberDiscountRate: o.membership?.rate ?? null,
    });
    const tips = o.tips ?? [];
    const tipTotal = sumMoney(tips.map((t) => t.amount));
    const due = sumMoney([priced.total, tipTotal]);
    const payments = o.state === 'ISSUED' ? [] : o.payments(due);
    const paidTotal = sumMoney(payments.map((p) => p.amount));
    if (o.state !== 'ISSUED' && paidTotal !== due) {
      throw new Error(`Payments ${paidTotal} do not settle ${due}`);
    }
    const n = nextNumber(b.id, 'INVOICE');
    const number = formatNumber(INVOICE_PREFIX, b.code, n);
    const paidAt = o.state === 'ISSUED' ? null : past(new Date(o.issuedAt.getTime() + 60_000));
    const voidedAt = o.state === 'VOID' ? past(new Date(o.issuedAt.getTime() + 12 * 60_000)) : null;
    const invoice = await tx.invoice.create({
      data: {
        tenantId,
        branchId: b.id,
        sequenceNumber: n,
        number,
        status: o.state,
        customerId: o.customerId,
        guestName: o.customerId ? null : (o.guestName ?? null),
        appointmentId: o.appointmentId ?? null,
        customerMembershipId: o.membership?.id ?? null,
        currencyCode: 'LKR',
        pricesIncludeTax: false,
        serviceChargeRate: SERVICE_CHARGE_RATE,
        discountType: o.invoiceDiscount?.type ?? null,
        discountValue: o.invoiceDiscount?.value ?? null,
        discountReason: o.invoiceDiscount?.reason ?? null,
        subtotal: priced.subtotal,
        discountTotal: priced.discountTotal,
        netTotal: priced.netTotal,
        serviceChargeTotal: priced.serviceChargeTotal,
        taxTotal: priced.taxTotal,
        total: priced.total,
        tipTotal,
        amountPaid: o.state === 'ISSUED' ? '0.00' : due,
        amountRefunded: o.state === 'VOID' ? due : '0.00',
        businessDate: dateColumn(o.date),
        notes: o.notes ?? null,
        issuedAt: o.issuedAt,
        issuedById: cashier.id,
        issuedByName: cashier.name,
        paidAt,
        voidedAt,
        voidedById: voidedAt ? ctx.users.owner.id : null,
        voidedByName: voidedAt ? ctx.users.owner.name : null,
        voidReason: voidedAt ? (o.voidReason ?? 'Voided') : null,
        createdAt: o.issuedAt,
      },
    });
    counts.invoices += 1;

    const items: PricedItem[] = [];
    for (const [i, spec] of o.lines.entries()) {
      const line = priced.lines[i]!;
      const productId = spec.productKey ? products.get(spec.productKey)!.id : null;
      const item = await tx.invoiceItem.create({
        data: {
          tenantId,
          invoiceId: invoice.id,
          sortOrder: i,
          type: spec.type,
          serviceId: spec.serviceId ?? null,
          productId,
          appointmentLineId: spec.appointmentLineId ?? null,
          employeeId: spec.employeeId ?? null,
          description: spec.description,
          quantity: spec.quantity ?? '1',
          unitPrice: spec.unitPrice,
          discountAmount: line.discountAmount,
          memberDiscountAmount: line.memberDiscountAmount,
          netAmount: line.netAmount,
          serviceChargeAmount: line.serviceChargeAmount,
          taxAmount: line.taxAmount,
          lineTotal: line.lineTotal,
          createdAt: o.issuedAt,
        },
      });
      if (line.taxes.length) {
        await tx.invoiceTax.createMany({
          data: line.taxes.map((t) => ({
            tenantId,
            invoiceId: invoice.id,
            invoiceItemId: item.id,
            taxRateId: t.taxId,
            name: t.name,
            rate: t.rate,
            taxableAmount: t.taxableAmount,
            amount: t.amount,
            createdAt: o.issuedAt,
          })),
        });
      }
      items.push({
        id: item.id,
        type: spec.type,
        description: spec.description,
        serviceId: spec.serviceId ?? null,
        employeeId: spec.employeeId ?? null,
        quantity: spec.quantity ?? '1',
        netAmount: line.netAmount,
        serviceChargeAmount: line.serviceChargeAmount,
        taxAmount: line.taxAmount,
        lineTotal: line.lineTotal,
      });
    }
    if (tips.length) {
      await tx.invoiceTip.createMany({
        data: tips.map((t) => ({ tenantId, invoiceId: invoice.id, ...t, createdAt: o.issuedAt })),
      });
    }

    // Payments (and, for a void, their reversals).
    const businessDate = dateColumn(o.date);
    let paidWithPoints = '0.00';
    for (const p of payments) {
      const method = methods.get(p.method)!;
      const drawer = method.type === 'CASH' ? drawers.get(b.id) : undefined;
      if (method.type === 'CASH' && !drawer)
        throw new Error(`No open drawer at ${b.code} on ${o.date}`);
      const cents = toCents(p.amount);
      const tendered =
        method.type === 'CASH' ? fromCents(((cents + 99_999n) / 100_000n) * 100_000n) : null;
      const payment = await tx.payment.create({
        data: {
          tenantId,
          branchId: b.id,
          invoiceId: invoice.id,
          kind: 'PAYMENT',
          paymentMethodId: method.id,
          methodType: method.type,
          methodName: method.name,
          amount: p.amount,
          tenderedAmount: tendered,
          changeAmount: tendered ? subtractMoney(tendered, p.amount) : null,
          reference: p.reference ?? null,
          giftVoucherId: p.voucher?.id ?? null,
          bookingDepositId: p.deposit?.id ?? null,
          cashDrawerSessionId: drawer?.id ?? null,
          businessDate,
          receivedById: cashier.id,
          receivedByName: cashier.name,
          createdAt: paidAt!,
        },
      });
      counts.payments += 1;
      if (drawer) drawer.cashIn += cents;
      if (p.voucher) {
        p.voucher.balance = subtractMoney(p.voucher.balance, p.amount);
        await tx.giftVoucher.update({
          where: { id: p.voucher.id },
          data: { balance: p.voucher.balance },
        });
        await tx.giftVoucherTransaction.create({
          data: {
            tenantId,
            giftVoucherId: p.voucher.id,
            type: 'REDEEM',
            amount: p.amount,
            balanceAfter: p.voucher.balance,
            invoiceId: invoice.id,
            paymentId: payment.id,
            actorUserId: cashier.id,
            actorName: cashier.name,
            createdAt: paidAt!,
          },
        });
      }
      if (p.deposit) p.deposit.usable = false;
      if (p.points) {
        paidWithPoints = sumMoney([paidWithPoints, p.amount]);
        await writeLoyalty({
          customerId: o.customerId!,
          type: 'REDEEM',
          points: -p.points,
          invoiceId: invoice.id,
          invoiceNumber: number,
          paymentId: payment.id,
          branchId: b.id,
          businessDate,
          actorUserId: cashier.id,
          actorName: cashier.name,
          createdAt: paidAt!,
        });
      }
      if (o.state === 'VOID') {
        await tx.payment.create({
          data: {
            tenantId,
            branchId: b.id,
            invoiceId: invoice.id,
            kind: 'REFUND',
            reversesPaymentId: payment.id,
            paymentMethodId: method.id,
            methodType: method.type,
            methodName: method.name,
            amount: p.amount,
            reference: p.reference ?? null,
            businessDate,
            receivedById: ctx.users.owner.id,
            receivedByName: ctx.users.owner.name,
            createdAt: voidedAt!,
          },
        });
        counts.payments += 1;
      }
    }

    const record: InvoiceRecord = {
      id: invoice.id,
      number,
      branchId: b.id,
      businessDate: o.date,
      customerId: o.customerId,
      total: priced.total,
      items,
      commissionByItem: new Map(),
      earned: null,
    };
    records.push(record);
    if (o.state === 'VOID') return record;

    // Stock leaves at checkout: products sold, then what the services used.
    for (const [i, spec] of o.lines.entries()) {
      if (spec.type === 'PRODUCT' && spec.productKey) {
        await move(
          b.id,
          spec.productKey,
          -milli(spec.quantity ?? '1'),
          'SALE',
          o.date,
          o.issuedAt,
          cashier,
          {
            invoiceId: invoice.id,
            invoiceItemId: items[i]!.id,
          },
        );
      }
    }
    for (const [i, spec] of o.lines.entries()) {
      if (spec.type !== 'SERVICE' || !spec.serviceKey) continue;
      for (const [productKey, quantity] of RECIPES[spec.serviceKey] ?? []) {
        await move(b.id, productKey, -milli(quantity), 'CONSUMPTION', o.date, o.issuedAt, cashier, {
          invoiceId: invoice.id,
          invoiceItemId: items[i]!.id,
        });
      }
    }
    // Package sessions used by price-0 lines.
    for (const [i, spec] of o.lines.entries()) {
      if (!spec.redeems) continue;
      spec.redeems.item.used += 1;
      await tx.packageUsage.create({
        data: {
          tenantId,
          customerPackageId: spec.redeems.pkg.id,
          customerPackageItemId: spec.redeems.item.id,
          type: 'REDEEM',
          quantity: 1,
          invoiceId: invoice.id,
          invoiceItemId: items[i]!.id,
          employeeId: spec.employeeId ?? null,
          businessDate,
          actorUserId: cashier.id,
          actorName: cashier.name,
          createdAt: o.issuedAt,
        },
      });
      await tx.customerPackageItem.update({
        where: { id: spec.redeems.item.id },
        data: { used: spec.redeems.item.used },
      });
    }
    if (o.state !== 'PAID') return record;

    // What the sale sold becomes usable.
    for (const [i, spec] of o.lines.entries()) {
      const item = items[i]!;
      if (spec.sells?.kind === 'voucher') {
        const code = randomCode(12);
        const voucher = await tx.giftVoucher.create({
          data: {
            tenantId,
            branchId: b.id,
            code,
            status: 'ACTIVE',
            initialAmount: spec.unitPrice,
            balance: spec.unitPrice,
            expiresOn: dateColumn(addDays(o.date, 365)),
            customerId: o.customerId,
            recipientName: spec.sells.recipientName,
            invoiceId: invoice.id,
            invoiceItemId: item.id,
            createdAt: paidAt!,
          },
        });
        await tx.giftVoucherTransaction.create({
          data: {
            tenantId,
            giftVoucherId: voucher.id,
            type: 'ISSUE',
            amount: spec.unitPrice,
            balanceAfter: spec.unitPrice,
            invoiceId: invoice.id,
            actorUserId: cashier.id,
            actorName: cashier.name,
            createdAt: paidAt!,
          },
        });
        vouchers.push({
          id: voucher.id,
          code,
          balance: spec.unitPrice,
          soldOn: o.date,
          redeemer: spec.sells.redeemer,
        });
        counts.giftVouchers += 1;
      }
      if (spec.sells?.kind === 'package') {
        const def = spec.sells.def;
        const expiresOn = packageExpiresOn(o.date, def.validityDays);
        const pkg = await tx.customerPackage.create({
          data: {
            tenantId,
            customerId: o.customerId!,
            packageId: spec.sells.packageId,
            branchId: b.id,
            name: def.name,
            price: money(def.price),
            status: 'ACTIVE',
            purchasedOn: businessDate,
            expiresOn: expiresOn ? dateColumn(expiresOn) : null,
            invoiceId: invoice.id,
            invoiceItemId: item.id,
            createdAt: paidAt!,
          },
        });
        const heldItems: HeldPackage['items'] = [];
        for (const [sortOrder, [key, quantity]] of def.services.entries()) {
          const service = serviceByKey.get(key)!;
          const row = await tx.customerPackageItem.create({
            data: {
              tenantId,
              customerPackageId: pkg.id,
              serviceId: service.id,
              serviceName: service.name,
              quantity,
              sortOrder,
            },
          });
          heldItems.push({
            id: row.id,
            serviceId: service.id,
            serviceName: service.name,
            quantity,
            used: 0,
          });
        }
        packages.set(o.customerId!, [
          ...(packages.get(o.customerId!) ?? []),
          {
            id: pkg.id,
            name: def.name,
            purchasedOn: o.date,
            expiresOn,
            status: 'ACTIVE',
            items: heldItems,
          },
        ]);
        counts.packagesSold += 1;
      }
      if (spec.sells?.kind === 'membership') {
        const plan = spec.sells.plan;
        const current = (memberships.get(o.customerId!) ?? []).at(-1);
        // A renewal bought early starts the day after the current one ends.
        const startsOn = current && current.endsOn >= o.date ? addDays(current.endsOn, 1) : o.date;
        const endsOn = membershipEndsOn(startsOn, plan.months);
        const row = await tx.customerMembership.create({
          data: {
            tenantId,
            customerId: o.customerId!,
            planId: spec.sells.planId,
            branchId: b.id,
            planName: plan.name,
            price: money(plan.price),
            discountRate: plan.rate,
            status: 'ACTIVE',
            startsOn: dateColumn(startsOn),
            endsOn: dateColumn(endsOn),
            invoiceId: invoice.id,
            invoiceItemId: item.id,
            createdAt: paidAt!,
          },
        });
        memberships.set(o.customerId!, [
          ...(memberships.get(o.customerId!) ?? []),
          { id: row.id, rate: plan.rate, startsOn, endsOn },
        ]);
        counts.membershipsSold += 1;
      }
    }

    // Commissions on the people's lines, and their tips.
    const entryBase = {
      branchId: b.id,
      earnedOn: businessDate,
      invoiceId: invoice.id,
      invoiceNumber: number,
      createdById: cashier.id,
      createdByName: cashier.name,
      createdAt: paidAt!,
    };
    for (const [i, item] of items.entries()) {
      if (!item.employeeId || !['SERVICE', 'CUSTOM', 'PRODUCT'].includes(item.type)) continue;
      const service = item.serviceId ? serviceById.get(item.serviceId) : undefined;
      const rule = matchCommissionRule(rules, {
        itemType: item.type,
        employeeId: item.employeeId,
        serviceId: item.serviceId,
        categoryId: service ? (ctx.categoryIds.get(service.category) ?? null) : null,
        quantity: item.quantity,
        netAmount: item.netAmount,
      });
      if (!rule) continue;
      const salesKey = `${item.employeeId}|${monthOf(o.date)}`;
      const result = computeCommission(rule, item, monthSales.get(salesKey) ?? '0.00');
      monthSales.set(salesKey, sumMoney([monthSales.get(salesKey) ?? '0.00', item.netAmount]));
      const row = await writeCommission({
        ...entryBase,
        employeeId: item.employeeId,
        kind: 'COMMISSION',
        amount: result.amount,
        baseAmount: result.baseAmount,
        invoiceItemId: item.id,
        ruleId: rule.id,
        ruleName: rule.name,
        calcType: rule.calcType,
        rate: result.effectiveRate,
        fixedAmount: rule.calcType === 'FIXED' ? rule.fixedAmount : null,
        tiered: result.tiered,
        description: o.lines[i]!.description,
      });
      record.commissionByItem.set(item.id, {
        id: row.id,
        amount: result.amount,
        baseAmount: result.baseAmount,
      });
    }
    for (const tip of tips) {
      await writeCommission({
        ...entryBase,
        employeeId: tip.employeeId,
        kind: 'TIP',
        amount: tip.amount,
        description: `Tip on ${number}`,
      });
    }

    // Loyalty points on the net sale (vouchers excluded), less what points paid.
    if (o.customerId) {
      const sales = sumMoney(
        items.filter((it) => it.type !== 'GIFT_VOUCHER').map((it) => it.netAmount),
      );
      const earnedPoints = pointsEarned(
        subtractMoney(sales, paidWithPoints),
        LOYALTY.spendPerPoint,
      );
      if (earnedPoints > 0) {
        const row = await writeLoyalty({
          customerId: o.customerId,
          type: 'EARN',
          points: earnedPoints,
          baseAmount: sales,
          invoiceId: invoice.id,
          invoiceNumber: number,
          branchId: b.id,
          businessDate,
          actorUserId: cashier.id,
          actorName: cashier.name,
          createdAt: paidAt!,
        });
        record.earned = { id: row.id, points: earnedPoints, baseAmount: sales };
      }
    }
    return record;
  }

  /** How a client pays `due`: their deposit, a voucher, points, then cash, card or QR. */
  function payFor(o: {
    branch: BranchCode;
    date: string;
    customerId: string | null;
    appointmentId?: string;
    preferred?: MethodKey;
  }) {
    return (due: string): PaymentSpec[] => {
      const out: PaymentSpec[] = [];
      let left = due;
      const deposit = o.appointmentId ? deposits.get(o.appointmentId) : undefined;
      if (deposit?.usable && isPositive(left)) {
        const amount = minMoney(deposit.amount, left);
        out.push({ method: 'deposit', amount, deposit });
        left = subtractMoney(left, amount);
      }
      const voucher = vouchers.find(
        (v) =>
          v.redeemer === o.customerId && o.customerId && v.soldOn < o.date && isPositive(v.balance),
      );
      if (voucher && isPositive(left)) {
        const amount = minMoney(voucher.balance, left);
        out.push({ method: 'voucher', amount, voucher });
        left = subtractMoney(left, amount);
      }
      const balance = o.customerId ? (points.get(o.customerId) ?? 0) : 0;
      if (balance >= 500 && isPositive(left) && chance(0.15)) {
        const use = maxPointsPayment(Math.min(balance, 1000), LOYALTY.pointValue, left);
        if (use.points >= LOYALTY.minRedeemPoints) {
          out.push({ method: 'points', amount: use.amount, points: use.points });
          left = subtractMoney(left, use.amount);
        }
      }
      if (isPositive(left)) {
        let method: MethodKey =
          o.preferred ??
          pick(['cash', 'cash', 'cash', 'card', 'card', 'card', 'qr', 'qr', 'transfer']);
        if (method === 'cash' && !drawers.has(branch.get(o.branch)!.id)) method = 'card';
        out.push({
          method,
          amount: left,
          reference:
            method === 'card'
              ? `AUTH ${String(between(100000, 999999))}`
              : method === 'qr'
                ? `LQR${String(between(10_000_000, 99_999_999))}`
                : method === 'transfer'
                  ? `BOC-${String(between(100000, 999999))}`
                  : null,
        });
      }
      return out;
    };
  }

  /** The client's membership covering `date`, bought before that day. */
  const membershipOn = (customerId: string | null, date: string) =>
    customerId
      ? ((memberships.get(customerId) ?? []).find((m) => m.startsOn <= date && date <= m.endsOn) ??
        null)
      : null;

  /** A session of `serviceId` the client can still use on `date`. */
  function sessionFor(customerId: string | null, serviceId: string, date: string) {
    if (!customerId) return null;
    for (const pkg of packages.get(customerId) ?? []) {
      if (pkg.status !== 'ACTIVE' || pkg.purchasedOn >= date) continue;
      if (pkg.expiresOn && pkg.expiresOn < date) continue;
      const item = pkg.items.find((i) => i.serviceId === serviceId && i.used < i.quantity);
      if (item) return { pkg, item };
    }
    return null;
  }

  // Sales made at the desk without an appointment.
  const customer = (i: number) => ctx.customers[i]!;
  interface DeskSale {
    date: string;
    branch: BranchCode;
    minute: number;
    customerId: string | null;
    guestName?: string;
    lines: LineSpec[];
    method: MethodKey;
  }
  const deskSales: DeskSale[] = [];
  const packageLine = (name: string): LineSpec => {
    const def = PACKAGES.find((p) => p.name === name)!;
    return {
      type: 'PACKAGE',
      description: def.name,
      unitPrice: money(def.price),
      sells: { kind: 'package', def, packageId: packageIds.get(name)! },
    };
  };
  const membershipLine = (key: 'silver' | 'gold'): LineSpec => {
    const plan = MEMBERSHIP_PLANS.find((p) => p.key === key)!;
    return {
      type: 'MEMBERSHIP',
      description: `${plan.name} membership (${plan.months} months)`,
      unitPrice: money(plan.price),
      sells: { kind: 'membership', plan, planId: planIds.get(key)! },
    };
  };
  const voucherLine = (
    amount: number,
    recipientName: string | null,
    redeemer: string | null,
  ): LineSpec => ({
    type: 'GIFT_VOUCHER',
    description: `Gift voucher LKR ${amount.toLocaleString('en-US')}`,
    unitPrice: money(amount),
    sells: { kind: 'voucher', recipientName, redeemer },
  });
  // Bought before the history starts: an expired Silver, a current Gold, a running course.
  deskSales.push(
    {
      date: d(-230),
      branch: 'COL',
      minute: 690,
      customerId: customer(3).id,
      lines: [membershipLine('silver')],
      method: 'card',
    },
    {
      date: d(-150),
      branch: 'COL',
      minute: 720,
      customerId: customer(8).id,
      lines: [membershipLine('gold')],
      method: 'transfer',
    },
    {
      date: d(-100),
      branch: 'COL',
      minute: 960,
      customerId: customer(12).id,
      lines: [packageLine('Glow facial course')],
      method: 'card',
    },
  );
  const inWindow = (offset: number) => addDays(ctx.firstDay, offset);
  deskSales.push(
    {
      date: inWindow(2),
      branch: 'COL',
      minute: 660,
      customerId: customer(4).id,
      lines: [voucherLine(10000, 'Sachini', customer(4).id)],
      method: 'card',
    },
    {
      date: inWindow(3),
      branch: 'COL',
      minute: 700,
      customerId: customer(2).id,
      lines: [packageLine('Hair spa × 5')],
      method: 'card',
    },
    {
      date: inWindow(5),
      branch: 'COL',
      minute: 980,
      customerId: customer(1).id,
      lines: [membershipLine('silver')],
      method: 'cash',
    },
    {
      date: inWindow(8),
      branch: 'COL',
      minute: 630,
      customerId: customer(25).id,
      lines: [packageLine('Mani-pedi bundle')],
      method: 'qr',
    },
    {
      date: inWindow(10),
      branch: 'COL',
      minute: 1010,
      customerId: customer(6).id,
      lines: [packageLine('Mani-pedi bundle')],
      method: 'card',
    },
    {
      date: inWindow(12),
      branch: 'COL',
      minute: 1050,
      customerId: customer(9).id,
      lines: [voucherLine(5000, 'Malsha', customer(30).id)],
      method: 'cash',
    },
    {
      date: inWindow(16),
      branch: 'KDY',
      minute: 720,
      customerId: customer(19).id,
      lines: [membershipLine('silver')],
      method: 'card',
    },
    {
      date: inWindow(20),
      branch: 'COL',
      minute: 840,
      customerId: customer(15).id,
      lines: [membershipLine('gold')],
      method: 'card',
    },
    {
      date: inWindow(25),
      branch: 'COL',
      minute: 900,
      customerId: null,
      guestName: 'Ravindu (gift for his mother)',
      lines: [voucherLine(15000, 'Mrs. Kumaran', customer(23).id)],
      method: 'card',
    },
    {
      date: inWindow(30),
      branch: 'COL',
      minute: 620,
      customerId: customer(20).id,
      lines: [packageLine('Hair spa × 5')],
      method: 'card',
    },
    {
      date: inWindow(36),
      branch: 'KDY',
      minute: 660,
      customerId: customer(22).id,
      lines: [packageLine('Glow facial course')],
      method: 'card',
    },
    // A renewal bought early: starts when the current Silver ends.
    {
      date: d(-3),
      branch: 'COL',
      minute: 700,
      customerId: customer(1).id,
      lines: [membershipLine('gold')],
      method: 'card',
    },
    {
      date: d(-6),
      branch: 'COL',
      minute: 780,
      customerId: customer(17).id,
      lines: [voucherLine(10000, 'Nethmi', null), voucherLine(5000, 'Oshadi', null)],
      method: 'card',
    },
  );
  for (const sale of deskSales) {
    while (sale.date >= ctx.firstDay && !isOpen(sale.branch, sale.date))
      sale.date = addDays(sale.date, 1);
  }
  for (const sale of deskSales.filter((s) => s.date < ctx.firstDay)) {
    await sell({
      branch: sale.branch,
      date: sale.date,
      issuedAt: at(sale.date, sale.minute),
      customerId: sale.customerId,
      lines: sale.lines,
      state: 'PAID',
      payments: payFor({
        branch: sale.branch,
        date: sale.date,
        customerId: sale.customerId,
        preferred: sale.method,
      }),
    });
  }

  // A package stopped by hand a week after it was bought: no sessions after that.
  const stopOn = addDays(ctx.firstDay, 16);
  onDay(stopOn, async () => {
    const stopped = (packages.get(customer(25).id) ?? [])[0];
    if (!stopped) return;
    stopped.status = 'CANCELLED';
    await tx.customerPackage.update({
      where: { id: stopped.id },
      data: {
        status: 'CANCELLED',
        cancelledAt: at(stopOn, 720),
        cancelledById: ctx.users.owner.id,
        cancelledByName: ctx.users.owner.name,
        cancelReason: 'Client moved abroad; unused sessions refunded by bank transfer',
      },
    });
  });

  // The day-by-day run.
  const checkouts = new Map<string, DemoAppointment[]>();
  for (const a of ctx.appointments) {
    if (a.status !== 'COMPLETED') continue;
    checkouts.set(a.date, [...(checkouts.get(a.date) ?? []), a]);
  }
  const todaysDone = (checkouts.get(today) ?? []).sort(
    (x, y) => x.endsAt.getTime() - y.endsAt.getTime(),
  );
  // Today: the latest checkout waits for payment, the one before still waits at the till.
  const unpaidToday =
    todaysDone.length >= 3 ? todaysDone.filter((a) => a.customerId).at(-1) : undefined;
  const queuedToday =
    todaysDone.length >= 3 ? todaysDone.filter((a) => a !== unpaidToday).at(-1) : undefined;
  const refundDay = d(-6);
  const voidDay = d(-15);

  for (let date = ctx.firstDay; date <= today; date = addDays(date, 1)) {
    // Drawers open with the branch.
    for (const b of ctx.branches) {
      if (!isOpen(b.code, date)) continue;
      const [open] = b.hours[isoWeekday(date)]!;
      if (date === today && nowMinute < open) continue;
      const opener = cashierAt(b.code);
      const session = await tx.cashDrawerSession.create({
        data: {
          tenantId,
          branchId: b.id,
          businessDate: dateColumn(date),
          openingFloat: OPENING_FLOAT,
          openedAt: at(date, open - 10),
          openedById: opener.id,
          openedByName: opener.name,
          createdAt: at(date, open - 10),
        },
      });
      drawers.set(b.id, { id: session.id, cashIn: 0n, cashOut: 0n, payIns: 0n, payOuts: 0n, date });
      counts.drawerSessions += 1;
    }

    for (const run of dayEvents.get(date) ?? []) await run();

    for (const sale of deskSales.filter((s) => s.date === date)) {
      if (date === today && sale.minute > nowMinute) continue;
      await sell({
        branch: sale.branch,
        date,
        issuedAt: at(date, sale.minute),
        customerId: sale.customerId,
        guestName: sale.guestName ?? null,
        lines: sale.lines,
        state: 'PAID',
        payments: payFor({
          branch: sale.branch,
          date,
          customerId: sale.customerId,
          preferred: sale.method,
        }),
      });
    }

    if (date === voidDay && drawers.has(branch.get('COL')!.id)) {
      await sell({
        branch: 'COL',
        date,
        issuedAt: at(date, 760),
        customerId: null,
        guestName: 'Walk-in',
        lines: [
          {
            type: 'CUSTOM',
            description: 'Hair accessories (clips and bands)',
            unitPrice: '1500.00',
          },
        ],
        state: 'VOID',
        voidReason: 'Rung up twice by mistake',
        payments: payFor({ branch: 'COL', date, customerId: null, preferred: 'card' }),
      });
    }

    const done = (checkouts.get(date) ?? []).sort(
      (x, y) => x.endsAt.getTime() - y.endsAt.getTime(),
    );
    for (const a of done) {
      if (a === queuedToday) continue;
      const b = branch.get(a.branch)!;
      const membership = membershipOn(a.customerId, a.date);
      const lines: LineSpec[] = a.lines.map((l) => {
        const service = serviceById.get(l.serviceId)!;
        const session = sessionFor(a.customerId, l.serviceId, a.date);
        return {
          type: 'SERVICE',
          description: session ? `${service.name} (package session)` : service.name,
          unitPrice: session ? '0.00' : l.price,
          serviceId: l.serviceId,
          serviceKey: l.serviceKey,
          appointmentLineId: l.id,
          employeeId: l.employeeId,
          redeems: session,
        };
      });
      // Sometimes a product from the shelf, sold by whoever did the service.
      if (chance(0.2)) {
        const first = a.lines[0]!;
        const fits = PRODUCTS.filter(
          (p) => p.soldWith?.includes(first.serviceKey) && held(b.id, p.key) >= milli(1),
        );
        if (fits.length) {
          const product = pick(fits);
          lines.push({
            type: 'PRODUCT',
            description: product.name,
            unitPrice: money(product.retailPrice!),
            productKey: product.key,
            employeeId: first.employeeId,
          });
        }
      }
      const billed = toCents(sumMoney(lines.map((l) => l.unitPrice)));
      const discount =
        !membership && a.customerId && chance(0.05)
          ? { type: 'PERCENT' as const, value: '10', reason: 'Regular client' }
          : billed >= 100_000n && chance(0.015)
            ? { type: 'AMOUNT' as const, value: '500.00', reason: 'Kept waiting 20 minutes' }
            : null;
      const tips = chance(0.15)
        ? [
            {
              employeeId: a.lines[0]!.employeeId,
              amount: pick(['300.00', '500.00', '500.00', '1000.00']),
            },
          ]
        : [];
      await sell({
        branch: a.branch,
        date: a.date,
        issuedAt: past(new Date(a.endsAt.getTime() + 3 * 60_000)),
        customerId: a.customerId,
        guestName: a.guestName,
        appointmentId: a.id,
        lines,
        invoiceDiscount: discount,
        membership,
        tips: a === unpaidToday ? [] : tips,
        state: a === unpaidToday ? 'ISSUED' : 'PAID',
        notes: a === unpaidToday ? 'Client will transfer the balance this evening.' : null,
        payments: payFor({
          branch: a.branch,
          date: a.date,
          customerId: a.customerId,
          appointmentId: a.id,
        }),
      });
    }

    // A partial refund: half a haircut, the client unhappy with the fringe.
    if (date === refundDay) await refund(date);

    // Petty cash, then the day-end count.
    for (const b of ctx.branches) {
      const drawer = drawers.get(b.id);
      if (!drawer) continue;
      const [open, close] = b.hours[isoWeekday(date)]!;
      const cashier = cashierAt(b.code);
      const movements: {
        type: 'PAY_IN' | 'PAY_OUT';
        amount: string;
        reason: string;
        minute: number;
      }[] = [];
      if (chance(0.35))
        movements.push({
          type: 'PAY_OUT',
          amount: pick(['850.00', '1200.00', '1500.00']),
          reason: 'Tea and snacks for staff',
          minute: open + 240,
        });
      if (chance(0.15))
        movements.push({
          type: 'PAY_OUT',
          amount: '650.00',
          reason: 'Courier to the Kandy branch',
          minute: open + 330,
        });
      if (chance(0.05))
        movements.push({
          type: 'PAY_IN',
          amount: '5000.00',
          reason: 'Change float top-up from the safe',
          minute: open + 60,
        });
      for (const m of movements) {
        if (date === today && m.minute > nowMinute) continue;
        await tx.cashDrawerMovement.create({
          data: {
            tenantId,
            sessionId: drawer.id,
            type: m.type,
            amount: m.amount,
            reason: m.reason,
            createdById: cashier.id,
            createdByName: cashier.name,
            createdAt: at(date, m.minute),
          },
        });
        if (m.type === 'PAY_IN') drawer.payIns += toCents(m.amount);
        else drawer.payOuts += toCents(m.amount);
      }
      if (date === today) continue; // today's drawer stays open
      const expected =
        toCents(OPENING_FLOAT) + drawer.cashIn - drawer.cashOut + drawer.payIns - drawer.payOuts;
      const off = chance(0.85) ? 0n : BigInt(pick([-500, -200, -100, 100, 300])) * 100n;
      await tx.cashDrawerSession.update({
        where: { id: drawer.id },
        data: {
          status: 'CLOSED',
          expectedCash: fromCents(expected),
          countedCash: fromCents(expected + off),
          difference: fromCents(off),
          closedAt: at(date, close + 15),
          closedById: cashier.id,
          closedByName: cashier.name,
          closeNote:
            off === 0n
              ? null
              : off < 0n
                ? 'Short; recounted twice.'
                : 'Over; a client left without change.',
        },
      });
      drawers.delete(b.id);
    }
  }

  async function refund(date: string) {
    const col = branch.get('COL')!;
    const target = records.find(
      (r) =>
        r.branchId === col.id &&
        r.businessDate <= addDays(date, -2) &&
        r.businessDate >= addDays(date, -6) &&
        r.customerId &&
        r.items.some(
          (i) => i.type === 'SERVICE' && isPositive(i.netAmount) && r.commissionByItem.has(i.id),
        ),
    );
    if (!target) return;
    const line = target.items.find(
      (i) => i.type === 'SERVICE' && isPositive(i.netAmount) && target.commissionByItem.has(i.id),
    )!;
    const amount = fromCents(toCents(line.lineTotal) / 2n);
    const parts = splitRefund(amount, line);
    const n = nextNumber(col.id, 'CREDIT_NOTE');
    const number = formatNumber('CN', col.code, n);
    const when = at(date, 700);
    const businessDate = dateColumn(date);
    const reason = 'Client unhappy with the fringe: half the service refunded';
    const note = await tx.creditNote.create({
      data: {
        tenantId,
        branchId: col.id,
        invoiceId: target.id,
        sequenceNumber: n,
        number,
        reason,
        netTotal: parts.netAmount,
        serviceChargeTotal: parts.serviceChargeAmount,
        taxTotal: parts.taxAmount,
        total: amount,
        businessDate,
        issuedAt: when,
        issuedById: ctx.users.owner.id,
        issuedByName: ctx.users.owner.name,
        createdAt: when,
      },
    });
    await tx.creditNoteItem.create({
      data: {
        tenantId,
        creditNoteId: note.id,
        invoiceItemId: line.id,
        amount,
        ...parts,
        createdAt: when,
      },
    });
    const card = methods.get('card')!;
    await tx.payment.create({
      data: {
        tenantId,
        branchId: col.id,
        invoiceId: target.id,
        kind: 'REFUND',
        creditNoteId: note.id,
        paymentMethodId: card.id,
        methodType: card.type,
        methodName: card.name,
        amount,
        reference: `REFUND ${String(between(100000, 999999))}`,
        businessDate,
        receivedById: ctx.users.owner.id,
        receivedByName: ctx.users.owner.name,
        createdAt: when,
      },
    });
    counts.payments += 1;
    await tx.invoice.update({
      where: { id: target.id },
      data: { amountRefunded: amount, creditedTotal: amount },
    });
    const earned = target.commissionByItem.get(line.id)!;
    const reversal = commissionReversal(
      earned.amount,
      earned.baseAmount,
      '0.00',
      '0.00',
      parts.netAmount,
    );
    if (toCents(reversal.amount) !== 0n || toCents(reversal.baseAmount) !== 0n) {
      await writeCommission({
        branchId: col.id,
        employeeId: line.employeeId!,
        kind: 'COMMISSION',
        earnedOn: businessDate,
        amount: reversal.amount,
        baseAmount: reversal.baseAmount,
        invoiceId: target.id,
        invoiceNumber: target.number,
        invoiceItemId: line.id,
        creditNoteId: note.id,
        reversesId: earned.id,
        description: `Refund ${number}`,
        createdById: ctx.users.owner.id,
        createdByName: ctx.users.owner.name,
        createdAt: when,
      });
    }
    if (target.earned) {
      const take = pointsToReverse(
        target.earned.points,
        target.earned.baseAmount,
        '0.00',
        parts.netAmount,
      );
      if (take > 0) {
        await writeLoyalty({
          customerId: target.customerId!,
          type: 'REVERSAL',
          points: -take,
          invoiceId: target.id,
          invoiceNumber: target.number,
          creditNoteId: note.id,
          reversesId: target.earned.id,
          branchId: col.id,
          businessDate,
          actorUserId: ctx.users.owner.id,
          actorName: ctx.users.owner.name,
          createdAt: when,
        });
      }
    }
  }

  // Goodwill points.
  await writeLoyalty({
    customerId: customer(0).id,
    type: 'ADJUST',
    points: 250,
    reason: 'Goodwill: a long wait at her last visit',
    branchId: branch.get('COL')!.id,
    businessDate: dateColumn(d(-2)),
    actorUserId: ctx.users.owner.id,
    actorName: ctx.users.owner.name,
    createdAt: at(d(-2), 1000),
  });

  // Low stock at the end of the run (what the daily job would have posted this morning).
  for (const b of ctx.branches) {
    const low = PRODUCTS.filter(
      (p) => p.reorder !== undefined && held(b.id, p.key) <= milli(p.reorder),
    );
    if (!low.length) continue;
    const listed = low
      .slice(0, 5)
      .map((p) => `${p.name} (${Number(fromMilli(held(b.id, p.key)))} ${p.unit})`)
      .join(', ');
    staffNotices.push({
      tenantId,
      branchId: b.id,
      kind: 'LOW_STOCK',
      permission: 'inventory.view',
      title: `${low.length} ${low.length === 1 ? 'product is' : 'products are'} low at ${b.name}`,
      body: `${listed}${low.length > 5 ? ` and ${low.length - 5} more` : ''}.`,
      link: '/inventory?low=1',
      dedupeKey: `low-stock:${b.id}:${today}`,
      createdAt: past(at(today, 420)),
    });
  }

  // ---------------------------------------------------------------------------
  // 6. Expenses
  // ---------------------------------------------------------------------------

  const expenseCategoryIds = new Map<string, string>();
  for (const name of DEFAULT_EXPENSE_CATEGORIES) {
    const row = await tx.expenseCategory.create({ data: { tenantId, name } });
    expenseCategoryIds.set(name, row.id);
  }
  await tx.expenseCategory.create({
    data: { tenantId, name: 'Staff welfare', description: 'Meals, uniforms and staff outings' },
  });
  await tx.expenseCategory.create({
    data: {
      tenantId,
      name: 'Generator fuel',
      description: 'Used during the 2025 power cuts',
      isActive: false,
    },
  });

  interface ExpenseSpec {
    category: string;
    data: Omit<Prisma.ExpenseCreateManyInput, 'tenantId' | 'categoryId'>;
  }
  const expenses: ExpenseSpec[] = [];
  const expense = (
    code: BranchCode,
    date: string,
    category: (typeof DEFAULT_EXPENSE_CATEGORIES)[number],
    description: string,
    amount: number,
    method: Prisma.ExpenseCreateManyInput['paymentMethod'],
    payee: string | null,
    reference: string | null = null,
    by: Person = code === 'COL' ? ctx.users.accountant : ctx.users.kandyManager,
  ) => {
    if (date < ctx.firstDay || date > today) return;
    expenses.push({
      category,
      data: {
        branchId: branch.get(code)!.id,
        expenseDate: dateColumn(date),
        description,
        amount: money(amount),
        paymentMethod: method,
        payee,
        reference,
        createdById: by.id,
        createdByName: by.name,
        createdAt: past(at(date, 900)),
      },
    });
  };
  for (let date = ctx.firstDay; date <= today; date = addDays(date, 1)) {
    const day = Number(date.slice(8));
    const month = monthOf(date);
    if (day === 1) {
      expense(
        'COL',
        date,
        'Rent',
        `Rent for ${month}`,
        350000,
        'BANK_TRANSFER',
        'Ward Place Properties (Pvt) Ltd',
        `RENT-${month}`,
      );
      expense(
        'KDY',
        date,
        'Rent',
        `Rent for ${month}`,
        180000,
        'BANK_TRANSFER',
        'Mr. S. Wickramasinghe',
        `RENT-${month}`,
        ctx.users.accountant,
      );
    }
    if (day === 5) {
      expense(
        'COL',
        date,
        'Telephone and internet',
        'Fibre and phone line',
        8900,
        'CARD',
        'SLT-Mobitel',
        `SLT-${month}`,
      );
      expense(
        'KDY',
        date,
        'Telephone and internet',
        'Fibre and phone line',
        8900,
        'CARD',
        'SLT-Mobitel',
        `SLT-${month}`,
      );
    }
    if (day === 9) {
      expense(
        'COL',
        date,
        'Electricity and water',
        'Electricity bill',
        between(48, 62) * 1000 + between(0, 9) * 100,
        'BANK_TRANSFER',
        'Ceylon Electricity Board',
        `CEB-${between(100000, 999999)}`,
      );
      expense(
        'KDY',
        date,
        'Electricity and water',
        'Electricity bill',
        between(22, 29) * 1000 + between(0, 9) * 100,
        'BANK_TRANSFER',
        'Ceylon Electricity Board',
        `CEB-${between(100000, 999999)}`,
      );
      expense(
        'COL',
        date,
        'Electricity and water',
        'Water bill',
        4600,
        'BANK_TRANSFER',
        'National Water Supply & Drainage Board',
      );
    }
    if (day === 15) {
      expense(
        'COL',
        date,
        'Marketing',
        'Facebook and Instagram ads',
        15000,
        'CARD',
        'Meta Platforms',
        null,
        ctx.users.owner,
      );
    }
    if (day === 28) {
      expense(
        'COL',
        date,
        'Bank charges',
        'Card terminal fees',
        between(55, 75) * 100,
        'OTHER',
        'Commercial Bank',
        `MDR-${month}`,
      );
      expense(
        'KDY',
        date,
        'Bank charges',
        'Card terminal fees',
        between(20, 35) * 100,
        'OTHER',
        'Commercial Bank',
        `MDR-${month}`,
      );
    }
    if (isoWeekday(date) === 1) {
      expense(
        'COL',
        date,
        'Cleaning and laundry',
        'Towels and capes laundry',
        between(45, 65) * 100,
        'CASH',
        'Spotless Laundry',
        null,
        ctx.users.receptionist,
      );
      if (chance(0.5))
        expense(
          'KDY',
          date,
          'Transport',
          'Three-wheeler for stock pickup',
          1200,
          'CASH',
          null,
          null,
          ctx.users.kandyManager,
        );
    }
  }
  expense(
    'COL',
    d(-33),
    'Repairs and maintenance',
    'Hair dryer motor replaced',
    3500,
    'CASH',
    'Lanka Electricals',
    'LE-2231',
    ctx.users.receptionist,
  );
  expense(
    'COL',
    d(-12),
    'Repairs and maintenance',
    'Air conditioner service (3 units)',
    12000,
    'BANK_TRANSFER',
    'CoolAir Services',
    'CAS-0912',
    ctx.users.owner,
  );
  expense(
    'KDY',
    d(-9),
    'Other',
    'Christmas decorations',
    7800,
    'CASH',
    'Kandy City Centre',
    null,
    ctx.users.kandyManager,
  );
  for (const { category, data } of expenses) {
    await tx.expense.create({
      data: { ...data, tenantId, categoryId: expenseCategoryIds.get(category)! },
    });
    counts.expenses += 1;
  }
  // Entered twice by mistake: the copy is voided.
  const duplicate = expenses.find((e) => e.category === 'Electricity and water');
  if (duplicate) {
    const { category, data } = duplicate;
    const row = await tx.expense.create({
      data: { ...data, tenantId, categoryId: expenseCategoryIds.get(category)! },
    });
    await tx.expense.update({
      where: { id: row.id },
      data: {
        status: 'VOID',
        voidedAt: past(new Date(row.createdAt.getTime() + 86_400_000)),
        voidedById: ctx.users.owner.id,
        voidedByName: ctx.users.owner.name,
        voidReason: 'Entered twice',
      },
    });
    counts.expenses += 1;
  }

  // ---------------------------------------------------------------------------
  // 7. Payroll: every finished month of the history, approved and locked
  // ---------------------------------------------------------------------------

  const months: string[] = [];
  for (let m = monthOf(ctx.firstDay); m < monthOf(today);) {
    months.push(m);
    const [y, mm] = m.split('-').map(Number) as [number, number];
    m = mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, '0')}`;
  }
  const settled = new Set<string>();
  for (const month of months) {
    const payrollIds = new Map<string, string>(); // employee → payroll
    const { start, end } = monthRange(month);
    const name = new Intl.DateTimeFormat('en-GB', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(dateColumn(start));
    const runDay = addDays(end, 1);
    const slips = ctx.staff.map((person) => {
      const structure = structures.get(person.id)!;
      const unpaid = commissionLedger.filter(
        (c) => c.employeeId === person.id && c.earnedOn <= end && !settled.has(c.id),
      );
      const manual =
        person.id === kumari.id && month === months.at(-1)
          ? [
              {
                id: 'overtime',
                type: 'EARNING' as const,
                name: 'Overtime: bridal season',
                amount: '6000.00',
                statutory: false,
              },
            ]
          : [];
      const open = advances.filter((a) => a.employeeId === person.id && a.issuedOn <= end);
      const slip = computePayslip({
        basicSalary: structure.basic,
        structureItems: structure.items,
        commission: sumMoney(unpaid.filter((c) => c.kind !== 'TIP').map((c) => c.amount)),
        tips: sumMoney(unpaid.filter((c) => c.kind === 'TIP').map((c) => c.amount)),
        manualItems: manual,
        statutoryApplies: true,
        contributions,
        advances: open
          .map((a) => ({
            id: a.id,
            outstanding: subtractMoney(a.amount, a.recovered),
            installment: a.installment,
          }))
          .filter((a) => isPositive(a.outstanding)),
      });
      return { person, slip, unpaid, manual };
    });
    const total = (pick: (s: (typeof slips)[number]['slip']) => string) =>
      sumMoney(slips.map((s) => pick(s.slip)));
    const lockedAt = at(addDays(runDay, 2), 660);
    const period = await tx.payrollPeriod.create({
      data: {
        tenantId,
        name,
        startDate: dateColumn(start),
        endDate: dateColumn(end),
        currencyCode: 'LKR',
        totalGross: total((s) => s.grossPay),
        totalDeductions: total((s) => s.totalDeductions),
        totalNet: total((s) => s.netPay),
        totalEmployer: total((s) => s.employerContributions),
        calculatedAt: at(runDay, 600),
        createdById: ctx.users.accountant.id,
        createdByName: ctx.users.accountant.name,
        createdAt: at(runDay, 600),
      },
    });
    for (const { person, slip, unpaid } of slips) {
      const payroll = await tx.payroll.create({
        data: {
          tenantId,
          periodId: period.id,
          employeeId: person.id,
          employeeName: person.fullName,
          jobTitle: person.jobTitle,
          branchId: branch.get(person.branch)!.id,
          basicSalary: structures.get(person.id)!.basic,
          commissionTotal: sumMoney(unpaid.filter((c) => c.kind !== 'TIP').map((c) => c.amount)),
          tipTotal: sumMoney(unpaid.filter((c) => c.kind === 'TIP').map((c) => c.amount)),
          grossPay: slip.grossPay,
          totalDeductions: slip.totalDeductions,
          employerContributions: slip.employerContributions,
          netPay: slip.netPay,
        },
      });
      await tx.payrollItem.createMany({
        data: slip.lines.map((l, sortOrder) => ({
          tenantId,
          payrollId: payroll.id,
          type: l.type,
          category: l.category,
          name: l.name,
          amount: l.amount,
          rate: l.rate,
          baseAmount: l.baseAmount,
          contributionRuleId: l.contributionRuleId,
          advanceId: l.advanceId,
          isManual: l.manualItemId !== null,
          statutory: l.statutory,
          sortOrder,
        })),
      });
      payrollIds.set(person.id, payroll.id);
    }
    await tx.payrollPeriod.update({
      where: { id: period.id },
      data: {
        status: 'APPROVED',
        approvedAt: at(addDays(runDay, 1), 900),
        approvedById: ctx.users.owner.id,
        approvedByName: ctx.users.owner.name,
      },
    });
    await tx.payrollPeriod.update({
      where: { id: period.id },
      data: {
        status: 'LOCKED',
        lockedAt,
        lockedById: ctx.users.owner.id,
        lockedByName: ctx.users.owner.name,
      },
    });
    // Locking pays out the commission and recovers the advances.
    for (const { person, slip, unpaid } of slips) {
      const payrollId = payrollIds.get(person.id)!;
      if (unpaid.length) {
        await tx.commission.updateMany({
          where: { tenantId, id: { in: unpaid.map((c) => c.id) } },
          data: { settledPayrollId: payrollId },
        });
        for (const c of unpaid) settled.add(c.id);
      }
      for (const line of slip.lines.filter((l) => l.advanceId)) {
        const advance = advances.find((a) => a.id === line.advanceId)!;
        advance.recovered = sumMoney([advance.recovered, line.amount]);
        await tx.employeeAdvance.update({
          where: { id: advance.id },
          data: {
            recoveredAmount: advance.recovered,
            status: advance.recovered === advance.amount ? 'SETTLED' : 'OPEN',
          },
        });
      }
    }
    counts.payrollRuns += 1;
  }

  // ---------------------------------------------------------------------------
  // 8. Waitlist
  // ---------------------------------------------------------------------------

  const futureWithClient = ctx.appointments.find(
    (a) => a.date > today && a.customerId && a.status === 'CONFIRMED' && a.source !== 'ONLINE',
  );
  const waitlist: Prisma.WaitlistEntryCreateManyInput[] = [
    {
      tenantId,
      branchId: branch.get('COL')!.id,
      customerId: customer(10).id,
      serviceId: serviceByKey.get('global-colour')!.id,
      employeeId: kumari.id,
      date: dateColumn(d(2)),
      fromMinute: 600,
      toMinute: 900,
      notes: 'Only with Kumari, please.',
      source: 'ONLINE',
      createdAt: past(at(d(-1), 1250)),
    },
    {
      tenantId,
      branchId: branch.get('COL')!.id,
      customerId: customer(11).id,
      serviceId: serviceByKey.get('facial')!.id,
      date: dateColumn(d(1)),
      fromMinute: 840,
      notes: 'Any time after 2 pm is fine.',
      createdById: ctx.users.receptionist.id,
      createdAt: past(at(d(0), 560)),
    },
    {
      tenantId,
      branchId: branch.get('COL')!.id,
      customerId: customer(13).id,
      serviceId: serviceByKey.get('manicure')!.id,
      date: dateColumn(d(1)),
      status: 'OFFERED',
      offeredAt: past(new Date(now.getTime() - 50 * 60_000)),
      createdById: ctx.users.receptionist.id,
      createdAt: past(at(d(-2), 700)),
    },
    {
      tenantId,
      branchId: branch.get('KDY')!.id,
      customerId: customer(14).id,
      serviceId: serviceByKey.get('pedicure')!.id,
      date: dateColumn(d(-3)),
      status: 'EXPIRED',
      source: 'ONLINE',
      createdAt: at(d(-6), 1200),
    },
    {
      tenantId,
      branchId: branch.get('COL')!.id,
      customerId: customer(16).id,
      serviceId: serviceByKey.get('hair-spa')!.id,
      date: dateColumn(d(-1)),
      status: 'CANCELLED',
      notes: 'Found a time elsewhere.',
      createdById: ctx.users.receptionist.id,
      createdAt: at(d(-4), 640),
    },
  ];
  if (futureWithClient) {
    waitlist.push({
      tenantId,
      branchId: branch.get(futureWithClient.branch)!.id,
      customerId: futureWithClient.customerId!,
      serviceId: futureWithClient.lines[0]!.serviceId,
      date: dateColumn(futureWithClient.date),
      status: 'BOOKED',
      offeredAt: new Date(futureWithClient.createdAt.getTime() - 40 * 60_000),
      appointmentId: futureWithClient.id,
      createdById: ctx.users.receptionist.id,
      createdAt: new Date(futureWithClient.createdAt.getTime() - 26 * 3_600_000),
    });
  }
  const waitlistRows = await tx.waitlistEntry.createManyAndReturn({ data: waitlist });
  counts.waitlist = waitlistRows.length;
  const offered = waitlistRows.find((w) => w.status === 'OFFERED');
  if (offered) {
    staffNotices.push({
      tenantId,
      branchId: offered.branchId,
      kind: 'WAITLIST',
      permission: 'appointments.view',
      title: `${customer(13).name} was told a time opened up`,
      body: `Manicure on ${d(1)}: they were sent a link to book it.`,
      link: '/appointments/waitlist',
      dedupeKey: `waitlist.offered:${offered.id}`,
      createdAt: offered.offeredAt!,
    });
  }

  // ---------------------------------------------------------------------------
  // 9. Messages: settings, client messages and their delivery log
  // ---------------------------------------------------------------------------

  await tx.notificationSetting.create({
    data: {
      tenantId,
      channelOrder: ['WHATSAPP', 'SMS', 'EMAIL'],
      reminderHoursBefore: 24,
      quietHoursStart: 21 * 60,
      quietHoursEnd: 8 * 60,
      updatedById: ctx.users.owner.id,
    },
  });
  await tx.notificationTemplate.create({
    data: {
      tenantId,
      event: 'appointment.reminder',
      channel: 'WHATSAPP',
      locale: 'en-LK',
      body: 'Hi {{firstName}} 🌸 a reminder of your {{services}} at {{businessName}} ({{branchName}}) on {{date}} at {{time}}. Running late? Call us on {{branchPhone}}.',
      whatsappTemplateName: 'lotus_reminder_v2',
      updatedById: ctx.users.owner.id,
    },
  });

  const formatDate = (instant: Date, locale: string) =>
    new Intl.DateTimeFormat(locale, {
      timeZone: TZ,
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(instant);
  const formatTime = (instant: Date, locale: string) =>
    new Intl.DateTimeFormat(locale, { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(
      instant,
    );
  const CHANNEL_ORDER: MessageChannel[] = ['WHATSAPP', 'SMS', 'EMAIL'];
  const channelFor = (c: DemoCustomerRow, consent: DemoCustomerRow['reminders']) =>
    CHANNEL_ORDER.find((ch) =>
      ch === 'EMAIL'
        ? consent.email && !!c.email
        : ch === 'SMS'
          ? consent.sms && !!c.phone
          : consent.whatsapp && !!c.phone,
    ) ?? null;

  /** One client message and what the provider reported back, given its final status. */
  async function message(o: {
    customer: DemoCustomerRow;
    event: MessageEvent | 'campaign';
    purpose: 'TRANSACTIONAL' | 'MARKETING';
    channel: MessageChannel | null;
    subject: string | null;
    body: string;
    status: NotificationStatus;
    dedupeKey: string;
    createdAt: Date;
    sendAfter?: Date;
    branchId?: string | null;
    appointmentId?: string | null;
    campaignId?: string | null;
    skipReason?: string;
  }) {
    const sent = ['SENT', 'DELIVERED', 'READ', 'FAILED'].includes(o.status);
    const sentAt = sent ? past(new Date((o.sendAfter ?? o.createdAt).getTime() + 40_000)) : null;
    const providerMessageId =
      sent && o.status !== 'FAILED'
        ? `${o.channel === 'EMAIL' ? 'em' : 'wamid'}.${randomCode(16)}`
        : null;
    const recipient =
      o.channel === 'EMAIL' ? o.customer.email : o.channel ? o.customer.phone : null;
    const row = await tx.notification.create({
      data: {
        tenantId,
        customerId: o.customer.id,
        branchId: o.branchId ?? null,
        appointmentId: o.appointmentId ?? null,
        campaignId: o.campaignId ?? null,
        channel: o.channel,
        purpose: o.purpose,
        event: o.event,
        locale: o.customer.locale ?? 'en-LK',
        recipient: o.status === 'SKIPPED' ? null : recipient,
        subject: o.subject,
        body: o.body,
        status: o.status,
        skipReason: o.status === 'SKIPPED' ? (o.skipReason ?? 'NO_CONSENT') : null,
        dedupeKey: o.dedupeKey,
        attempts: sent ? (o.status === 'FAILED' ? 3 : 1) : 0,
        provider: o.channel && sent ? PROVIDERS[o.channel] : null,
        providerMessageId,
        lastError: o.status === 'FAILED' ? 'Recipient is not on WhatsApp (131026)' : null,
        sendAfter: o.sendAfter ?? o.createdAt,
        sentAt: o.status === 'FAILED' ? null : sentAt,
        deliveredAt: ['DELIVERED', 'READ'].includes(o.status)
          ? past(new Date(sentAt!.getTime() + 20_000))
          : null,
        readAt: o.status === 'READ' ? past(new Date(sentAt!.getTime() + 25 * 60_000)) : null,
        failedAt: o.status === 'FAILED' ? sentAt : null,
        createdAt: o.createdAt,
      },
    });
    counts.notifications += 1;
    if (!sent || !o.channel) return row;
    const provider = PROVIDERS[o.channel];
    const log: Prisma.MessageDeliveryCreateManyInput[] = [];
    if (o.status === 'FAILED') {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        log.push({
          tenantId,
          notificationId: row.id,
          kind: 'ATTEMPT',
          status: 'FAILED',
          provider,
          error: 'Recipient is not on WhatsApp (131026)',
          occurredAt: past(new Date(sentAt!.getTime() + attempt * 5 * 60_000)),
        });
      }
    } else {
      log.push({
        tenantId,
        notificationId: row.id,
        kind: 'ATTEMPT',
        status: 'SENT',
        provider,
        providerMessageId,
        occurredAt: sentAt!,
      });
      if (row.deliveredAt)
        log.push({
          tenantId,
          notificationId: row.id,
          kind: 'RECEIPT',
          status: 'DELIVERED',
          provider,
          providerMessageId,
          occurredAt: row.deliveredAt,
        });
      if (row.readAt)
        log.push({
          tenantId,
          notificationId: row.id,
          kind: 'RECEIPT',
          status: 'READ',
          provider,
          providerMessageId,
          occurredAt: row.readAt,
        });
    }
    await tx.messageDelivery.createMany({ data: log });
    return row;
  }
  const outcome = (channel: MessageChannel): NotificationStatus =>
    chance(0.03)
      ? 'FAILED'
      : channel === 'WHATSAPP'
        ? pick(['READ', 'READ', 'DELIVERED'] as const)
        : channel === 'SMS'
          ? pick(['DELIVERED', 'DELIVERED', 'SENT'] as const)
          : 'SENT';

  const recent = now.getTime() - 14 * 86_400_000;
  for (const a of ctx.appointments) {
    if (!a.customerId) continue;
    const client = customerById.get(a.customerId)!;
    const b = branch.get(a.branch)!;
    const locale = client.locale ?? 'en-LK';
    const values: TemplateValues = {
      customerName: client.name,
      firstName: firstName(client.name),
      businessName: BUSINESS_NAME,
      branchName: b.name,
      branchPhone: b.phone,
      date: formatDate(a.startsAt, locale),
      time: formatTime(a.startsAt, locale),
      services: a.lines.map((l) => serviceById.get(l.serviceId)!.name).join(', '),
      staff: [
        ...new Set(a.lines.map((l) => staffById.get(l.employeeId)!.fullName.split(' ')[0])),
      ].join(', '),
    };
    const channel = channelFor(client, client.reminders);
    const write = async (
      event: MessageEvent,
      dedupeKey: string,
      createdAt: Date,
      status: NotificationStatus,
      sendAfter?: Date,
    ) => {
      const template = defaultTemplate(event, channel ?? 'SMS', locale);
      await message({
        customer: client,
        event,
        purpose: 'TRANSACTIONAL',
        channel,
        subject: template.subject ? renderTemplate(template.subject, values) : null,
        body: renderTemplate(template.body, values),
        status: channel ? status : 'SKIPPED',
        dedupeKey,
        createdAt,
        sendAfter,
        branchId: b.id,
        appointmentId: a.id,
      });
    };
    // Confirmations for bookings made in the last fortnight (walk-ins are at the desk already).
    if (a.source !== 'WALK_IN' && a.hold === null && a.createdAt.getTime() >= recent) {
      await write(
        'appointment.confirmation',
        `appointment.confirmation:${a.id}`,
        new Date(a.createdAt.getTime() + 30_000),
        channel ? outcome(channel) : 'SKIPPED',
      );
    }
    // Reminders 24 hours ahead: sent for the last week, waiting for tomorrow's.
    const due = new Date(a.startsAt.getTime() - 24 * 3_600_000);
    if (
      ['BOOKED', 'CONFIRMED', 'CHECKED_IN', 'IN_SERVICE', 'COMPLETED', 'NO_SHOW'].includes(
        a.status,
      ) &&
      a.hold !== 'PENDING' &&
      a.startsAt.getTime() >= now.getTime() - 7 * 86_400_000 &&
      due.getTime() <= now.getTime() + 3_600_000 &&
      due.getTime() > a.createdAt.getTime()
    ) {
      // Quiet hours (21:00–08:00) hold reminders back until morning.
      const dueMinute = toZonedParts(due, TZ).minute;
      const sendAfter =
        dueMinute >= 21 * 60 || dueMinute < 8 * 60
          ? at(
              dueMinute >= 21 * 60
                ? addDays(toZonedParts(due, TZ).date, 1)
                : toZonedParts(due, TZ).date,
              8 * 60,
            )
          : due;
      const capped = new Date(Math.min(sendAfter.getTime(), a.startsAt.getTime() - 30 * 60_000));
      await write(
        'appointment.reminder',
        `appointment.reminder:${a.id}:${a.startsAt.toISOString()}`,
        new Date(due.getTime() - 5 * 60_000),
        capped > now ? 'PENDING' : channel ? outcome(channel) : 'SKIPPED',
        capped,
      );
    }
    if (
      a.status === 'CANCELLED' &&
      a.cancelledAt &&
      a.cancelledAt.getTime() >= recent &&
      a.hold !== 'EXPIRED'
    ) {
      await write(
        'appointment.cancelled',
        `appointment.cancelled:${a.id}`,
        new Date(a.cancelledAt.getTime() + 30_000),
        channel ? outcome(channel) : 'SKIPPED',
      );
    }
  }
  // Expiry notices: the course running out soon.
  const expiring = (packages.get(customer(12).id) ?? []).find(
    (p) => p.expiresOn && p.expiresOn >= today,
  );
  if (expiring) {
    const client = customer(12);
    const channel = channelFor(client, client.reminders);
    const template = defaultTemplate(
      'package.expiring',
      channel ?? 'SMS',
      client.locale ?? 'en-LK',
    );
    const values: TemplateValues = {
      customerName: client.name,
      firstName: firstName(client.name),
      businessName: BUSINESS_NAME,
      itemName: expiring.name,
      date: expiring.expiresOn!,
      branchName: 'Colombo 07',
      branchPhone: branch.get('COL')!.phone,
    };
    await message({
      customer: client,
      event: 'package.expiring',
      purpose: 'TRANSACTIONAL',
      channel,
      subject: template.subject ? renderTemplate(template.subject, values) : null,
      body: renderTemplate(template.body, values),
      status: channel ? 'DELIVERED' : 'SKIPPED',
      dedupeKey: `package.expiring:${expiring.id}:${client.id}`,
      createdAt: past(at(d(-1), 9 * 60)),
    });
  }
  if (offered) {
    const client = customer(13);
    const channel = channelFor(client, client.reminders) ?? 'SMS';
    const template = defaultTemplate('waitlist.slot-available', channel, client.locale ?? 'en-LK');
    const values: TemplateValues = {
      customerName: client.name,
      firstName: firstName(client.name),
      businessName: BUSINESS_NAME,
      branchName: 'Colombo 07',
      branchPhone: branch.get('COL')!.phone,
      date: formatDate(at(d(1), 600), client.locale ?? 'en-LK'),
      services: 'Manicure',
      link: 'https://book.lotus.demo.test/demo-lotus',
    };
    // Offers go out even without appointment-message consent? No: only with it.
    if (channelFor(client, client.reminders)) {
      await message({
        customer: client,
        event: 'waitlist.slot-available',
        purpose: 'TRANSACTIONAL',
        channel,
        subject: template.subject ? renderTemplate(template.subject, values) : null,
        body: renderTemplate(template.body, values),
        status: 'DELIVERED',
        dedupeKey: `waitlist.slot-available:${offered.id}`,
        createdAt: offered.offeredAt!,
        branchId: offered.branchId,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 10. Marketing: segments and campaigns
  // ---------------------------------------------------------------------------

  const segments = new Map<string, string>();
  for (const s of [
    {
      key: 'regulars',
      name: 'Regulars',
      description: 'Three or more visits',
      rules: { minVisits: 3 },
    },
    {
      key: 'lapsed',
      name: 'We miss you',
      description: 'No visit in the last 45 days',
      rules: { lastVisitOlderThanDays: 45 },
    },
    {
      key: 'vip',
      name: 'VIP spenders',
      description: 'LKR 40,000 or more spent',
      rules: { minSpend: '40000.00' },
    },
    {
      key: 'members',
      name: 'Members',
      description: 'Holds a membership today',
      rules: { hasActiveMembership: true },
    },
    {
      key: 'birthdays',
      name: 'Birthdays this month',
      description: 'For the birthday treat',
      rules: { birthdayMonth: Number(today.slice(5, 7)) },
    },
  ]) {
    const row = await tx.customerSegment.create({
      data: {
        tenantId,
        name: s.name,
        description: s.description,
        rules: s.rules,
        createdById: ctx.users.owner.id,
        createdAt: at(addDays(ctx.firstDay, -30), 600),
      },
    });
    segments.set(s.key, row.id);
  }
  await tx.customerSegment.create({
    data: {
      tenantId,
      name: 'Avurudu 2025 promo',
      rules: { createdWithinDays: 90 },
      archivedAt: at(addDays(ctx.firstDay, -60), 600),
      createdById: ctx.users.owner.id,
    },
  });

  const owner = ctx.users.owner;
  // Sent: a WhatsApp offer to regulars who said yes to marketing on WhatsApp.
  const sentOn = d(-9);
  const festive = await tx.campaign.create({
    data: {
      tenantId,
      segmentId: segments.get('regulars')!,
      name: 'December festive glow',
      channel: 'WHATSAPP',
      body: 'Hi {{firstName}}, get party-ready at {{businessName}}: 15% off all facials and makeup until 31 December. Book at book.lotus.demo.test or call us.',
      status: 'SENDING',
      startedAt: at(sentOn, 600),
      createdById: owner.id,
      createdByName: owner.name,
      createdAt: at(addDays(sentOn, -2), 1000),
    },
  });
  const audience = ctx.customers.filter((c) => c.marketing.whatsapp && c.phone);
  let reached = 0;
  let failed = 0;
  for (const client of audience) {
    const status = chance(0.05) ? 'FAILED' : pick(['READ', 'READ', 'DELIVERED'] as const);
    if (status === 'FAILED') failed += 1;
    else reached += 1;
    await message({
      customer: client,
      event: 'campaign',
      purpose: 'MARKETING',
      channel: 'WHATSAPP',
      subject: null,
      body: renderTemplate(festive.body, {
        firstName: firstName(client.name),
        businessName: BUSINESS_NAME,
      }),
      status,
      dedupeKey: `campaign:${festive.id}:${client.id}`,
      createdAt: at(sentOn, 601),
      sendAfter: at(sentOn, 601),
      campaignId: festive.id,
    });
  }
  await tx.campaign.update({
    where: { id: festive.id },
    data: { status: 'SENT', recipientCount: audience.length, completedAt: at(sentOn, 612) },
  });
  staffNotices.push({
    tenantId,
    kind: 'CAMPAIGN_SENT',
    permission: 'marketing.view',
    title: 'Campaign "December festive glow" sent',
    body: `${reached} of ${audience.length} messages sent${failed ? `, ${failed} failed` : ''}.`,
    link: `/marketing?campaign=${festive.id}`,
    dedupeKey: `campaign-sent:${festive.id}`,
    createdAt: at(sentOn, 612),
  });
  await tx.campaign.createMany({
    data: [
      {
        tenantId,
        segmentId: segments.get('vip')!,
        name: 'New Year glow: 20% off facials',
        channel: 'EMAIL',
        subject: 'Start the year glowing, {{firstName}}',
        body: 'Hi {{firstName}},\n\nThank you for a lovely year at {{businessName}}. Book any facial in the first week of January and take 20% off.\n\nSee you soon!',
        status: 'SCHEDULED',
        scheduledAt: at(d(7), 9 * 60),
        createdById: owner.id,
        createdByName: owner.name,
        createdAt: past(at(d(-1), 1100)),
      },
      {
        tenantId,
        segmentId: segments.get('lapsed')!,
        name: 'We miss you',
        channel: 'SMS',
        body: 'Hi {{firstName}}, it has been a while! Here is LKR 1,000 off your next visit at {{businessName}}. Valid this month.',
        status: 'DRAFT',
        createdById: owner.id,
        createdByName: owner.name,
        createdAt: past(at(d(0), 600)),
      },
      {
        tenantId,
        segmentId: segments.get('regulars')!,
        name: 'Poya day closure notice',
        channel: 'SMS',
        body: 'Hi {{firstName}}, {{businessName}} Colombo is closed this Poya day. We reopen the next morning at 9.',
        status: 'CANCELLED',
        scheduledAt: at(d(-20), 8 * 60),
        cancelledAt: at(d(-21), 1500),
        createdById: owner.id,
        createdByName: owner.name,
        createdAt: at(d(-23), 1000),
      },
    ],
  });
  counts.campaigns = 4;

  // ---------------------------------------------------------------------------
  // 11. Staff notices, document numbers
  // ---------------------------------------------------------------------------

  const failedMessages = await tx.notification.count({
    where: { tenantId, status: 'FAILED', createdAt: { gte: at(today, 0) } },
  });
  if (failedMessages) {
    staffNotices.push({
      tenantId,
      kind: 'MESSAGES_FAILING',
      permission: 'notifications.manage',
      title: `${failedMessages} ${failedMessages === 1 ? 'message' : 'messages'} failed today`,
      body: 'Check the numbers on these clients, or resend from the messages page.',
      link: '/messages?status=FAILED',
      dedupeKey: `messages-failing:${today}`,
      createdAt: past(at(today, 12 * 60)),
    });
  }
  const notices = await tx.staffNotification.createManyAndReturn({ data: staffNotices });
  // The owner has caught up on the older ones.
  const readable = notices.filter((n) => n.createdAt.getTime() < now.getTime() - 86_400_000);
  if (readable.length) {
    await tx.staffNotificationRead.createMany({
      data: readable.map((n) => ({
        tenantId,
        notificationId: n.id,
        userId: owner.id,
        readAt: past(new Date(n.createdAt.getTime() + 3 * 3_600_000)),
      })),
    });
  }

  for (const [key, lastNumber] of sequences) {
    const [branchId, documentType] = key.split('|') as [
      string,
      Prisma.DocumentSequenceCreateManyInput['documentType'],
    ];
    await tx.documentSequence.create({ data: { tenantId, branchId, documentType, lastNumber } });
  }

  return counts;
}
