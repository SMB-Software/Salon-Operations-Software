import { Injectable, NotFoundException } from '@nestjs/common';
import { localDate } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { isUniqueViolation } from '../../common/errors/database-errors.js';
import { businessRule, conflict } from '../../common/errors/reasoned.exception.js';
import { dateColumn, fromDateColumn } from '../../common/validation/operations.validators.js';
import { PrismaService, type TenantTransaction } from '../../database/prisma.service.js';
import { type CashDrawerSession, Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { BranchesService } from '../branches/branches.service.js';
import type {
  CashDrawerSessionResponseDto,
  CloseDrawerDto,
  DrawerMovementDto,
  ListDrawerSessionsQuery,
  OpenDrawerDto,
} from './dto/sales.dto.js';

type Tx = TenantTransaction;
const ZERO = new Prisma.Decimal(0);

/**
 * The cash drawer of a branch (G-4, BR-S6): opened with a float, every cash
 * payment and refund belongs to the open session, pay-ins and pay-outs cover
 * cash moved outside a sale, and the day-end close compares the counted cash
 * with what should be there. A closed session is frozen (database trigger).
 *
 * Cash payments share-lock the open session and closing takes it exclusively,
 * so no cash can slip in while the drawer is being counted.
 */
@Injectable()
export class CashDrawerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly branches: BranchesService,
  ) {}

  current(branchId: string): Promise<CashDrawerSessionResponseDto | null> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const branch = await this.branches.requireAccessible(tx, branchId);
      const session = await tx.cashDrawerSession.findFirst({
        where: { tenantId: branch.tenantId, branchId: branch.id, status: 'OPEN' },
      });
      return session ? this.toDto(tx, session) : null;
    });
  }

  list(query: ListDrawerSessionsQuery): Promise<PaginatedResult<CashDrawerSessionResponseDto>> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const allowed = RequestContext.branchFilter();
      const where: Prisma.CashDrawerSessionWhereInput = {
        tenantId: RequestContext.requireTenantId(),
        ...(allowed ? { branchId: { in: [...allowed] } } : {}),
        ...(query.branchId ? { branchId: query.branchId } : {}),
      };
      if (query.branchId && allowed && !allowed.includes(query.branchId)) {
        return PaginatedResult.of([], 0, query);
      }
      const rows = await tx.cashDrawerSession.findMany({
        where,
        orderBy: [{ openedAt: query.order }, { id: query.order }],
        skip: query.skip,
        take: query.pageSize,
      });
      const total = await tx.cashDrawerSession.count({ where });
      const items: CashDrawerSessionResponseDto[] = [];
      for (const row of rows) items.push(await this.toDto(tx, row, false));
      return PaginatedResult.of(items, total, query);
    });
  }

  get(id: string): Promise<CashDrawerSessionResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => this.toDto(tx, await this.find(tx, id)));
  }

  open(dto: OpenDrawerDto): Promise<CashDrawerSessionResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const branch = await this.branches.requireAccessible(tx, dto.branchId);
      RequestContext.assertBranchAccess(branch.id);
      const principal = RequestContext.requirePrincipal();
      let session: CashDrawerSession;
      try {
        session = await tx.cashDrawerSession.create({
          data: {
            tenantId: branch.tenantId,
            branchId: branch.id,
            businessDate: dateColumn(localDate(new Date(), branch.effectiveTimezone)),
            openingFloat: dto.openingFloat,
            openedById: principal.userId,
            openedByName: principal.fullName,
          },
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw conflict('DRAWER_ALREADY_OPEN', 'The cash drawer of this branch is already open');
        }
        throw error;
      }
      await this.audit.record(tx, {
        action: 'cash-drawer.opened',
        entityType: 'cash-drawer-session',
        entityId: session.id,
        after: { branchId: branch.id, openingFloat: session.openingFloat },
      });
      return this.toDto(tx, session);
    });
  }

  addMovement(id: string, dto: DrawerMovementDto): Promise<CashDrawerSessionResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const session = await this.lockOpen(tx, id, 'SHARE');
      const principal = RequestContext.requirePrincipal();
      if (dto.type === 'PAY_OUT') {
        const { expected } = await this.figures(tx, session);
        if (expected.lessThan(dto.amount)) {
          throw businessRule(
            'NOT_ENOUGH_CASH',
            'There is not that much cash in the drawer by the records',
          );
        }
      }
      const movement = await tx.cashDrawerMovement.create({
        data: {
          tenantId: session.tenantId,
          sessionId: session.id,
          type: dto.type,
          amount: dto.amount,
          reason: dto.reason,
          createdById: principal.userId,
          createdByName: principal.fullName,
        },
      });
      await this.audit.record(tx, {
        action: dto.type === 'PAY_IN' ? 'cash-drawer.pay-in' : 'cash-drawer.pay-out',
        entityType: 'cash-drawer-session',
        entityId: session.id,
        after: { movementId: movement.id, amount: movement.amount, reason: movement.reason },
      });
      return this.toDto(tx, session);
    });
  }

  /** Day-end close: freezes expected and counted cash and the difference. */
  close(id: string, dto: CloseDrawerDto): Promise<CashDrawerSessionResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const session = await this.lockOpen(tx, id, 'UPDATE');
      const principal = RequestContext.requirePrincipal();
      const { expected } = await this.figures(tx, session);
      const counted = new Prisma.Decimal(dto.countedCash);
      const closed = await tx.cashDrawerSession.update({
        where: { id: session.id },
        data: {
          status: 'CLOSED',
          expectedCash: expected,
          countedCash: counted,
          difference: counted.minus(expected),
          closedAt: new Date(),
          closedById: principal.userId,
          closedByName: principal.fullName,
          closeNote: dto.note ?? null,
        },
      });
      await this.audit.record(tx, {
        action: 'cash-drawer.closed',
        entityType: 'cash-drawer-session',
        entityId: session.id,
        after: {
          expectedCash: closed.expectedCash,
          countedCash: closed.countedCash,
          difference: closed.difference,
        },
        metadata: dto.note ? { note: dto.note } : null,
      });
      return this.toDto(tx, closed);
    });
  }

  /**
   * For a cash payment or refund at `branchId`: the open session, share-locked
   * until the caller commits. 422 DRAWER_CLOSED when there is none.
   */
  async requireOpen(tx: Tx, branchId: string): Promise<string> {
    const [row] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM cash_drawer_sessions
      WHERE tenant_id = ${RequestContext.requireTenantId()}::uuid
        AND branch_id = ${branchId}::uuid AND status = 'OPEN'
      FOR SHARE`;
    if (!row) {
      throw businessRule(
        'DRAWER_CLOSED',
        'Open the cash drawer of this branch before taking or giving back cash',
      );
    }
    return row.id;
  }

  /** Cash in and out of a session, and what should be in the drawer now. */
  private async figures(tx: Tx, session: CashDrawerSession) {
    const where = { tenantId: session.tenantId, cashDrawerSessionId: session.id };
    const payments = await tx.payment.groupBy({
      by: ['kind'],
      where: { ...where, methodType: 'CASH' },
      _sum: { amount: true },
    });
    const movements = await tx.cashDrawerMovement.groupBy({
      by: ['type'],
      where: { tenantId: session.tenantId, sessionId: session.id },
      _sum: { amount: true },
    });
    const received = payments.find((p) => p.kind === 'PAYMENT')?._sum.amount ?? ZERO;
    const refunded = payments.find((p) => p.kind === 'REFUND')?._sum.amount ?? ZERO;
    const payIns = movements.find((m) => m.type === 'PAY_IN')?._sum.amount ?? ZERO;
    const payOuts = movements.find((m) => m.type === 'PAY_OUT')?._sum.amount ?? ZERO;
    const expected = session.openingFloat
      .plus(received)
      .minus(refunded)
      .plus(payIns)
      .minus(payOuts);
    return { received, refunded, payIns, payOuts, expected };
  }

  private async lockOpen(tx: Tx, id: string, mode: 'SHARE' | 'UPDATE'): Promise<CashDrawerSession> {
    const tenantId = RequestContext.requireTenantId();
    if (mode === 'UPDATE') {
      await tx.$queryRaw`SELECT id FROM cash_drawer_sessions
        WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE`;
    } else {
      await tx.$queryRaw`SELECT id FROM cash_drawer_sessions
        WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR SHARE`;
    }
    const session = await this.find(tx, id);
    RequestContext.assertBranchAccess(session.branchId);
    if (session.status !== 'OPEN') {
      throw conflict('DRAWER_CLOSED', 'This cash drawer session is already closed');
    }
    return session;
  }

  /** 404 for unknown, other-tenant and inaccessible sessions alike. */
  private async find(tx: Tx, id: string): Promise<CashDrawerSession> {
    const session = await tx.cashDrawerSession.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId() },
    });
    if (!session || !RequestContext.canAccessBranch(session.branchId)) {
      throw new NotFoundException('Cash drawer session not found');
    }
    return session;
  }

  private async toDto(
    tx: Tx,
    session: CashDrawerSession,
    withMovements = true,
  ): Promise<CashDrawerSessionResponseDto> {
    const f = await this.figures(tx, session);
    const movements = withMovements
      ? await tx.cashDrawerMovement.findMany({
          where: { tenantId: session.tenantId, sessionId: session.id },
          orderBy: { createdAt: 'asc' },
        })
      : [];
    return {
      id: session.id,
      branchId: session.branchId,
      status: session.status,
      businessDate: fromDateColumn(session.businessDate),
      openedAt: session.openedAt.toISOString(),
      openedBy: session.openedByName,
      openingFloat: session.openingFloat.toFixed(2),
      cashReceived: f.received.toFixed(2),
      cashRefunded: f.refunded.toFixed(2),
      payIns: f.payIns.toFixed(2),
      payOuts: f.payOuts.toFixed(2),
      expectedCash: (session.expectedCash ?? f.expected).toFixed(2),
      countedCash: session.countedCash?.toFixed(2) ?? null,
      difference: session.difference?.toFixed(2) ?? null,
      closedAt: session.closedAt?.toISOString() ?? null,
      closedBy: session.closedByName,
      closeNote: session.closeNote,
      movements: movements.map((m) => ({
        id: m.id,
        type: m.type,
        amount: m.amount.toFixed(2),
        reason: m.reason,
        createdBy: m.createdByName,
        createdAt: m.createdAt.toISOString(),
      })),
    };
  }
}
