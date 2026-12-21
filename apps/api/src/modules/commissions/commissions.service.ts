import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import {
  addDays,
  commissionReversal,
  type CommissionKind,
  computeCommission,
  localDate,
  matchCommissionRule,
  sumMoney,
} from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { businessRule, conflict } from '../../common/errors/reasoned.exception.js';
import { dateColumn, fromDateColumn } from '../../common/validation/operations.validators.js';
import { PrismaService, type TenantTransaction } from '../../database/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { BranchesService } from '../branches/branches.service.js';
import { EmployeesService } from '../employees/employees.service.js';
import { InvoicesService } from '../sales/invoices.service.js';
import type {
  CreditedInvoice,
  InvoiceCorrection,
  InvoiceSettlementParticipant,
  SettledInvoice,
} from '../sales/sales.participants.js';
import { ServicesService } from '../services/services.service.js';
import { TenantsService } from '../tenants/tenants.service.js';
import { CommissionRulesService } from './commission-rules.service.js';
import type {
  CommissionEntryResponseDto,
  CommissionRangeQuery,
  CommissionStatementQuery,
  CommissionStatementResponseDto,
  CommissionSummaryResponseDto,
  CommissionTotalsDto,
  CreateCommissionAdjustmentDto,
} from './dto/commissions.dto.js';

type Tx = TenantTransaction;
type Row = Prisma.CommissionGetPayload<{ include: { employee: { select: { fullName: true } } } }>;

/** Longest range of a statement or summary, in days (inclusive). */
export const MAX_STATEMENT_DAYS = 31;

const ZERO = '0.00';
const money = (value: Prisma.Decimal) => value.toFixed(2);

/** What a payroll owes one person from the ledger. */
export interface UnsettledPay {
  /** Commission and adjustments, net of reversals (may be negative). */
  commission: string;
  /** Tips, net of reversals. */
  tips: string;
}

/**
 * The commission ledger (BR-C2). Commissions are earned when an invoice is
 * settled in full and taken back when it is refunded or voided, inside the
 * same transaction as the sale (settlement participant, ADR-016). Each entry
 * freezes the rule, rate and base it was computed with, so later rule
 * changes never rewrite history. Tips are carried in the same ledger so
 * payroll pays both out the same way. Locked payrolls mark entries paid out.
 *
 * Writes for one person are serialised with a transaction-scoped advisory
 * lock, so tiers (month-to-date sales) and payroll settlement see a
 * consistent ledger under concurrent checkouts.
 */
