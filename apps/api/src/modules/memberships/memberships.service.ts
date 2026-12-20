import { Injectable, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { addDays, coversDate, localDate, membershipEndsOn } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { isUniqueViolation } from '../../common/errors/database-errors.js';
import { businessRule, conflict } from '../../common/errors/reasoned.exception.js';
import { dateColumn, fromDateColumn } from '../../common/validation/operations.validators.js';
import { PrismaService, type TenantTransaction } from '../../database/prisma.service.js';
import { type MembershipPlan, Prisma } from '../../generated/prisma/client.js';
import { diffSnapshots } from '../audit/audit-snapshot.js';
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
  type MembershipCheckoutPort,
  type Quote,
  SalesPorts,
  type SoldLine,
} from '../sales/sales.ports.js';
import { TenantsService } from '../tenants/tenants.service.js';
import type {
  CancelMembershipDto,
  CreateMembershipPlanDto,
  CustomerMembershipResponseDto,
  ListCustomerMembershipsQuery,
  ListMembershipPlansQuery,
  MembershipPlanResponseDto,
  UpdateMembershipPlanDto,
} from './dto/memberships.dto.js';

type Tx = TenantTransaction;

const MEMBERSHIP_INCLUDE = {
  customer: { select: { id: true, fullName: true, phone: true, email: true } },
  invoice: { select: { id: true, number: true } },
} as const satisfies Prisma.CustomerMembershipInclude;

type MembershipRow = Prisma.CustomerMembershipGetPayload<{ include: typeof MEMBERSHIP_INCLUDE }>;

/**
 * Memberships (BR-P2): plans give a discount on services for a number of
 * months. Sold at the point of sale (a MEMBERSHIP line, PENDING until the
 * invoice is paid); a renewal of the same plan bought early starts the day
 * after the current one ends. While a membership is current its discount is
 * applied by the shared pricing engine to every service line of the client's
 * checkouts (the best rate when several are current), and frozen on the
 * invoice. A checkout port and a settlement participant of sales (ADR-018).
 */
