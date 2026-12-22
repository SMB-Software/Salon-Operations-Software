/**
 * Demo data for local development: one fully set-up business, "Lotus Hair &
 * Beauty" (slug `demo-lotus`), with two branches, a login for each role,
 * the service catalogue, staff with rosters and leave, clients with notes and
 * consent, and appointments from about two months ago to ten days ahead
 * (some booked online, with deposits).
 *
 * seed-demo-operations.ts then runs the business on top of that: products,
 * suppliers and stock; checkouts of every completed appointment (invoices,
 * payments, cash drawers, tips, gift vouchers, packages, memberships, loyalty,
 * commissions); expenses; locked payroll runs; messages and campaigns; online
 * bookings and the waitlist.
 *
 *   pnpm --filter @salon/api db:seed:demo            # create (skipped if it exists)
 *   pnpm --filter @salon/api db:seed:demo --reset    # delete the demo business and recreate it
 *
 * Never for production (refuses when NODE_ENV=production). Runs as the
 * migration role, like `prisma db seed`, which must have run first
 * (permission catalog). Only the `demo-lotus` business is ever touched;
 * demo logins (…@lotus.demo.test) are reused if they exist.
 *
 * Appointments are placed relative to today in Asia/Colombo and never
 * overlap for a person or a resource (the database's exclusion constraints
 * would refuse them). A fixed random seed makes every run the same.
 */
import { existsSync } from 'node:fs';
import { hash } from '@node-rs/argon2';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  addDays,
  type AppointmentSource,
  type AppointmentStatus,
  isoWeekday,
  localDate,
  normalizePhone,
  OWNER_ROLE_KEY,
  PERMISSION_CATALOG,
  type ResourceType,
  SYSTEM_TENANT_ROLES,
  toZonedParts,
  zonedTimeToUtc,
} from '@salon/shared';
import { Prisma, PrismaClient } from '../src/generated/prisma/client.js';
import {
  type DemoAppointment,
  type DemoCustomerRow,
  seedOperations,
} from './seed-demo-operations.js';

if (existsSync('.env')) process.loadEnvFile('.env');
if (process.env.NODE_ENV === 'production')
  throw new Error('The demo seed never runs in production');
const url = process.env.MIGRATION_DATABASE_URL;
if (!url) throw new Error('MIGRATION_DATABASE_URL is required to seed');

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
type Tx = Prisma.TransactionClient;

const SLUG = 'demo-lotus';
const TZ = 'Asia/Colombo';
const PASSWORD = process.env.DEMO_PASSWORD ?? 'Lotus-Demo-2026';
const RESET = process.argv.includes('--reset');
// Long enough that the two previous calendar months have sales (payroll runs, reports).
const PAST_DAYS = 60;
const FUTURE_DAYS = 10;

// --- Deterministic randomness ----------------------------------------------------

