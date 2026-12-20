import { Injectable, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { coversDate, localDate, packageExpiresOn } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { businessRule } from '../../common/errors/reasoned.exception.js';
import { dateColumn, fromDateColumn } from '../../common/validation/operations.validators.js';
import { PrismaService, type TenantTransaction } from '../../database/prisma.service.js';
import { type CustomerPackageStatus, Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { CustomersService } from '../customers/customers.service.js';
import { InvoicesService } from '../sales/invoices.service.js';
import type {
  CreditedInvoice,
  InvoiceCorrection,
  InvoiceSettlementParticipant,
  SettledInvoice,
} from '../sales/sales.participants.js';
import {
  type PackageCheckoutPort,
  type Quote,
  type RedeemableItem,
  SalesPorts,
  type SoldLine,
} from '../sales/sales.ports.js';
import { TenantsService } from '../tenants/tenants.service.js';
import type {
  CancelHoldingDto,
  CustomerPackageDetailResponseDto,
  CustomerPackageResponseDto,
  ExtendPackageDto,
  ListCustomerPackagesQuery,
} from './dto/packages.dto.js';
import { PackagesService } from './packages.service.js';

type Tx = TenantTransaction;

const HOLDING_INCLUDE = {
  customer: { select: { id: true, fullName: true, phone: true, email: true } },
  invoice: { select: { id: true, number: true } },
  items: { orderBy: { sortOrder: 'asc' } },
} as const satisfies Prisma.CustomerPackageInclude;

type HoldingRow = Prisma.CustomerPackageGetPayload<{ include: typeof HOLDING_INCLUDE }>;

/**
 * Packages clients hold (BR-P1). Sold at the point of sale (a PACKAGE line
 * creates one, PENDING until the invoice is paid), used one session at a time
 * at checkout (a price-0 service line), given back when that invoice is
 * voided. Every session used or given back is a row in package_usages, and
 * each item's `used` always equals their sum (checked by the database at
 * commit), so a balance is always purchases minus usages.
 *
 * A checkout port and a settlement participant of sales: everything happens
 * inside the sale's transaction (ADR-018).
 */
@Injectable()
export class CustomerPackagesService
  implements OnModuleInit, PackageCheckoutPort, InvoiceSettlementParticipant
{
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly catalogue: PackagesService,
    private readonly customers: CustomersService,
    private readonly tenants: TenantsService,
    private readonly invoices: InvoicesService,
    private readonly ports: SalesPorts,
  ) {}

  onModuleInit(): void {
    this.ports.registerPackages(this);
    this.invoices.registerSettlementParticipant(this);
    // A merged client's packages move to the profile that is kept.
    this.customers.registerMergeParticipant('packages', {
      reassignCustomer: async (tx, tenantId, sourceId, targetId) =>
        (
          await tx.customerPackage.updateMany({
            where: { tenantId, customerId: sourceId },
            data: { customerId: targetId },
          })
        ).count,
    });
  }

  // ---------------------------------------------------------------------------
  // Reads
  // ---------------------------------------------------------------------------

  list(query: ListCustomerPackagesQuery): Promise<PaginatedResult<CustomerPackageResponseDto>> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const today = await this.today(tx);
      const term = query.search?.trim();
      const where: Prisma.CustomerPackageWhereInput = {
        tenantId: RequestContext.requireTenantId(),
        ...(query.customerId ? { customerId: query.customerId } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.usable
          ? {
              status: 'ACTIVE',
              OR: [{ expiresOn: null }, { expiresOn: { gte: dateColumn(today) } }],
              items: { some: { used: { lt: tx.customerPackageItem.fields.quantity } } },
            }
          : {}),
        ...(term
          ? {
              AND: [
                {
                  OR: [
                    { name: { contains: term, mode: 'insensitive' } },
                    { customer: { fullName: { contains: term, mode: 'insensitive' } } },
                  ],
                },
              ],
            }
          : {}),
      };
      const rows = await tx.customerPackage.findMany({
        where,
        include: HOLDING_INCLUDE,
        orderBy: [{ createdAt: query.order }, { id: query.order }],
        skip: query.skip,
        take: query.pageSize,
      });
      const total = await tx.customerPackage.count({ where });
      return PaginatedResult.of(
        rows.map((row) => toHoldingDto(row, today)),
        total,
        query,
      );
    });
  }

  get(id: string): Promise<CustomerPackageDetailResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => this.detail(tx, id));
  }

  // ---------------------------------------------------------------------------
  // Changes by hand (packages.manage)
  // ---------------------------------------------------------------------------

  /** Moves the last day a package can be used (often later, as a goodwill gesture). */
  extend(id: string, dto: ExtendPackageDto): Promise<CustomerPackageDetailResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const row = await this.lock(tx, id);
      if (row.status !== 'ACTIVE') {
        throw businessRule('PACKAGE_NOT_ACTIVE', 'Only an active package can be extended');
      }
      const today = await this.today(tx);
      const expiresOn = dto.expiresOn ?? null;
      if (expiresOn && expiresOn < today) {
        throw businessRule('INVALID_EXPIRY', 'The new expiry cannot be in the past');
      }
      await tx.customerPackage.update({
        where: { id },
        data: { expiresOn: expiresOn ? dateColumn(expiresOn) : null },
      });
      await this.audit.record(tx, {
        action: 'customer-package.extended',
        entityType: 'customer-package',
        entityId: id,
        before: { expiresOn: row.expiresOn ? fromDateColumn(row.expiresOn) : null },
        after: { expiresOn },
        metadata: { customerId: row.customerId, reason: dto.reason },
      });
      return this.detail(tx, id);
    });
  }

  /** Stops a package: its remaining sessions can no longer be used. No money moves. */
  cancel(id: string, dto: CancelHoldingDto): Promise<CustomerPackageDetailResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const row = await this.lock(tx, id);
      if (row.status !== 'ACTIVE') {
        throw businessRule('PACKAGE_NOT_ACTIVE', 'Only an active package can be cancelled');
      }
      await this.setStatus(tx, id, 'CANCELLED', dto.reason);
      await this.audit.record(tx, {
        action: 'customer-package.cancelled',
        entityType: 'customer-package',
        entityId: id,
        before: { status: row.status },
        after: { status: 'CANCELLED' },
        metadata: { customerId: row.customerId, reason: dto.reason },
      });
      return this.detail(tx, id);
    });
  }

  // ---------------------------------------------------------------------------
  // Checkout port (inside the sale's transaction)
  // ---------------------------------------------------------------------------

  quotePackage(tx: Tx, packageId: string): Promise<Quote> {
    return this.catalogue.quote(tx, packageId);
  }

  async sellPackage(tx: Tx, line: SoldLine & { packageId: string }): Promise<void> {
    const sold = await this.catalogue.forSale(tx, line.packageId);
    const expiresOn = packageExpiresOn(line.businessDate, sold.validityDays);
    const held = await tx.customerPackage.create({
      data: {
        tenantId: sold.tenantId,
        customerId: line.customerId,
        packageId: sold.id,
        branchId: line.branchId,
        name: sold.name,
        price: line.unitPrice,
        purchasedOn: dateColumn(line.businessDate),
        expiresOn: expiresOn ? dateColumn(expiresOn) : null,
        invoiceId: line.invoiceId,
        invoiceItemId: line.invoiceItemId,
      },
    });
    await tx.customerPackageItem.createMany({
      data: sold.services.map((s, index) => ({
        tenantId: sold.tenantId,
        customerPackageId: held.id,
        serviceId: s.serviceId,
        serviceName: s.service.name,
        quantity: s.quantity,
        sortOrder: index,
      })),
    });
  }

  async checkRedemptions(
    tx: Tx,
    input: {
      customerId: string;
      businessDate: string;
      redemptions: { customerPackageItemId: string; quantity: number }[];
    },
  ): Promise<Map<string, RedeemableItem>> {
    const tenantId = RequestContext.requireTenantId();
    const ids = input.redemptions.map((r) => r.customerPackageItemId);
    // Concurrent checkouts of the same package wait here, then see the balance left.
    await tx.$queryRaw`SELECT id FROM customer_package_items
      WHERE tenant_id = ${tenantId}::uuid AND id = ANY(${ids}::uuid[]) FOR UPDATE`;
    const items = await tx.customerPackageItem.findMany({
      where: { tenantId, id: { in: ids } },
      include: { customerPackage: true },
    });
    const byId = new Map(items.map((i) => [i.id, i]));
    const result = new Map<string, RedeemableItem>();
    for (const { customerPackageItemId, quantity } of input.redemptions) {
      const item = byId.get(customerPackageItemId);
      if (!item || item.customerPackage.customerId !== input.customerId) {
        throw businessRule('UNKNOWN_PACKAGE_SESSION', "This is not one of the client's packages");
      }
      const held = item.customerPackage;
      if (held.status !== 'ACTIVE') {
        throw businessRule(
          'PACKAGE_NOT_ACTIVE',
          held.status === 'PENDING'
            ? `"${held.name}" is not paid for yet`
            : `"${held.name}" was ${held.status === 'VOID' ? 'voided' : 'cancelled'}`,
        );
      }
      const expiresOn = held.expiresOn ? fromDateColumn(held.expiresOn) : null;
      if (!coversDate(input.businessDate, fromDateColumn(held.purchasedOn), expiresOn)) {
        throw businessRule('PACKAGE_EXPIRED', `"${held.name}" expired on ${expiresOn}`);
      }
      const left = item.quantity - item.used;
      if (left < quantity) {
        throw businessRule(
          'PACKAGE_SESSIONS_USED_UP',
          left
            ? `Only ${left} ${item.serviceName} session${left === 1 ? '' : 's'} left in "${held.name}"`
            : `No ${item.serviceName} sessions left in "${held.name}"`,
        );
      }
      result.set(customerPackageItemId, {
        serviceId: item.serviceId,
        serviceName: item.serviceName,
        customerPackageId: held.id,
        packageName: held.name,
      });
    }
    return result;
  }

  async redeem(
    tx: Tx,
    usage: {
      customerPackageItemId: string;
      quantity: number;
      invoiceId: string;
      invoiceItemId: string;
      employeeId: string | null;
      businessDate: string;
    },
  ): Promise<void> {
    const tenantId = RequestContext.requireTenantId();
    const item = await tx.customerPackageItem.update({
      where: { id: usage.customerPackageItemId },
      data: { used: { increment: usage.quantity } },
    });
    const principal = RequestContext.requirePrincipal();
    await tx.packageUsage.create({
      data: {
        tenantId,
        customerPackageId: item.customerPackageId,
        customerPackageItemId: item.id,
        type: 'REDEEM',
        quantity: usage.quantity,
        invoiceId: usage.invoiceId,
        invoiceItemId: usage.invoiceItemId,
        employeeId: usage.employeeId,
        businessDate: dateColumn(usage.businessDate),
        actorUserId: principal.userId,
        actorName: principal.fullName,
      },
    });
  }

  // ---------------------------------------------------------------------------
  // Settlement participant
  // ---------------------------------------------------------------------------

  /** The invoice that sold these packages is paid: they can be used. */
  async invoicePaid(tx: Tx, invoice: SettledInvoice): Promise<void> {
    if (!invoice.lines.some((l) => l.type === 'PACKAGE')) return;
    await tx.customerPackage.updateMany({
      where: { tenantId: invoice.tenantId, invoiceId: invoice.invoiceId, status: 'PENDING' },
      data: { status: 'ACTIVE' },
    });
  }

  /**
   * The invoice was voided: sessions it used are given back, and packages it
   * sold are voided (refused when some of their sessions were used already).
   */
  async invoiceVoided(tx: Tx, invoice: InvoiceCorrection): Promise<void> {
    const tenantId = invoice.tenantId;
    const redemptions = await tx.packageUsage.findMany({
      where: { tenantId, invoiceId: invoice.invoiceId, type: 'REDEEM', reversedBy: { none: {} } },
      orderBy: { createdAt: 'asc' },
    });
    const principal = RequestContext.requirePrincipal();
    for (const used of redemptions) {
      await tx.customerPackageItem.update({
        where: { id: used.customerPackageItemId },
        data: { used: { decrement: used.quantity } },
      });
      await tx.packageUsage.create({
        data: {
          tenantId,
          customerPackageId: used.customerPackageId,
          customerPackageItemId: used.customerPackageItemId,
          type: 'RESTORE',
          quantity: -used.quantity,
          invoiceId: used.invoiceId,
          invoiceItemId: used.invoiceItemId,
          employeeId: used.employeeId,
          reversesId: used.id,
          businessDate: dateColumn(invoice.businessDate),
          actorUserId: principal.userId,
          actorName: principal.fullName,
        },
      });
    }

    const sold = await tx.customerPackage.findMany({
      where: { tenantId, invoiceId: invoice.invoiceId },
      include: { items: { select: { used: true } } },
    });
    for (const held of sold) {
      if (held.items.some((i) => i.used > 0)) {
        throw businessRule(
          'PACKAGE_USED',
          `Sessions of "${held.name}" sold on this invoice were already used, so it can't be voided. Refund it instead.`,
        );
      }
      if (held.status === 'PENDING' || held.status === 'ACTIVE') {
        await this.setStatus(tx, held.id, 'VOID', `Invoice ${invoice.number} voided`);
      }
    }
  }

  /** A refund of a package's sale ends the package: its remaining sessions are forfeited. */
  async invoiceCredited(tx: Tx, invoice: CreditedInvoice): Promise<void> {
    const sold = await tx.customerPackage.findMany({
      where: {
        tenantId: invoice.tenantId,
        invoiceItemId: { in: invoice.items.map((i) => i.invoiceItemId) },
        status: 'ACTIVE',
      },
    });
    for (const held of sold) {
      await this.setStatus(tx, held.id, 'CANCELLED', `Refunded on ${invoice.creditNoteNumber}`);
    }
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private async setStatus(
    tx: Tx,
    id: string,
    status: Extract<CustomerPackageStatus, 'CANCELLED' | 'VOID'>,
    reason: string,
  ): Promise<void> {
    const principal = RequestContext.requirePrincipal();
    await tx.customerPackage.update({
      where: { id },
      data: {
        status,
        cancelledAt: new Date(),
        cancelledById: principal.userId,
        cancelledByName: principal.fullName,
        cancelReason: reason,
      },
    });
  }

  private async lock(tx: Tx, id: string) {
    const tenantId = RequestContext.requireTenantId();
    await tx.$queryRaw`SELECT id FROM customer_packages
      WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE`;
    const row = await tx.customerPackage.findFirst({ where: { id, tenantId } });
    if (!row) throw new NotFoundException('Package not found');
    return row;
  }

  private async detail(tx: Tx, id: string): Promise<CustomerPackageDetailResponseDto> {
    const tenantId = RequestContext.requireTenantId();
    const row = await tx.customerPackage.findFirst({
      where: { id, tenantId },
      include: HOLDING_INCLUDE,
    });
    if (!row) throw new NotFoundException('Package not found');
    const usages = await tx.packageUsage.findMany({
      where: { tenantId, customerPackageId: id },
      include: {
        item: { select: { serviceName: true } },
        invoice: { select: { id: true, number: true } },
        employee: { select: { fullName: true } },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return {
      ...toHoldingDto(row, await this.today(tx)),
      usages: usages.map((u) => ({
        id: u.id,
        type: u.type,
        serviceName: u.item.serviceName,
        quantity: u.quantity,
        invoice: u.invoice,
        employeeName: u.employee?.fullName ?? null,
        businessDate: fromDateColumn(u.businessDate),
        actorName: u.actorName,
        createdAt: u.createdAt.toISOString(),
      })),
    };
  }

  private async today(tx: Tx): Promise<string> {
    return localDate(new Date(), await this.tenants.timezone(tx));
  }
}

function toHoldingDto(row: HoldingRow, today: string): CustomerPackageResponseDto {
  const expiresOn = row.expiresOn ? fromDateColumn(row.expiresOn) : null;
  const expired = expiresOn !== null && expiresOn < today;
  const items = row.items.map((i) => ({
    id: i.id,
    serviceId: i.serviceId,
    serviceName: i.serviceName,
    quantity: i.quantity,
    used: i.used,
    remaining: i.quantity - i.used,
  }));
  return {
    id: row.id,
    packageId: row.packageId,
    name: row.name,
    price: row.price.toFixed(2),
    status: row.status,
    customer: row.customer,
    branchId: row.branchId,
    purchasedOn: fromDateColumn(row.purchasedOn),
    expiresOn,
    usable: row.status === 'ACTIVE' && !expired && items.some((i) => i.remaining > 0),
    expired,
    soldInvoice: row.invoice,
    items,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    cancelReason: row.cancelReason,
    createdAt: row.createdAt.toISOString(),
  };
}