@Injectable()
export class MembershipsService
  implements OnModuleInit, MembershipCheckoutPort, InvoiceSettlementParticipant
{
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly customers: CustomersService,
    private readonly tenants: TenantsService,
    private readonly invoices: InvoicesService,
    private readonly ports: SalesPorts,
  ) {}

  onModuleInit(): void {
    this.ports.registerMemberships(this);
    this.invoices.registerSettlementParticipant(this);
    this.customers.registerMergeParticipant('memberships', {
      reassignCustomer: async (tx, tenantId, sourceId, targetId) =>
        (
          await tx.customerMembership.updateMany({
            where: { tenantId, customerId: sourceId },
            data: { customerId: targetId },
          })
        ).count,
    });
  }

  // ---------------------------------------------------------------------------
  // Plans
  // ---------------------------------------------------------------------------

  listPlans(query: ListMembershipPlansQuery): Promise<MembershipPlanResponseDto[]> {
    return this.prisma.withCurrentTenant(async (tx) =>
      (
        await tx.membershipPlan.findMany({
          where: {
            tenantId: RequestContext.requireTenantId(),
            ...(query.active !== undefined ? { isActive: query.active } : {}),
          },
          orderBy: [{ isActive: 'desc' }, { sortOrder: 'asc' }, { name: 'asc' }],
        })
      ).map(toPlanDto),
    );
  }

  createPlan(dto: CreateMembershipPlanDto): Promise<MembershipPlanResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const row = await guardName(() =>
        tx.membershipPlan.create({
          data: {
            tenantId: RequestContext.requireTenantId(),
            name: dto.name,
            description: dto.description ?? null,
            price: dto.price,
            durationMonths: dto.durationMonths,
            discountRate: dto.discountRate,
            isActive: dto.isActive ?? true,
            sortOrder: dto.sortOrder ?? 0,
          },
        }),
      );
      await this.audit.record(tx, {
        action: 'membership-plan.created',
        entityType: 'membership-plan',
        entityId: row.id,
        after: planSnapshot(row),
      });
      return toPlanDto(row);
    });
  }

  updatePlan(id: string, dto: UpdateMembershipPlanDto): Promise<MembershipPlanResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const before = await tx.membershipPlan.findFirst({
        where: { id, tenantId: RequestContext.requireTenantId() },
      });
      if (!before) throw new NotFoundException('Membership plan not found');
      const row = await guardName(() => tx.membershipPlan.update({ where: { id }, data: dto }));
      const diff = diffSnapshots(planSnapshot(before), planSnapshot(row));
      if (diff) {
        await this.audit.record(tx, {
          action: 'membership-plan.updated',
          entityType: 'membership-plan',
          entityId: id,
          ...diff,
        });
      }
      return toPlanDto(row);
    });
  }

  // ---------------------------------------------------------------------------
  // Clients' memberships
  // ---------------------------------------------------------------------------

  list(
    query: ListCustomerMembershipsQuery,
  ): Promise<PaginatedResult<CustomerMembershipResponseDto>> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const today = await this.today(tx);
      const term = query.search?.trim();
      const where: Prisma.CustomerMembershipWhereInput = {
        tenantId: RequestContext.requireTenantId(),
        ...(query.customerId ? { customerId: query.customerId } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.current
          ? {
              status: 'ACTIVE',
              startsOn: { lte: dateColumn(today) },
              endsOn: { gte: dateColumn(today) },
            }
          : {}),
        ...(term
          ? {
              OR: [
                { planName: { contains: term, mode: 'insensitive' } },
                { customer: { fullName: { contains: term, mode: 'insensitive' } } },
              ],
            }
          : {}),
      };
      const rows = await tx.customerMembership.findMany({
        where,
        include: MEMBERSHIP_INCLUDE,
        orderBy: [{ endsOn: query.order }, { id: query.order }],
        skip: query.skip,
        take: query.pageSize,
      });
      const total = await tx.customerMembership.count({ where });
      return PaginatedResult.of(
        rows.map((row) => toMembershipDto(row, today)),
        total,
        query,
      );
    });
  }

  get(id: string): Promise<CustomerMembershipResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => this.detail(tx, id));
  }

  /** Ends a membership now: its discount stops. No money moves (refund the sale to pay back). */
  cancel(id: string, dto: CancelMembershipDto): Promise<CustomerMembershipResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      await tx.$queryRaw`SELECT id FROM customer_memberships
        WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE`;
      const row = await tx.customerMembership.findFirst({ where: { id, tenantId } });
      if (!row) throw new NotFoundException('Membership not found');
      if (row.status !== 'ACTIVE') {
        throw businessRule('MEMBERSHIP_NOT_ACTIVE', 'Only an active membership can be cancelled');
      }
      await this.end(tx, id, 'CANCELLED', dto.reason);
      await this.audit.record(tx, {
        action: 'customer-membership.cancelled',
        entityType: 'customer-membership',
        entityId: id,
        before: { status: row.status },
        after: { status: 'CANCELLED' },
        metadata: { customerId: row.customerId, reason: dto.reason },
      });
      return this.detail(tx, id);
    });
  }

  // ---------------------------------------------------------------------------
  // Checkout port
  // ---------------------------------------------------------------------------

  async quotePlan(tx: Tx, planId: string): Promise<Quote> {
    const plan = await this.planForSale(tx, planId);
    return { description: `${plan.name} membership`, unitPrice: plan.price.toFixed(2) };
  }

  async sellMembership(tx: Tx, line: SoldLine & { planId: string }): Promise<void> {
    const plan = await this.planForSale(tx, line.planId);
    // A renewal of the same plan bought early continues the current one.
    const latest = await tx.customerMembership.findFirst({
      where: {
        tenantId: plan.tenantId,
        customerId: line.customerId,
        planId: plan.id,
        status: { in: ['PENDING', 'ACTIVE'] },
        endsOn: { gte: dateColumn(line.businessDate) },
      },
      orderBy: { endsOn: 'desc' },
    });
    const startsOn = latest ? addDays(fromDateColumn(latest.endsOn), 1) : line.businessDate;
    await tx.customerMembership.create({
      data: {
        tenantId: plan.tenantId,
        customerId: line.customerId,
        planId: plan.id,
        branchId: line.branchId,
        planName: plan.name,
        price: line.unitPrice,
        discountRate: plan.discountRate,
        startsOn: dateColumn(startsOn),
        endsOn: dateColumn(membershipEndsOn(startsOn, plan.durationMonths)),
        invoiceId: line.invoiceId,
        invoiceItemId: line.invoiceItemId,
      },
    });
  }

  async memberDiscount(
    tx: Tx,
    customerId: string,
    businessDate: string,
  ): Promise<{ customerMembershipId: string; rate: string } | null> {
    const day = dateColumn(businessDate);
    const best = await tx.customerMembership.findFirst({
      where: {
        tenantId: RequestContext.requireTenantId(),
        customerId,
        status: 'ACTIVE',
        startsOn: { lte: day },
        endsOn: { gte: day },
        discountRate: { gt: 0 },
      },
      orderBy: [{ discountRate: 'desc' }, { endsOn: 'asc' }],
    });
    return best ? { customerMembershipId: best.id, rate: best.discountRate.toFixed(4) } : null;
  }

  // ---------------------------------------------------------------------------
  // Settlement participant
  // ---------------------------------------------------------------------------

  async invoicePaid(tx: Tx, invoice: SettledInvoice): Promise<void> {
    if (!invoice.lines.some((l) => l.type === 'MEMBERSHIP')) return;
    await tx.customerMembership.updateMany({
      where: { tenantId: invoice.tenantId, invoiceId: invoice.invoiceId, status: 'PENDING' },
      data: { status: 'ACTIVE' },
    });
  }

  async invoiceVoided(tx: Tx, invoice: InvoiceCorrection): Promise<void> {
    const sold = await tx.customerMembership.findMany({
      where: {
        tenantId: invoice.tenantId,
        invoiceId: invoice.invoiceId,
        status: { in: ['PENDING', 'ACTIVE'] },
      },
    });
    for (const row of sold) await this.end(tx, row.id, 'VOID', `Invoice ${invoice.number} voided`);
  }

  async invoiceCredited(tx: Tx, invoice: CreditedInvoice): Promise<void> {
    const sold = await tx.customerMembership.findMany({
      where: {
        tenantId: invoice.tenantId,
        invoiceItemId: { in: invoice.items.map((i) => i.invoiceItemId) },
        status: 'ACTIVE',
      },
    });
    for (const row of sold) {
      await this.end(tx, row.id, 'CANCELLED', `Refunded on ${invoice.creditNoteNumber}`);
    }
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private async planForSale(tx: Tx, id: string): Promise<MembershipPlan> {
    const plan = await tx.membershipPlan.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId(), isActive: true },
    });
    if (!plan) throw businessRule('UNKNOWN_PLAN', 'This membership plan is not for sale');
    return plan;
  }

  private async end(
    tx: Tx,
    id: string,
    status: 'CANCELLED' | 'VOID',
    reason: string,
  ): Promise<void> {
    const principal = RequestContext.requirePrincipal();
    await tx.customerMembership.update({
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

  private async detail(tx: Tx, id: string): Promise<CustomerMembershipResponseDto> {
    const row = await tx.customerMembership.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId() },
      include: MEMBERSHIP_INCLUDE,
    });
    if (!row) throw new NotFoundException('Membership not found');
    return toMembershipDto(row, await this.today(tx));
  }

  private async today(tx: Tx): Promise<string> {
    return localDate(new Date(), await this.tenants.timezone(tx));
  }
}