let state = 20261220;
const random = () => {
  // mulberry32
  state = (state + 0x6d2b79f5) | 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
const chance = (p: number) => random() < p;

// --- The business ----------------------------------------------------------------------

const BRANCHES = [
  {
    code: 'COL',
    name: 'Colombo 07',
    phone: '+94112345678',
    addressLine1: '42 Ward Place',
    city: 'Colombo',
    // ISO weekday → [open, close] in minutes; missing = closed.
    hours: {
      1: [540, 1140],
      2: [540, 1140],
      3: [540, 1140],
      4: [540, 1140],
      5: [540, 1140],
      6: [540, 1140],
      7: [600, 960],
    },
  },
  {
    code: 'KDY',
    name: 'Kandy',
    phone: '+94812223344',
    addressLine1: '15 Peradeniya Road',
    city: 'Kandy',
    hours: {
      2: [570, 1110],
      3: [570, 1110],
      4: [570, 1110],
      5: [570, 1110],
      6: [570, 1110],
      7: [570, 1050],
    },
  },
] as const;
type BranchCode = (typeof BRANCHES)[number]['code'];

const USERS = [
  {
    email: 'owner@lotus.demo.test',
    fullName: 'Dilani Perera',
    role: OWNER_ROLE_KEY,
    branches: 'ALL',
  },
  {
    email: 'manager.kandy@lotus.demo.test',
    fullName: 'Ruwan Jayasinghe',
    role: 'branch-manager',
    branches: ['KDY'],
  },
  {
    email: 'reception@lotus.demo.test',
    fullName: 'Sanduni Fernando',
    role: 'receptionist',
    branches: ['COL'],
  },
  {
    email: 'kumari@lotus.demo.test',
    fullName: 'Kumari Silva',
    role: 'beautician',
    branches: ['COL'],
  },
  {
    email: 'accounts@lotus.demo.test',
    fullName: 'Nimali de Silva',
    role: 'accountant',
    branches: 'ALL',
  },
] as const;

const CATEGORIES = ['Hair', 'Colour', 'Nails', 'Skin & face', 'Bridal & makeup', 'Spa'] as const;

interface ServiceDef {
  key: string;
  name: string;
  category: (typeof CATEGORIES)[number];
  minutes: number;
  price: number;
  /** Kandy price (and optionally duration) when different. */
  kandy?: { price: number; minutes?: number };
  /** Resource names (any branch) the service needs one of. */
  needs?: readonly string[];
  description?: string;
}

const SERVICES: readonly ServiceDef[] = [
  {
    key: 'ladies-cut',
    name: "Ladies' haircut",
    category: 'Hair',
    minutes: 45,
    price: 3500,
    kandy: { price: 3000 },
  },
  {
    key: 'gents-cut',
    name: "Gents' haircut",
    category: 'Hair',
    minutes: 30,
    price: 1800,
    kandy: { price: 1500 },
  },
  { key: 'blow-dry', name: 'Blow-dry', category: 'Hair', minutes: 30, price: 2500 },
  {
    key: 'hair-spa',
    name: 'Hair spa treatment',
    category: 'Hair',
    minutes: 60,
    price: 6500,
    description: 'Deep conditioning with scalp massage.',
  },
  { key: 'root-touch', name: 'Root touch-up', category: 'Colour', minutes: 60, price: 7500 },
  {
    key: 'global-colour',
    name: 'Global colour',
    category: 'Colour',
    minutes: 120,
    price: 14500,
    kandy: { price: 13000 },
  },
  { key: 'highlights', name: 'Highlights', category: 'Colour', minutes: 150, price: 18500 },
  { key: 'manicure', name: 'Manicure', category: 'Nails', minutes: 45, price: 3000 },
  {
    key: 'pedicure',
    name: 'Pedicure',
    category: 'Nails',
    minutes: 60,
    price: 4000,
    needs: ['Pedicure chair'],
  },
  { key: 'gel-polish', name: 'Gel polish', category: 'Nails', minutes: 45, price: 3500 },
  {
    key: 'facial',
    name: 'Classic facial',
    category: 'Skin & face',
    minutes: 60,
    price: 7000,
    kandy: { price: 6500 },
    needs: ['Treatment room 1', 'Treatment room 2', 'Treatment room'],
  },
  {
    key: 'bright-facial',
    name: 'Brightening facial',
    category: 'Skin & face',
    minutes: 75,
    price: 9500,
    needs: ['Treatment room 1', 'Treatment room 2', 'Treatment room'],
  },
  { key: 'threading', name: 'Eyebrow threading', category: 'Skin & face', minutes: 15, price: 800 },
  {
    key: 'bridal',
    name: 'Bridal makeup',
    category: 'Bridal & makeup',
    minutes: 150,
    price: 45000,
    needs: ['Bridal suite'],
    description: 'Includes a trial session booked separately.',
  },
  {
    key: 'party-makeup',
    name: 'Party makeup',
    category: 'Bridal & makeup',
    minutes: 60,
    price: 9000,
  },
  {
    key: 'massage',
    name: 'Head & shoulder massage',
    category: 'Spa',
    minutes: 30,
    price: 3500,
    needs: ['Treatment room 1', 'Treatment room 2', 'Treatment room'],
  },
];

const ADDONS: readonly [string, string][] = [
  ['ladies-cut', 'blow-dry'],
  ['ladies-cut', 'hair-spa'],
  ['manicure', 'gel-polish'],
  ['facial', 'threading'],
  ['global-colour', 'blow-dry'],
];

const RESOURCES: readonly { branch: BranchCode; name: string; type: ResourceType }[] = [
  { branch: 'COL', name: 'Treatment room 1', type: 'ROOM' },
  { branch: 'COL', name: 'Treatment room 2', type: 'ROOM' },
  { branch: 'COL', name: 'Pedicure chair', type: 'CHAIR' },
  { branch: 'COL', name: 'Bridal suite', type: 'ROOM' },
  { branch: 'KDY', name: 'Treatment room', type: 'ROOM' },
  { branch: 'KDY', name: 'Pedicure chair', type: 'CHAIR' },
];

interface StaffDef {
  fullName: string;
  branch: BranchCode;
  jobTitle: string;
  skills: readonly string[];
  /** ISO weekday → shifts [start, end] in minutes. */
  week: Record<number, readonly (readonly [number, number])[]>;
  login?: string;
  phone: string;
}

const STAFF: readonly StaffDef[] = [
  {
    fullName: 'Kumari Silva',
    branch: 'COL',
    jobTitle: 'Senior stylist',
    skills: ['ladies-cut', 'blow-dry', 'hair-spa', 'root-touch', 'global-colour', 'highlights'],
    week: {
      1: [[540, 1080]],
      2: [[540, 1080]],
      4: [[540, 1080]],
      5: [[540, 1080]],
      6: [[540, 1140]],
      7: [[600, 960]],
    },
    login: 'kumari@lotus.demo.test',
    phone: '0700001001',
  },
  {
    fullName: 'Nuwan Rathnayake',
    branch: 'COL',
    jobTitle: 'Barber & stylist',
    skills: ['gents-cut', 'ladies-cut', 'blow-dry'],
    // A split shift on Saturdays.
    week: {
      1: [[600, 1140]],
      2: [[600, 1140]],
      3: [[600, 1140]],
      5: [[600, 1140]],
      6: [
        [540, 780],
        [840, 1140],
      ],
    },
    phone: '0700001002',
  },
  {
    fullName: 'Ishara Wickramasinghe',
    branch: 'COL',
    jobTitle: 'Nail technician',
    skills: ['manicure', 'pedicure', 'gel-polish'],
    week: {
      1: [[540, 1080]],
      2: [[540, 1080]],
      3: [[540, 1080]],
      4: [[540, 1080]],
      6: [[540, 1080]],
    },
    phone: '0700001003',
  },
  {
    fullName: 'Tharushi Bandara',
    branch: 'COL',
    jobTitle: 'Beauty therapist',
    skills: ['facial', 'bright-facial', 'threading', 'bridal', 'party-makeup', 'massage'],
    week: {
      2: [[540, 1080]],
      3: [[540, 1080]],
      4: [[540, 1080]],
      5: [[540, 1080]],
      6: [[540, 1140]],
      7: [[600, 960]],
    },
    phone: '0700001004',
  },
  {
    fullName: 'Chamari Herath',
    branch: 'KDY',
    jobTitle: 'Stylist',
    skills: ['ladies-cut', 'gents-cut', 'blow-dry', 'hair-spa', 'root-touch', 'global-colour'],
    week: {
      2: [[570, 1080]],
      3: [[570, 1080]],
      4: [[570, 1080]],
      5: [[570, 1110]],
      6: [[570, 1110]],
    },
    phone: '0700001005',
  },
  {
    fullName: 'Dinithi Gunawardena',
    branch: 'KDY',
    jobTitle: 'Therapist',
    skills: ['facial', 'bright-facial', 'threading', 'manicure', 'pedicure', 'massage'],
    week: {
      3: [[570, 1110]],
      4: [[570, 1110]],
      5: [[570, 1110]],
      6: [[570, 1110]],
      7: [[570, 1050]],
    },
    phone: '0700001006',
  },
];

const FIRST = [
  'Amaya',
  'Nadeesha',
  'Hiruni',
  'Sachini',
  'Tharindu',
  'Kavindi',
  'Dulani',
  'Ishani',
  'Malsha',
  'Ravindu',
  'Shehani',
  'Piumi',
  'Dinuka',
  'Oshadi',
  'Nethmi',
  'Lakmini',
  'Chathura',
  'Yasodha',
  'Sewwandi',
  'Kasun',
  'Anjali',
  'Thilini',
  'Rashmi',
  'Gayani',
  'Priyanka',
  'Fathima',
  'Shalini',
  'Meena',
  'Harsha',
  'Nirosha',
];
const LAST = [
  'Perera',
  'Fernando',
  'de Silva',
  'Jayawardena',
  'Wijesinghe',
  'Karunaratne',
  'Dissanayake',
  'Senanayake',
  'Ranasinghe',
  'Abeysekera',
  'Weerasinghe',
  'Mendis',
  'Gunasekara',
  'Rajapaksa',
  'Samarasinghe',
  'Hettiarachchi',
  'Nanayakkara',
  'Wickramaratne',
  'Liyanage',
  'Ekanayake',
  'Peiris',
  'Cooray',
  'Rodrigo',
  'Kumaran',
  'Nazeer',
  'Sivakumar',
  'Rajendran',
  'Bandara',
  'Herath',
  'Amarasinghe',
];
const CITIES = [
  'Colombo',
  'Dehiwala',
  'Nugegoda',
  'Rajagiriya',
  'Kandy',
  'Peradeniya',
  'Battaramulla',
  'Mount Lavinia',
];
const ALLERGIES = [
  'Latex',
  'Sensitive to PPD hair dye: patch test first',
  'Fragrance-free products only',
  'Nut oils',
];
const NOTES = [
  'Prefers a quiet chair away from the door.',
  'Colour formula: 6.3 + 7.43, 20 vol, 35 min.',
  'Likes a short fringe; ask before taking length off.',
  'Usually books Saturday mornings.',
  'Sensitive scalp: use the gentle shampoo.',
  'Bridal trial done; wedding on the 14th next month.',
];

// --- Helpers --------------------------------------------------------------------------------

const dateColumn = (date: string) => new Date(`${date}T00:00:00Z`);
const at = (date: string, minute: number) => zonedTimeToUtc(date, minute, TZ);
const minutesFromNow = (date: string, minute: number) =>
  (at(date, minute).getTime() - Date.now()) / 60_000;
const free = (busy: { start: number; end: number }[], start: number, end: number) =>
  busy.every((b) => end <= b.start || start >= b.end);

/**
 * Guard triggers that refuse deleting what the demo creates (locked payroll
 * runs, lines of sent purchase orders) or the update that breaks the
 * invoice ⇄ membership cycle. Switched off inside the reset transaction only
 * (ALTER TABLE is transactional; the migration role owns the tables).
 */
const RESET_GUARDS: readonly [table: string, trigger: string][] = [
  ['invoices', 'invoices_guard_update'],
  ['payroll_periods', 'payroll_periods_guard'],
  ['payrolls', 'payrolls_guard'],
  ['payroll_items', 'payroll_items_guard'],
  ['purchase_order_items', 'purchase_order_items_guard'],
];

async function deleteDemoTenant(tenantId: string): Promise<void> {
  // Child tables first; audit_logs are append-only and stay (they have no FK to tenants).
  const where = { where: { tenantId } };
  // Ledgers that point at their own rows: reversals go before what they reverse.
  const reversals = { where: { tenantId, reversesId: { not: null } } };
  await prisma.$transaction(
    async (tx) => {
      for (const [table, trigger] of RESET_GUARDS) {
        await tx.$executeRawUnsafe(`ALTER TABLE "${table}" DISABLE TRIGGER "${trigger}"`);
      }
      // Phase 8–9: messages, marketing, online booking, waitlist.
      await tx.staffNotificationRead.deleteMany(where);
      await tx.staffNotification.deleteMany(where);
      await tx.messageDelivery.deleteMany(where);
      await tx.notification.deleteMany(where);
      await tx.campaign.deleteMany(where);
      await tx.customerSegment.deleteMany(where);
      await tx.notificationTemplate.deleteMany(where);
      await tx.notificationSetting.deleteMany(where);
      await tx.outboxEvent.deleteMany(where);
      await tx.waitlistEntry.deleteMany(where);
      // Ledgers on invoices and payments.
      await tx.loyaltyTransaction.deleteMany(reversals);
      await tx.loyaltyTransaction.deleteMany(where);
      await tx.giftVoucherTransaction.deleteMany(where);
      await tx.packageUsage.deleteMany(reversals);
      await tx.packageUsage.deleteMany(where);
      await tx.commission.deleteMany(reversals);
      await tx.commission.deleteMany(where);
      // Payroll.
      await tx.payrollItem.deleteMany(where);
      await tx.payroll.deleteMany(where);
      await tx.payrollPeriod.deleteMany(where);
      await tx.employeeAdvance.deleteMany(where);
      await tx.salaryStructureItem.deleteMany(where);
      await tx.salaryStructure.deleteMany(where);
      await tx.payrollContributionRule.deleteMany(where);
      await tx.commissionRuleTier.deleteMany(where);
      await tx.commissionRule.deleteMany(where);
      // Stock.
      await tx.stockMovement.deleteMany(reversals);
      await tx.stockMovement.deleteMany(where);
      await tx.stockBalance.deleteMany(where);
      await tx.stockTransferItem.deleteMany(where);
      await tx.stockTransfer.deleteMany(where);
      await tx.stockAdjustment.deleteMany(where);
      await tx.goodsReceiptItem.deleteMany(where);
      await tx.goodsReceipt.deleteMany(where);
      await tx.purchaseOrderItem.deleteMany(where);
      await tx.purchaseOrder.deleteMany(where);
      await tx.supplier.deleteMany(where);
      await tx.serviceRecipeItem.deleteMany(where);
      // Sales.
      await tx.payment.deleteMany({ where: { tenantId, reversesPaymentId: { not: null } } });
      await tx.payment.deleteMany(where);
      await tx.creditNoteItem.deleteMany(where);
      await tx.creditNote.deleteMany(where);
      await tx.invoiceTax.deleteMany(where);
      await tx.invoiceTip.deleteMany(where);
      await tx.giftVoucher.deleteMany(where);
      await tx.invoice.updateMany({ where: { tenantId }, data: { customerMembershipId: null } });
      await tx.customerPackageItem.deleteMany(where);
      await tx.customerPackage.deleteMany(where);
      await tx.customerMembership.deleteMany(where);
      await tx.invoiceItem.deleteMany(where);
      await tx.invoice.deleteMany(where);
      await tx.bookingDeposit.deleteMany(where);
      await tx.onlineBooking.deleteMany(where);
      await tx.cashDrawerMovement.deleteMany(where);
      await tx.cashDrawerSession.deleteMany(where);
      await tx.documentSequence.deleteMany(where);
      await tx.idempotencyKey.deleteMany(where);
      await tx.taxRate.deleteMany(where);
      await tx.paymentMethod.deleteMany(where);
      // Catalogues and settings of Phases 5–9.
      await tx.packageService.deleteMany(where);
      await tx.servicePackage.deleteMany(where);
      await tx.membershipPlan.deleteMany(where);
      await tx.loyaltyProgram.deleteMany(where);
      await tx.productBatch.deleteMany(where);
      await tx.product.deleteMany(where);
      await tx.productCategory.deleteMany(where);
      await tx.inventorySetting.deleteMany(where);
      await tx.expenseAttachment.deleteMany(where);
      await tx.expense.deleteMany(where);
      await tx.expenseCategory.deleteMany(where);
      await tx.onlineBookingService.deleteMany(where);
      await tx.onlineBookingSetting.deleteMany(where);
      await deleteCoreData(tx, tenantId);
      // Run the deferred checks queued by the deletes now: a table with pending
      // trigger events can't be altered.
      await tx.$executeRawUnsafe('SET CONSTRAINTS ALL IMMEDIATE');
      for (const [table, trigger] of RESET_GUARDS) {
        await tx.$executeRawUnsafe(`ALTER TABLE "${table}" ENABLE TRIGGER "${trigger}"`);
      }
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
}

/** Phases 1–2: the business, its people, catalogue, clients and diary. */
async function deleteCoreData(tx: Tx, tenantId: string): Promise<void> {
  const where = { where: { tenantId } };
  await tx.appointmentStatusHistory.deleteMany(where);
  await tx.appointmentLine.deleteMany(where);
  await tx.appointment.deleteMany(where);
  await tx.employeeAttendance.deleteMany(where);
  await tx.employeeLeave.deleteMany(where);
  await tx.employeeShift.deleteMany(where);
  await tx.employeeService.deleteMany(where);
  await tx.employee.deleteMany(where);
  await tx.serviceResource.deleteMany(where);
  await tx.serviceAddon.deleteMany(where);
  await tx.serviceBranchPrice.deleteMany(where);
  await tx.service.deleteMany(where);
  await tx.serviceCategory.deleteMany(where);
  await tx.resource.deleteMany(where);
  await tx.customerNote.deleteMany(where);
  await tx.customer.updateMany({ where: { tenantId }, data: { mergedIntoId: null } });
  await tx.customer.deleteMany(where);
  await tx.branchClosure.deleteMany(where);
  await tx.branchBusinessHours.deleteMany(where);
  await tx.userRole.deleteMany(where);
  await tx.rolePermission.deleteMany(where);
  await tx.role.deleteMany(where);
  await tx.membershipBranch.deleteMany(where);
  await tx.tenantMembership.deleteMany(where);
  await tx.branchSetting.deleteMany(where);
  await tx.branch.deleteMany(where);
  await tx.businessSetting.deleteMany(where);
  await tx.tenant.deleteMany({ where: { id: tenantId } });
}

// --- Seed ------------------------------------------------------------------------------------

async function main(): Promise<void> {
  const existing = await prisma.tenant.findUnique({ where: { slug: SLUG } });
  if (existing && !RESET) {
    console.warn(
      `Demo business "${existing.name}" already exists (slug ${SLUG}). Run with --reset to recreate it.`,
    );
    return;
  }
  if (existing) {
    await deleteDemoTenant(existing.id);
    console.warn('Deleted the previous demo business.');
  }

  const catalog = await prisma.permission.findMany({ where: { scope: 'TENANT' } });
  const tenantKeys = PERMISSION_CATALOG.filter((p) => p.scope === 'TENANT').map((p) => p.key);
  const permissionId = new Map(catalog.map((p) => [p.key, p.id]));
  const missing = tenantKeys.filter((k) => !permissionId.has(k));
  if (missing.length)
    throw new Error(
      `Permission catalog not seeded (missing ${missing.join(', ')}). Run pnpm db:seed first.`,
    );

  // Logins are global: reuse them across resets, so passwords and sessions survive.
  const passwordHash = await hash(PASSWORD, { memoryCost: 19_456, timeCost: 2, parallelism: 1 });
  const userIds = new Map<string, string>();
  for (const u of USERS) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      create: {
        email: u.email,
        fullName: u.fullName,
        passwordHash,
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        passwordChangedAt: new Date(),
      },
      update: {},
    });
    userIds.set(u.email, user.id);
  }
  const ownerId = userIds.get(USERS[0].email)!;
  const receptionist = { id: userIds.get('reception@lotus.demo.test')!, name: 'Sanduni Fernando' };

  const today = localDate(new Date(), TZ);
  const started = Date.now();
  const counts = await prisma.$transaction(
    async (tx) =>
      seedBusiness(tx, { today, ownerId, receptionist, userIds, permissionId, tenantKeys }),
    { timeout: 600_000, maxWait: 10_000 },
  );
  const ops = counts.operations;

  console.warn(
    [
      `Seeded "Lotus Hair & Beauty" (slug ${SLUG}) in ${Math.round((Date.now() - started) / 1000)} s:`,
      `  ${counts.branches} branches, ${counts.services} services, ${counts.resources} resources,`,
      `  ${counts.staff} staff, ${counts.customers} clients, ${counts.appointments} appointments (${today} ±)`,
      `  ${ops.invoices} invoices, ${ops.payments} payments, ${ops.drawerSessions} cash drawer sessions,`,
      `  ${ops.products} products, ${ops.stockMovements} stock movements, ${ops.purchaseOrders} purchase orders,`,
      `  ${ops.commissions} commission entries, ${ops.payrollRuns} payroll runs, ${ops.expenses} expenses,`,
      `  ${ops.packagesSold} packages and ${ops.membershipsSold} memberships sold, ${ops.giftVouchers} gift vouchers,`,
      `  ${ops.onlineBookings} online bookings, ${ops.waitlist} waitlist entries,`,
      `  ${ops.notifications} client messages, ${ops.campaigns} campaigns`,
      '',
      `Sign in with any of these (password ${process.env.DEMO_PASSWORD ? 'from DEMO_PASSWORD' : PASSWORD}):`,
      ...USERS.map(
        (u) =>
          `  ${u.email.padEnd(32)} ${u.role}${u.branches === 'ALL' ? '' : ` (${u.branches.join(', ')})`}`,
      ),
    ].join('\n'),
  );
}