@Injectable()
export class CommissionsService implements OnModuleInit, InvoiceSettlementParticipant {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly rules: CommissionRulesService,
    private readonly invoices: InvoicesService,
    private readonly services: ServicesService,
    private readonly employees: EmployeesService,
    private readonly branches: BranchesService,
    private readonly tenants: TenantsService,
  ) {}

  onModuleInit(): void {
    this.invoices.registerSettlementParticipant(this);
  }

  // ---------------------------------------------------------------------------
  // Settlement participant (inside the sale's transaction)
  // ---------------------------------------------------------------------------

  async invoicePaid(tx: Tx, invoice: SettledInvoice): Promise<void> {
    const lines = invoice.lines.filter(
      (l) => l.employeeId && (l.type === 'SERVICE' || l.type === 'CUSTOM' || l.type === 'PRODUCT'),
    );
    const tips = invoice.tips.filter((t) => Number(t.amount) > 0);
    if (!lines.length && !tips.length) return;

    const rules = lines.length ? await this.rules.activeRules(tx) : [];
    const categories = await this.services.categoriesFor(
      tx,
      lines.flatMap((l) => (l.serviceId ? [l.serviceId] : [])),
    );
    const people = [
      ...new Set([...lines.map((l) => l.employeeId!), ...tips.map((t) => t.employeeId)]),
    ];
    await this.lock(tx, people);

    const month = monthOf(invoice.businessDate);
    const base = this.entryBase(invoice);
    const rows: Prisma.CommissionCreateManyInput[] = [];
    for (const employeeId of people) {
      let monthSales: string | null = null; // loaded once, only for tiered rules
      let earlier = ZERO; // this invoice's earlier lines for the person
      for (const line of lines.filter((l) => l.employeeId === employeeId)) {
        const rule = matchCommissionRule(rules, {
          itemType: line.type,
          employeeId,
          serviceId: line.serviceId,
          categoryId: line.serviceId ? (categories.get(line.serviceId) ?? null) : null,
          quantity: line.quantity,
          netAmount: line.netAmount,
        });
        if (!rule) continue;
        if (rule.tiers.length && monthSales === null) {
          monthSales = await this.salesBetween(tx, employeeId, month.start, month.end);
        }
        const result = computeCommission(rule, line, sumMoney([monthSales ?? ZERO, earlier]));
        earlier = sumMoney([earlier, line.netAmount]);
        rows.push({
          ...base,
          employeeId,
          kind: 'COMMISSION',
          amount: result.amount,
          baseAmount: result.baseAmount,
          invoiceItemId: line.id,
          ruleId: rule.id,
          ruleName: rule.name,
          calcType: rule.calcType,
          rate: result.effectiveRate,
          fixedAmount: rule.calcType === 'FIXED' ? rule.fixedAmount : null,
          tiered: result.tiered,
          description: line.description.slice(0, 255),
        });
      }
    }
    for (const tip of tips) {
      rows.push({
        ...base,
        employeeId: tip.employeeId,
        kind: 'TIP',
        amount: tip.amount,
        description: `Tip on ${invoice.number}`,
      });
    }
    if (rows.length) await tx.commission.createMany({ data: rows });
  }

  async invoiceVoided(tx: Tx, invoice: InvoiceCorrection): Promise<void> {
    const originals = await this.originals(tx, invoice.invoiceId);
    if (!originals.length) return;
    await this.lock(
      tx,
      originals.map((o) => o.employeeId),
    );
    const base = this.entryBase(invoice);
    const rows: Prisma.CommissionCreateManyInput[] = [];
    for (const entry of originals) {
      const amount = entry.amount.plus(sumOf(entry.reversedBy, 'amount'));
      const baseAmount = entry.baseAmount.plus(sumOf(entry.reversedBy, 'baseAmount'));
      if (amount.isZero() && baseAmount.isZero()) continue;
      rows.push({
        ...base,
        ...frozenRule(entry),
        employeeId: entry.employeeId,
        kind: entry.kind,
        amount: amount.negated(),
        baseAmount: baseAmount.negated(),
        invoiceItemId: entry.invoiceItemId,
        reversesId: entry.id,
        description: `Void of ${invoice.number}`,
      });
    }
    if (rows.length) await tx.commission.createMany({ data: rows });
  }

  async invoiceCredited(tx: Tx, invoice: CreditedInvoice): Promise<void> {
    const originals = (await this.originals(tx, invoice.invoiceId)).filter(
      (o) => o.kind === 'COMMISSION',
    );
    const byItem = new Map(originals.map((o) => [o.invoiceItemId, o]));
    const credited = invoice.items.filter((i) => byItem.has(i.invoiceItemId));
    if (!credited.length) return;
    await this.lock(
      tx,
      credited.map((i) => byItem.get(i.invoiceItemId)!.employeeId),
    );
    const base = { ...this.entryBase(invoice), creditNoteId: invoice.creditNoteId };
    const rows: Prisma.CommissionCreateManyInput[] = [];
    for (const item of credited) {
      const entry = byItem.get(item.invoiceItemId)!;
      const reversal = commissionReversal(
        money(entry.amount),
        money(entry.baseAmount),
        money(sumOf(entry.reversedBy, 'amount').negated()),
        money(sumOf(entry.reversedBy, 'baseAmount').negated()),
        item.netAmount,
      );
      if (Number(reversal.amount) === 0 && Number(reversal.baseAmount) === 0) continue;
      rows.push({
        ...base,
        ...frozenRule(entry),
        employeeId: entry.employeeId,
        kind: 'COMMISSION',
        amount: reversal.amount,
        baseAmount: reversal.baseAmount,
        invoiceItemId: entry.invoiceItemId,
        reversesId: entry.id,
        description: `Refund ${invoice.creditNoteNumber} of ${invoice.number}`,
      });
    }
    if (rows.length) await tx.commission.createMany({ data: rows });
  }

  // ---------------------------------------------------------------------------
  // Reads
  // ---------------------------------------------------------------------------

  /**
   * A person's commissions, tips and adjustments over a range. Without an
   * employee id: the caller's own (their linked staff profile, any branch).
   * With one (commissions.view): entries at the branches the caller can access.
   */
  statement(query: CommissionStatementQuery): Promise<CommissionStatementResponseDto> {
    assertRange(query.from, query.to);
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      const own = await this.ownEmployeeId(tx);
      const employeeId = query.employeeId ?? own;
      if (!employeeId) {
        throw businessRule('NO_STAFF_PROFILE', 'Your login is not linked to a staff profile');
      }
      const isOwn = employeeId === own;
      // The route needs commissions.view or commissions.view-own; others' need .view.
      if (!isOwn && !RequestContext.hasPermission('commissions.view')) {
        throw new ForbiddenException('You can only see your own commissions');
      }
      const [employee] = await this.employees.directory(tx, [employeeId]);
      if (!employee) throw new NotFoundException('Staff member not found');
      const branchIds = isOwn ? null : this.branchScope(query.branchId);
      const where: Prisma.CommissionWhereInput = {
        tenantId,
        employeeId,
        ...(branchIds ? { branchId: { in: branchIds } } : {}),
      };
      const rows = await tx.commission.findMany({
        where: { ...where, earnedOn: { gte: dateColumn(query.from), lte: dateColumn(query.to) } },
        include: { employee: { select: { fullName: true } } },
        orderBy: [{ earnedOn: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      });
      const unsettled = await tx.commission.aggregate({
        where: { ...where, settledPayrollId: null, earnedOn: { lte: dateColumn(query.to) } },
        _sum: { amount: true },
      });
      return {
        employee: { id: employee.id, fullName: employee.fullName, jobTitle: employee.jobTitle },
        from: query.from,
        to: query.to,
        currencyCode: await this.tenants.currencyCode(tx),
        totals: totalsOf(
          rows.map((r) => ({ kind: r.kind, amount: money(r.amount), base: money(r.baseAmount) })),
        ),
        unsettled: money(unsettled._sum.amount ?? new Prisma.Decimal(0)),
        entries: rows.map(toEntryDto),
      };
    });
  }

  /** Totals per person over a range, at accessible branches (or one branch). */
  summary(query: CommissionRangeQuery): Promise<CommissionSummaryResponseDto> {
    assertRange(query.from, query.to);
    return this.prisma.withCurrentTenant(async (tx) => {
      const branchIds = this.branchScope(query.branchId);
      if (query.branchId) await this.branches.requireAccessible(tx, query.branchId);
      const groups = await tx.commission.groupBy({
        by: ['employeeId', 'kind'],
        where: {
          tenantId: RequestContext.requireTenantId(),
          earnedOn: { gte: dateColumn(query.from), lte: dateColumn(query.to) },
          ...(branchIds ? { branchId: { in: branchIds } } : {}),
        },
        _sum: { amount: true, baseAmount: true },
      });
      const ids = [...new Set(groups.map((g) => g.employeeId))];
      const names = new Map(
        (await this.employees.directory(tx, ids)).map((e) => [e.id, e.fullName]),
      );
      const rows = ids
        .map((employeeId) => ({
          employeeId,
          employeeName: names.get(employeeId) ?? 'Unknown',
          ...totalsOf(
            groups
              .filter((g) => g.employeeId === employeeId)
              .map((g) => ({
                kind: g.kind,
                amount: money(g._sum.amount ?? new Prisma.Decimal(0)),
                base: money(g._sum.baseAmount ?? new Prisma.Decimal(0)),
              })),
          ),
        }))
        .sort((a, b) => a.employeeName.localeCompare(b.employeeName));
      return {
        branchId: query.branchId ?? null,
        from: query.from,
        to: query.to,
        currencyCode: await this.tenants.currencyCode(tx),
        rows,
        totals: sumTotals(rows),
      };
    });
  }

  // ---------------------------------------------------------------------------
  // Adjustments
  // ---------------------------------------------------------------------------

  /** A manual correction (positive pays more, negative takes back), with a reason. */
  adjust(dto: CreateCommissionAdjustmentDto): Promise<CommissionEntryResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const [employee] = await this.employees.directory(tx, [dto.employeeId]);
      if (!employee || employee.deletedAt) {
        throw businessRule('UNKNOWN_EMPLOYEE', 'This staff member does not exist');
      }
      RequestContext.assertBranchAccess(employee.branchId);
      const branch = await this.branches.requireAccessible(tx, employee.branchId);
      await this.lock(tx, [employee.id]);
      const principal = RequestContext.requirePrincipal();
      const row = await tx.commission.create({
        data: {
          tenantId: RequestContext.requireTenantId(),
          branchId: employee.branchId,
          employeeId: employee.id,
          kind: 'ADJUSTMENT',
          earnedOn: dateColumn(localDate(new Date(), branch.effectiveTimezone)),
          amount: dto.amount,
          description: dto.reason,
          createdById: principal.userId,
          createdByName: principal.fullName,
        },
        include: { employee: { select: { fullName: true } } },
      });
      await this.audit.record(tx, {
        action: 'commission.adjusted',
        entityType: 'employee',
        entityId: employee.id,
        after: { amount: dto.amount, reason: dto.reason, entryId: row.id },
        metadata: { employee: employee.fullName },
      });
      return toEntryDto(row);
    });
  }

  // ---------------------------------------------------------------------------
  // Payroll (inside the payroll's transaction)
  // ---------------------------------------------------------------------------

  /** Per person: commission and tips not paid out yet, earned up to `endDate`. */
  async unsettled(
    tx: Tx,
    endDate: string,
    employeeIds?: readonly string[],
  ): Promise<Map<string, UnsettledPay>> {
    const groups = await tx.commission.groupBy({
      by: ['employeeId', 'kind'],
      where: {
        tenantId: RequestContext.requireTenantId(),
        settledPayrollId: null,
        earnedOn: { lte: dateColumn(endDate) },
        ...(employeeIds ? { employeeId: { in: [...employeeIds] } } : {}),
      },
      _sum: { amount: true },
    });
    const result = new Map<string, UnsettledPay>();
    for (const g of groups) {
      const pay = result.get(g.employeeId) ?? { commission: ZERO, tips: ZERO };
      const amount = money(g._sum.amount ?? new Prisma.Decimal(0));
      if (g.kind === 'TIP') pay.tips = sumMoney([pay.tips, amount]);
      else pay.commission = sumMoney([pay.commission, amount]);
      result.set(g.employeeId, pay);
    }
    return result;
  }

  /**
   * Marks the entries a payroll pays out (when its run is locked). Each
   * person's unpaid entries up to `endDate` must still add up to what the
   * payroll was approved with: otherwise 409 PAYROLL_CHANGED (a sale or
   * refund landed after approval; reopen and recalculate).
   */
  async settle(
    tx: Tx,
    endDate: string,
    payrolls: readonly {
      payrollId: string;
      employeeId: string;
      commission: string;
      tips: string;
    }[],
  ): Promise<void> {
    await this.lock(
      tx,
      payrolls.map((p) => p.employeeId),
    );
    const current = await this.unsettled(
      tx,
      endDate,
      payrolls.map((p) => p.employeeId),
    );
    for (const p of payrolls) {
      const now = current.get(p.employeeId) ?? { commission: ZERO, tips: ZERO };
      if (now.commission !== sumMoney([p.commission]) || now.tips !== sumMoney([p.tips])) {
        throw conflict(
          'PAYROLL_CHANGED',
          'Commissions or tips changed since this payroll was approved. Reopen it and recalculate.',
        );
      }
      await tx.commission.updateMany({
        where: {
          tenantId: RequestContext.requireTenantId(),
          employeeId: p.employeeId,
          settledPayrollId: null,
          earnedOn: { lte: dateColumn(endDate) },
        },
        data: { settledPayrollId: p.payrollId },
      });
    }
  }

  /** Serialises ledger writes per person (sorted: no deadlocks between people). */
  async lock(tx: Tx, employeeIds: readonly string[]): Promise<void> {
    for (const id of [...new Set(employeeIds)].sort()) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`commission:${id}`}, 0))`;
    }
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private entryBase(invoice: InvoiceCorrection) {
    return {
      tenantId: invoice.tenantId,
      branchId: invoice.branchId,
      earnedOn: dateColumn(invoice.businessDate),
      invoiceId: invoice.invoiceId,
      invoiceNumber: invoice.number,
    };
  }

  /** Earned entries of an invoice (not reversals), with what was taken back already. */
  private originals(tx: Tx, invoiceId: string) {
    return tx.commission.findMany({
      where: {
        tenantId: RequestContext.requireTenantId(),
        invoiceId,
        reversesId: null,
        kind: { in: ['COMMISSION', 'TIP'] },
      },
      include: { reversedBy: { select: { amount: true, baseAmount: true } } },
      orderBy: { createdAt: 'asc' },
    });
  }

  /** Commissionable sales (net of refunds) of a person between two dates. */
  private async salesBetween(
    tx: Tx,
    employeeId: string,
    from: string,
    to: string,
  ): Promise<string> {
    const sum = await tx.commission.aggregate({
      where: {
        tenantId: RequestContext.requireTenantId(),
        employeeId,
        kind: 'COMMISSION',
        earnedOn: { gte: dateColumn(from), lte: dateColumn(to) },
      },
      _sum: { baseAmount: true },
    });
    return money(sum._sum.baseAmount ?? new Prisma.Decimal(0));
  }

  private async ownEmployeeId(tx: Tx): Promise<string | null> {
    const principal = RequestContext.requirePrincipal();
    return (await this.employees.findByUser(tx, principal.userId))?.id ?? null;
  }

  /** Branch ids to filter by (one branch, or the caller's), or null for every branch. */
  private branchScope(branchId: string | undefined): string[] | null {
    const allowed = RequestContext.branchFilter();
    if (branchId) {
      if (allowed && !allowed.includes(branchId)) {
        throw new ForbiddenException('You do not have access to this branch');
      }
      return [branchId];
    }
    return allowed ? [...allowed] : null;
  }
}

function assertRange(from: string, to: string): void {
  if (to < from) throw businessRule('INVALID_RANGE', '"to" must not be before "from"');
  if (addDays(from, MAX_STATEMENT_DAYS - 1) < to) {
    throw businessRule('RANGE_TOO_LONG', `A statement covers at most ${MAX_STATEMENT_DAYS} days`);
  }
}

/** The calendar month containing a local date. */
function monthOf(date: string): { start: string; end: string } {
  const start = `${date.slice(0, 7)}-01`;
  const [y, m] = [Number(date.slice(0, 4)), Number(date.slice(5, 7))];
  const nextMonth = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return { start, end: addDays(nextMonth, -1) };
}

const sumOf = (
  rows: readonly { amount: Prisma.Decimal; baseAmount: Prisma.Decimal }[],
  key: 'amount' | 'baseAmount',
) => rows.reduce((sum, r) => sum.plus(r[key]), new Prisma.Decimal(0));

/** The rule figures an earned entry froze, copied onto its reversals. */
const frozenRule = (entry: {
  ruleId: string | null;
  ruleName: string | null;
  calcType: 'PERCENT' | 'FIXED' | null;
  rate: Prisma.Decimal | null;
  fixedAmount: Prisma.Decimal | null;
  tiered: boolean;
}) => ({
  ruleId: entry.ruleId,
  ruleName: entry.ruleName,
  calcType: entry.calcType,
  rate: entry.rate,
  fixedAmount: entry.fixedAmount,
  tiered: entry.tiered,
});

function totalsOf(
  parts: readonly { kind: CommissionKind; amount: string; base: string }[],
): CommissionTotalsDto {
  const of = (kind: CommissionKind, pick: 'amount' | 'base') =>
    sumMoney(parts.filter((p) => p.kind === kind).map((p) => p[pick]));
  const commission = of('COMMISSION', 'amount');
  const tips = of('TIP', 'amount');
  const adjustments = of('ADJUSTMENT', 'amount');
  return {
    sales: of('COMMISSION', 'base'),
    commission,
    tips,
    adjustments,
    total: sumMoney([commission, tips, adjustments]),
  };
}

function sumTotals(rows: readonly CommissionTotalsDto[]): CommissionTotalsDto {
  const sum = (key: keyof CommissionTotalsDto) => sumMoney(rows.map((r) => r[key]));
  return {
    sales: sum('sales'),
    commission: sum('commission'),
    tips: sum('tips'),
    adjustments: sum('adjustments'),
    total: sum('total'),
  };
}

export function toEntryDto(row: Row): CommissionEntryResponseDto {
  return {
    id: row.id,
    kind: row.kind,
    employeeId: row.employeeId,
    employeeName: row.employee.fullName,
    branchId: row.branchId,
    earnedOn: fromDateColumn(row.earnedOn),
    amount: money(row.amount),
    baseAmount: money(row.baseAmount),
    rule:
      row.kind === 'COMMISSION'
        ? {
            id: row.ruleId,
            name: row.ruleName,
            calcType: row.calcType,
            rate: row.rate?.toFixed(4) ?? null,
            fixedAmount: row.fixedAmount ? money(row.fixedAmount) : null,
            tiered: row.tiered,
          }
        : null,
    invoice:
      row.invoiceId && row.invoiceNumber ? { id: row.invoiceId, number: row.invoiceNumber } : null,
    creditNoteId: row.creditNoteId,
    description: row.description,
    reversesId: row.reversesId,
    settledPayrollId: row.settledPayrollId,
    createdBy: { userId: row.createdById, name: row.createdByName },
    createdAt: row.createdAt.toISOString(),
  };
}