async function guardName<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw conflict('PLAN_NAME_TAKEN', 'A membership plan with this name exists');
    }
    throw error;
  }
}

const planSnapshot = (row: MembershipPlan) => ({
  name: row.name,
  description: row.description,
  price: row.price.toFixed(2),
  durationMonths: row.durationMonths,
  discountRate: row.discountRate.toFixed(4),
  isActive: row.isActive,
  sortOrder: row.sortOrder,
});

export function toPlanDto(row: MembershipPlan): MembershipPlanResponseDto {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    price: row.price.toFixed(2),
    durationMonths: row.durationMonths,
    discountRate: row.discountRate.toFixed(4),
    isActive: row.isActive,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toMembershipDto(row: MembershipRow, today: string): CustomerMembershipResponseDto {
  const startsOn = fromDateColumn(row.startsOn);
  const endsOn = fromDateColumn(row.endsOn);
  return {
    id: row.id,
    planId: row.planId,
    planName: row.planName,
    price: row.price.toFixed(2),
    discountRate: row.discountRate.toFixed(4),
    status: row.status,
    customer: row.customer,
    branchId: row.branchId,
    startsOn,
    endsOn,
    current: row.status === 'ACTIVE' && coversDate(today, startsOn, endsOn),
    soldInvoice: row.invoice,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    cancelReason: row.cancelReason,
    createdAt: row.createdAt.toISOString(),
  };
}