async function seedBusiness(
  tx: Tx,
  ctx: {
    today: string;
    ownerId: string;
    receptionist: { id: string; name: string };
    userIds: Map<string, string>;
    permissionId: Map<string, string>;
    tenantKeys: readonly string[];
  },
) {
  const { today } = ctx;

  // Tenant, settings, roles: the same shape onboarding creates.
  const tenant = await tx.tenant.create({
    data: {
      name: 'Lotus Hair & Beauty',
      slug: SLUG,
      countryCode: 'LK',
      currencyCode: 'LKR',
      timezone: TZ,
      defaultLocale: 'en-LK',
    },
  });
  const tenantId = tenant.id;
  await tx.businessSetting.create({
    data: {
      tenantId,
      email: 'hello@lotus.demo.test',
      phone: '+94112345678',
      addressLine1: '42 Ward Place',
      city: 'Colombo',
      invoicePrefix: 'LHB',
      // A percentage: 10.0000 = 10%.
      serviceChargeRate: new Prisma.Decimal('10.0000'),
      updatedById: ctx.ownerId,
    },
  });
  const roleIds = new Map<string, string>();
  for (const definition of SYSTEM_TENANT_ROLES) {
    const role = await tx.role.create({
      data: {
        tenantId,
        key: definition.key,
        name: definition.name,
        description: definition.description,
        isSystem: true,
      },
    });
    const keys: readonly string[] =
      definition.permissions === 'ALL' ? ctx.tenantKeys : definition.permissions;
    await tx.rolePermission.createMany({
      data: keys.map((key) => ({
        tenantId,
        roleId: role.id,
        permissionId: ctx.permissionId.get(key)!,
      })),
    });
    roleIds.set(definition.key, role.id);
  }

  // Branches, opening hours, a closure.
  const branchId = new Map<BranchCode, string>();
  for (const b of BRANCHES) {
    const branch = await tx.branch.create({
      data: {
        tenantId,
        code: b.code,
        name: b.name,
        phone: b.phone,
        addressLine1: b.addressLine1,
        city: b.city,
      },
    });
    branchId.set(b.code, branch.id);
    await tx.branchBusinessHours.createMany({
      data: Object.entries(b.hours).map(([weekday, [openMinute, closeMinute]]) => ({
        tenantId,
        branchId: branch.id,
        weekday: Number(weekday),
        openMinute,
        closeMinute,
      })),
    });
  }
  const closureDate = addDays(today, 6);
  await tx.branchClosure.create({
    data: {
      tenantId,
      branchId: branchId.get('KDY')!,
      date: dateColumn(closureDate),
      reason: 'Staff training day',
    },
  });

  // Members and their roles.
  for (const u of USERS) {
    const userId = ctx.userIds.get(u.email)!;
    await tx.tenantMembership.create({
      data: {
        tenantId,
        userId,
        status: 'ACTIVE',
        allBranches: u.branches === 'ALL',
        invitedAt: u.role === OWNER_ROLE_KEY ? null : new Date(),
        joinedAt: new Date(),
      },
    });
    if (u.branches !== 'ALL') {
      await tx.membershipBranch.createMany({
        data: u.branches.map((code) => ({ tenantId, userId, branchId: branchId.get(code)! })),
      });
    }
    await tx.userRole.create({
      data: {
        tenantId,
        userId,
        roleId: roleIds.get(u.role)!,
        assignedById: u.role === OWNER_ROLE_KEY ? null : ctx.ownerId,
      },
    });
  }

  // Resources, categories, services.
  const resources: { id: string; name: string; branch: BranchCode }[] = [];
  for (const r of RESOURCES) {
    const row = await tx.resource.create({
      data: { tenantId, branchId: branchId.get(r.branch)!, name: r.name, type: r.type },
    });
    resources.push({ id: row.id, name: r.name, branch: r.branch });
  }
  const categoryId = new Map<string, string>();
  for (const [i, name] of CATEGORIES.entries()) {
    categoryId.set(
      name,
      (await tx.serviceCategory.create({ data: { tenantId, name, sortOrder: i } })).id,
    );
  }
  const services = new Map<string, ServiceDef & { id: string }>();
  for (const [i, s] of SERVICES.entries()) {
    const row = await tx.service.create({
      data: {
        tenantId,
        categoryId: categoryId.get(s.category)!,
        name: s.name,
        description: s.description ?? null,
        durationMinutes: s.minutes,
        price: new Prisma.Decimal(s.price),
        sortOrder: i,
      },
    });
    services.set(s.key, { ...s, id: row.id });
    if (s.kandy) {
      await tx.serviceBranchPrice.create({
        data: {
          tenantId,
          serviceId: row.id,
          branchId: branchId.get('KDY')!,
          price: new Prisma.Decimal(s.kandy.price),
          durationMinutes: s.kandy.minutes ?? null,
        },
      });
    }
    const needed = resources.filter((r) => s.needs?.includes(r.name));
    if (needed.length) {
      await tx.serviceResource.createMany({
        data: needed.map((r) => ({ tenantId, serviceId: row.id, resourceId: r.id })),
      });
    }
  }
  await tx.serviceAddon.createMany({
    data: ADDONS.map(([parent, child]) => ({
      tenantId,
      serviceId: services.get(parent)!.id,
      addonServiceId: services.get(child)!.id,
    })),
  });

  // Staff, skills, weekly shifts, one dated shift, leave.
  const staff: (StaffDef & { id: string })[] = [];
  for (const [i, s] of STAFF.entries()) {
    const row = await tx.employee.create({
      data: {
        tenantId,
        branchId: branchId.get(s.branch)!,
        userId: s.login ? ctx.userIds.get(s.login)! : null,
        fullName: s.fullName,
        jobTitle: s.jobTitle,
        phone: normalizePhone(s.phone, 'LK'),
        hiredOn: dateColumn(addDays(today, -400 - i * 90)),
        sortOrder: i,
      },
    });
    staff.push({ ...s, id: row.id });
    await tx.employeeService.createMany({
      data: s.skills.map((key) => ({
        tenantId,
        employeeId: row.id,
        serviceId: services.get(key)!.id,
      })),
    });
    await tx.employeeShift.createMany({
      data: Object.entries(s.week).flatMap(([weekday, ranges]) =>
        ranges.map(([startMinute, endMinute]) => ({
          tenantId,
          employeeId: row.id,
          branchId: branchId.get(s.branch)!,
          weekday: Number(weekday),
          startMinute,
          endMinute,
        })),
      ),
    });
  }
  // Ishara covers next Sunday morning (a dated shift replaces her weekly rules that day).
  const ishara = staff.find((s) => s.fullName.startsWith('Ishara'))!;
  const nextSunday = Array.from({ length: 7 }, (_, i) => addDays(today, i + 1)).find(
    (d) => isoWeekday(d) === 7,
  )!;
  await tx.employeeShift.create({
    data: {
      tenantId,
      employeeId: ishara.id,
      branchId: branchId.get('COL')!,
      date: dateColumn(nextSunday),
      startMinute: 600,
      endMinute: 840,
    },
  });
  // Chamari is on annual leave in three days, for two days.
  const chamari = staff.find((s) => s.fullName.startsWith('Chamari'))!;
  const leaveFrom = addDays(today, 3);
  const leave = { start: at(leaveFrom, 0), end: at(addDays(leaveFrom, 2), 0) };
  await tx.employeeLeave.create({
    data: {
      tenantId,
      employeeId: chamari.id,
      type: 'ANNUAL',
      startsAt: leave.start,
      endsAt: leave.end,
      reason: 'Family wedding',
      createdById: ctx.ownerId,
    },
  });

  /** Working ranges for a person on a date (dated rules replace weekly ones; leave and closures remove the day). */
  const workingOn = (
    s: (typeof staff)[number],
    date: string,
  ): readonly (readonly [number, number])[] => {
    if (s.branch === 'KDY' && date === closureDate) return [];
    if (s.id === chamari.id && date >= leaveFrom && date < addDays(leaveFrom, 2)) return [];
    if (s.id === ishara.id && date === nextSunday) return [[600, 840]];
    return s.week[isoWeekday(date)] ?? [];
  };

  // Clients, with a duplicate pair left unmerged to demo merging.
  const customers: DemoCustomerRow[] = [];
  for (let i = 0; i < 40; i += 1) {
    const first = FIRST[i % FIRST.length]!;
    const last = LAST[(i * 7) % LAST.length]!;
    const fullName = `${first} ${last}`;
    const consent = { sms: chance(0.6), whatsapp: chance(0.5), email: chance(0.3) };
    // Appointment messages: most clients say yes at the desk; a few never do.
    const reminders =
      i % 9 === 4
        ? { sms: false, whatsapp: false, email: false }
        : { sms: chance(0.7), whatsapp: chance(0.75), email: chance(0.4) };
    const row = await tx.customer.create({
      data: {
        tenantId,
        fullName,
        // 070 0002 xxx: well-formed Sri Lankan mobiles reserved for this demo data set.
        phone: normalizePhone(`070000${String(2000 + i).padStart(4, '0')}`, 'LK'),
        email: chance(0.6)
          ? `${first}.${last}`.toLowerCase().replace(/[^a-z.]/g, '') + `${i}@example.com`
          : null,
        gender: chance(0.85) ? 'FEMALE' : pick(['MALE', 'OTHER'] as const),
        dateOfBirth: chance(0.5)
          ? dateColumn(
              `${1970 + Math.floor(random() * 35)}-0${1 + Math.floor(random() * 9)}-1${Math.floor(random() * 9)}`,
            )
          : null,
        city: pick(CITIES),
        allergies: chance(0.12) ? pick(ALLERGIES) : null,
        preferredLocale: i % 11 === 3 ? 'si-LK' : i % 13 === 7 ? 'ta-LK' : null,
        marketingSms: consent.sms,
        marketingWhatsapp: consent.whatsapp,
        marketingEmail: consent.email,
        remindersSms: reminders.sms,
        remindersWhatsapp: reminders.whatsapp,
        remindersEmail: reminders.email,
        consentUpdatedAt: Object.values({ ...consent, ...reminders }).some(Boolean)
          ? at(addDays(today, -PAST_DAYS - 20 - i), 660)
          : null,
        createdById: ctx.receptionist.id,
        // Every profile exists before the appointment history starts.
        createdAt: at(addDays(today, -PAST_DAYS - 300 + i * 6), 600),
      },
    });
    customers.push({
      id: row.id,
      name: fullName,
      phone: row.phone,
      email: row.email,
      locale: row.preferredLocale,
      marketing: consent,
      reminders,
      dateOfBirth: row.dateOfBirth,
    });
    if (chance(0.3)) {
      await tx.customerNote.create({
        data: {
          tenantId,
          customerId: row.id,
          body: pick(NOTES),
          pinned: chance(0.4),
          authorUserId: ctx.receptionist.id,
          authorName: ctx.receptionist.name,
        },
      });
    }
  }
  await tx.customer.create({
    data: {
      tenantId,
      // Same mobile as Amaya Perera, entered again at the desk: a duplicate to merge.
      fullName: 'Amaya P.',
      phone: customers[0]!.phone,
      email: 'amaya.p@example.com',
      allergies: 'Latex',
      createdById: ctx.receptionist.id,
    },
  });

  // Appointments: place lines without overlaps per person and per resource.
  const busy = new Map<string, { start: number; end: number }[]>(); // key: `${date}|${id}`
  const busyFor = (date: string, id: string) => {
    const key = `${date}|${id}`;
    let list = busy.get(key);
    if (!list) busy.set(key, (list = []));
    return list;
  };
  const durationAt = (s: ServiceDef, branch: BranchCode) =>
    branch === 'KDY' ? (s.kandy?.minutes ?? s.minutes) : s.minutes;
  const priceAt = (s: ServiceDef, branch: BranchCode) =>
    branch === 'KDY' ? (s.kandy?.price ?? s.price) : s.price;

  interface Planned {
    branch: BranchCode;
    date: string;
    customerId: string | null;
    guestName: string | null;
    source: AppointmentSource;
    notes: string | null;
    /** Online bookings whose deposit is still awaited, or whose hold ran out. */
    hold?: 'PENDING' | 'EXPIRED';
    lines: {
      serviceKey: string;
      employeeId: string;
      resourceId: string | null;
      start: number;
      end: number;
    }[];
  }
  const planned: Planned[] = [];

  /** Reserve the lines if every person and resource is free; null when not. */
  const reserve = (
    date: string,
    branch: BranchCode,
    wanted: { serviceKey: string; employee: (typeof staff)[number]; start: number }[],
  ): Planned['lines'] | null => {
    const lines: Planned['lines'] = [];
    for (const w of wanted) {
      const service = services.get(w.serviceKey)!;
      const end = w.start + durationAt(service, branch);
      const shifts = workingOn(w.employee, date);
      if (!shifts.some(([s, e]) => w.start >= s && end <= e)) return null;
      if (!free(busyFor(date, w.employee.id), w.start, end)) return null;
      if (
        lines.some((l) => l.employeeId === w.employee.id && !(end <= l.start || w.start >= l.end))
      )
        return null;
      let resourceId: string | null = null;
      if (service.needs?.length) {
        const candidate = resources.find(
          (r) =>
            r.branch === branch &&
            service.needs!.includes(r.name) &&
            free(busyFor(date, r.id), w.start, end) &&
            !lines.some((l) => l.resourceId === r.id && !(end <= l.start || w.start >= l.end)),
        );
        if (!candidate) return null;
        resourceId = candidate.id;
      }
      lines.push({
        serviceKey: w.serviceKey,
        employeeId: w.employee.id,
        resourceId,
        start: w.start,
        end,
      });
    }
    for (const l of lines) {
      busyFor(date, l.employeeId).push({ start: l.start, end: l.end });
      if (l.resourceId) busyFor(date, l.resourceId).push({ start: l.start, end: l.end });
    }
    return lines;
  };

  const kumari = staff.find((s) => s.fullName.startsWith('Kumari'))!;
  const tharushi = staff.find((s) => s.fullName.startsWith('Tharushi'))!;
  const amaya = customers[0]!;

  // Showcase bookings first, so the random fill works around them.
  const showcase: {
    date: string;
    customerId: string;
    notes: string | null;
    wanted: { serviceKey: string; employee: (typeof staff)[number]; start: number }[];
  }[] = [];
  const firstWorkday = (from: number, who: (typeof staff)[number][]) =>
    Array.from({ length: 10 }, (_, i) => addDays(today, from + i)).find((d) =>
      who.every((s) => workingOn(s, d).length),
    );
  const bridalDay = firstWorkday(2, [kumari, tharushi]);
  if (bridalDay) {
    showcase.push({
      date: bridalDay,
      customerId: customers[5]!.id,
      notes: 'Bridal party: makeup and hair together.',
      wanted: [
        { serviceKey: 'bridal', employee: tharushi, start: 600 },
        { serviceKey: 'ladies-cut', employee: kumari, start: 750 },
        { serviceKey: 'blow-dry', employee: kumari, start: 795 },
      ],
    });
  }
  const amayaDay = firstWorkday(1, [kumari, ishara]);
  if (amayaDay) {
    showcase.push({
      date: amayaDay,
      customerId: amaya.id,
      notes: null,
      wanted: [
        { serviceKey: 'global-colour', employee: kumari, start: 660 },
        { serviceKey: 'manicure', employee: ishara, start: 780 },
      ],
    });
  }
  for (const s of showcase) {
    const lines = reserve(s.date, 'COL', s.wanted);
    if (lines)
      planned.push({
        branch: 'COL',
        date: s.date,
        customerId: s.customerId,
        guestName: null,
        source: 'PHONE',
        notes: s.notes,
        lines,
      });
  }

  // Random fill: walk each person's shifts, leaving gaps.
  for (let d = -PAST_DAYS; d <= FUTURE_DAYS; d += 1) {
    const date = addDays(today, d);
    const fill = d < 0 ? 0.7 : d === 0 ? 0.75 : Math.max(0.15, 0.65 - d * 0.05);
    for (const person of staff) {
      for (const [shiftStart, shiftEnd] of workingOn(person, date)) {
        let cursor = shiftStart + pick([0, 0, 15, 30, 45]);
        while (cursor < shiftEnd) {
          if (!chance(fill)) {
            cursor += pick([15, 30, 45, 60]);
            continue;
          }
          const first = pick(person.skills);
          const wanted = [{ serviceKey: first, employee: person, start: cursor }];
          // Sometimes an add-on with the same person, straight after.
          const addon = ADDONS.find(([p, c]) => p === first && person.skills.includes(c));
          if (addon && chance(0.3)) {
            wanted.push({
              serviceKey: addon[1],
              employee: person,
              start: cursor + durationAt(services.get(first)!, person.branch),
            });
          }
          const lines =
            reserve(date, person.branch, wanted) ??
            reserve(date, person.branch, wanted.slice(0, 1));
          if (!lines) {
            cursor += 15;
            continue;
          }
          const walkIn = chance(0.1);
          const guest = walkIn && chance(0.5);
          // About one booking in seven is made by the client on the booking page.
          const online = !walkIn && chance(0.15);
          planned.push({
            branch: person.branch,
            date,
            customerId: guest ? null : pick(customers).id,
            guestName: guest ? pick(['Walk-in', 'Guest']) + ` ${pick(FIRST)}` : null,
            source: walkIn
              ? 'WALK_IN'
              : online
                ? 'ONLINE'
                : pick(['FRONT_DESK', 'FRONT_DESK', 'PHONE'] as const),
            notes: chance(0.08) ? 'Running 10 minutes late, called ahead.' : null,
            lines,
          });
          cursor = Math.max(...lines.map((l) => l.end)) + pick([0, 0, 15, 30]);
        }
      }
    }
  }

  // Statuses from the clock: past → done (some cancelled / no-show); now → in service; later → booked.
  const nowMinute = toZonedParts(new Date(), TZ).minute;
  // Two online bookings a few days out: one still waiting for its deposit,
  // one whose hold ran out (the time was released).
  const laterOnline = planned.filter((p) => p.source === 'ONLINE' && p.date > addDays(today, 2));
  if (laterOnline[0]) laterOnline[0].hold = 'PENDING';
  if (laterOnline[3]) laterOnline[3].hold = 'EXPIRED';
  const ONLINE_ACTOR = 'Online booking';
  const appointments: DemoAppointment[] = [];
  let created = 0;
  for (const p of planned) {
    const start = Math.min(...p.lines.map((l) => l.start));
    const end = Math.max(...p.lines.map((l) => l.end));
    const fromNow = minutesFromNow(p.date, start);
    const isPast = p.date < today || (p.date === today && end <= nowMinute);
    // A walk-in only exists once the client is in the salon: later ones become ordinary bookings.
    if (p.source === 'WALK_IN' && fromNow > 15) {
      p.source = 'FRONT_DESK';
      if (!p.customerId) {
        p.customerId = pick(customers).id;
        p.guestName = null;
      }
    }
    let status: AppointmentStatus;
    if (p.source === 'WALK_IN')
      status = isPast ? 'COMPLETED' : fromNow <= 0 ? 'IN_SERVICE' : 'CHECKED_IN';
    else if (isPast) status = chance(0.08) ? 'CANCELLED' : chance(0.05) ? 'NO_SHOW' : 'COMPLETED';
    else if (fromNow <= 0) status = 'IN_SERVICE';
    else if (fromNow < 60 * 24 * 2) status = chance(0.6) ? 'CONFIRMED' : 'BOOKED';
    else status = chance(0.05) ? 'CANCELLED' : chance(0.3) ? 'CONFIRMED' : 'BOOKED';
    // Online bookings are confirmed when their deposit is paid.
    if (p.source === 'ONLINE' && status === 'BOOKED') status = 'CONFIRMED';
    if (p.hold === 'PENDING') status = 'BOOKED';
    if (p.hold === 'EXPIRED') status = 'CANCELLED';

    const startsAt = at(p.date, start);
    const endsAt = at(p.date, end);
    // Nothing in the history may lie in the future.
    const now = Date.now();
    const bookedAt =
      p.hold === 'PENDING'
        ? new Date(now - 8 * 60_000)
        : p.source === 'WALK_IN'
          ? new Date(Math.min(startsAt.getTime() - 10 * 60_000, now - 5 * 60_000))
          : new Date(
              Math.min(
                startsAt.getTime() - (1 + Math.floor(random() * 10)) * 86_400_000,
                now - (2 + Math.floor(random() * 72)) * 3_600_000,
              ),
            );
    const between = (wanted: number) =>
      new Date(Math.max(bookedAt.getTime() + 60_000, Math.min(wanted, now - 60_000)));
    const cancelled = status === 'CANCELLED' || status === 'NO_SHOW';
    const checkedInAt = ['CHECKED_IN', 'IN_SERVICE', 'COMPLETED'].includes(status)
      ? new Date(startsAt.getTime() - 5 * 60_000)
      : null;
    const appointment = await tx.appointment.create({
      data: {
        tenantId,
        branchId: branchId.get(p.branch)!,
        customerId: p.customerId,
        guestName: p.guestName,
        status,
        source: p.source,
        startsAt,
        endsAt,
        notes: p.notes,
        cancellationReason:
          p.hold === 'EXPIRED'
            ? 'Deposit not paid in time'
            : status === 'CANCELLED'
              ? p.source === 'ONLINE'
                ? 'Cancelled online by the client'
                : pick(['Client called to cancel', 'Unwell', 'Clashed with work'])
              : null,
        checkedInAt,
        startedAt: status === 'IN_SERVICE' || status === 'COMPLETED' ? startsAt : null,
        completedAt: status === 'COMPLETED' ? endsAt : null,
        cancelledAt:
          p.hold === 'EXPIRED'
            ? between(bookedAt.getTime() + 30 * 60_000)
            : status === 'CANCELLED'
              ? between(startsAt.getTime() - 3 * 3_600_000)
              : status === 'NO_SHOW'
                ? new Date(startsAt.getTime() + 20 * 60_000)
                : null,
        // The client booked it themselves on the public page.
        createdById: p.source === 'ONLINE' ? null : ctx.receptionist.id,
        createdAt: bookedAt,
      },
    });
    const lineRows = await tx.appointmentLine.createManyAndReturn({
      data: p.lines.map((l, i) => {
        const service = services.get(l.serviceKey)!;
        return {
          tenantId,
          appointmentId: appointment.id,
          serviceId: service.id,
          employeeId: l.employeeId,
          resourceId: l.resourceId,
          startsAt: at(p.date, l.start),
          endsAt: at(p.date, l.end),
          price: new Prisma.Decimal(priceAt(service, p.branch)),
          blocksTime: !cancelled,
          sortOrder: i,
        };
      }),
    });
    appointments.push({
      id: appointment.id,
      branch: p.branch,
      date: p.date,
      customerId: p.customerId,
      guestName: p.guestName,
      status,
      source: p.source,
      hold: p.hold ?? null,
      startsAt,
      endsAt,
      createdAt: bookedAt,
      cancelledAt: appointment.cancelledAt,
      lines: [...lineRows]
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((row, i) => ({
          id: row.id,
          serviceKey: p.lines[i]!.serviceKey,
          serviceId: row.serviceId,
          employeeId: row.employeeId,
          price: row.price.toFixed(2),
          startsAt: row.startsAt,
          endsAt: row.endsAt,
        })),
    });

    // History that matches the status.
    const steps: { to: AppointmentStatus; when: Date; reason?: string | null }[] = [];
    if (p.source === 'WALK_IN') steps.push({ to: 'CHECKED_IN', when: bookedAt });
    else {
      steps.push({ to: 'BOOKED', when: bookedAt });
      if (p.source === 'ONLINE') {
        // Confirmed a few minutes after booking, when the deposit was paid.
        if (!p.hold)
          steps.push({ to: 'CONFIRMED', when: between(bookedAt.getTime() + 3 * 60_000) });
      } else if (
        status === 'CONFIRMED' ||
        (status !== 'BOOKED' && status !== 'CANCELLED' && chance(0.7))
      ) {
        steps.push({ to: 'CONFIRMED', when: between(startsAt.getTime() - 86_400_000) });
      }
      if (checkedInAt) steps.push({ to: 'CHECKED_IN', when: checkedInAt });
    }
    if (status === 'IN_SERVICE' || status === 'COMPLETED')
      steps.push({ to: 'IN_SERVICE', when: startsAt });
    if (status === 'COMPLETED') steps.push({ to: 'COMPLETED', when: endsAt });
    if (status === 'CANCELLED')
      steps.push({
        to: 'CANCELLED',
        when: appointment.cancelledAt!,
        reason: appointment.cancellationReason,
      });
    if (status === 'NO_SHOW') steps.push({ to: 'NO_SHOW', when: appointment.cancelledAt! });
    // Drop a CONFIRMED step that would come after a later status's time.
    const ordered = steps.filter((s, i) => i === 0 || s.when >= steps[i - 1]!.when);
    await tx.appointmentStatusHistory.createMany({
      data: ordered.map((s, i) => ({
        tenantId,
        appointmentId: appointment.id,
        fromStatus: i === 0 ? null : ordered[i - 1]!.to,
        toStatus: s.to,
        reason: s.reason ?? null,
        // Online: the booking page books it and the paid deposit confirms it;
        // the hold running out cancels it.
        ...(p.source === 'ONLINE' &&
        (s.to === 'BOOKED' ||
          (s.to === 'CONFIRMED' && i === 1) ||
          (s.to === 'CANCELLED' && p.hold === 'EXPIRED'))
          ? { changedById: null, changedByName: ONLINE_ACTOR }
          : { changedById: ctx.receptionist.id, changedByName: ctx.receptionist.name }),
        createdAt: s.when,
      })),
    });
    created += 1;
  }

  // Attendance for the last three days and this morning.
  for (let d = -3; d <= 0; d += 1) {
    const date = addDays(today, d);
    for (const person of staff) {
      const shifts = workingOn(person, date);
      for (const [start, end] of shifts) {
        if (d === 0 && start > nowMinute) continue;
        const clockInAt = at(date, start - 5 - Math.floor(random() * 10));
        const clockOutAt =
          d === 0 && end > nowMinute ? null : at(date, end + Math.floor(random() * 15));
        // One open record per person: only the last shift of today may stay open.
        await tx.employeeAttendance.create({
          data: {
            tenantId,
            employeeId: person.id,
            branchId: branchId.get(person.branch)!,
            clockInAt,
            clockOutAt,
            recordedById: ctx.receptionist.id,
          },
        });
        if (!clockOutAt) break;
      }
    }
  }

  const operations = await seedOperations(tx, {
    tenantId,
    today,
    timezone: TZ,
    firstDay: addDays(today, -PAST_DAYS),
    random,
    users: {
      owner: { id: ctx.ownerId, name: USERS[0].fullName },
      receptionist: ctx.receptionist,
      kandyManager: {
        id: ctx.userIds.get('manager.kandy@lotus.demo.test')!,
        name: 'Ruwan Jayasinghe',
      },
      accountant: { id: ctx.userIds.get('accounts@lotus.demo.test')!, name: 'Nimali de Silva' },
    },
    branches: BRANCHES.map((b) => ({
      code: b.code,
      id: branchId.get(b.code)!,
      name: b.name,
      phone: b.phone,
      hours: b.hours as Record<number, readonly [number, number]>,
      closedOn: b.code === 'KDY' ? [closureDate] : [],
    })),
    categoryIds: categoryId,
    services: [...services.values()].map((s) => ({
      id: s.id,
      key: s.key,
      name: s.name,
      category: s.category,
      price: s.price,
      kandyPrice: s.kandy?.price ?? s.price,
    })),
    staff: staff.map((s, i) => ({
      id: s.id,
      fullName: s.fullName,
      branch: s.branch,
      jobTitle: s.jobTitle,
      skills: s.skills,
      hiredOn: addDays(today, -400 - i * 90),
    })),
    customers,
    appointments,
  });

  return {
    operations,
    branches: BRANCHES.length,
    services: SERVICES.length,
    resources: RESOURCES.length,
    staff: STAFF.length,
    customers: customers.length + 1,
    appointments: created,
  };
}

try {
  await main();
} finally {
  await prisma.$disconnect();
}
