import { Injectable, NotFoundException } from '@nestjs/common';
import {
  type CustomerSegment,
  localDate,
  type MessageChannel,
  type SegmentPreview,
  type SegmentRules,
  validateSegmentRules,
} from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { conflict } from '../../common/errors/reasoned.exception.js';
import { ValidationFailedException } from '../../common/validation/validation.js';
import { PrismaService } from '../../database/prisma.service.js';
import { Prisma, type CustomerSegment as SegmentRow } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { BranchesService } from '../branches/branches.service.js';
import { MessageContextReader } from '../notifications/message-context.js';
import type {
  CreateSegmentDto,
  ListSegmentsQuery,
  PreviewSegmentDto,
  SegmentRulesDto,
  UpdateSegmentDto,
} from './dto/marketing.dto.js';

type Tx = Prisma.TransactionClient;

const SAMPLE_SIZE = 10;

/** A client a campaign can reach on a channel: consent to marketing there, and an address. */
const REACHABLE: Record<MessageChannel, Prisma.Sql> = {
  SMS: Prisma.sql`c.marketing_sms AND c.phone IS NOT NULL`,
  WHATSAPP: Prisma.sql`c.marketing_whatsapp AND c.phone IS NOT NULL`,
  EMAIL: Prisma.sql`c.marketing_email AND c.email IS NOT NULL`,
};

/**
 * Customer segments (BR-N2): saved rules over clients (visits, spend,
 * birthday, membership...). A segment is evaluated when used, so it always
 * holds the clients who match now.
 */
@Injectable()
export class SegmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly branches: BranchesService,
    private readonly context: MessageContextReader,
  ) {}

  list(query: ListSegmentsQuery): Promise<PaginatedResult<CustomerSegment>> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const where: Prisma.CustomerSegmentWhereInput = {
        tenantId: RequestContext.requireTenantId(),
        ...(query.includeArchived ? {} : { archivedAt: null }),
        ...(query.search ? { name: { contains: query.search, mode: 'insensitive' } } : {}),
      };
      // One connection per transaction: queries run one after the other.
      const rows = await tx.customerSegment.findMany({
        where,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: query.skip,
        take: query.pageSize,
      });
      const total = await tx.customerSegment.count({ where });
      return PaginatedResult.of(rows.map(toSegmentDto), total, query);
    });
  }

  get(id: string): Promise<CustomerSegment> {
    return this.prisma.withCurrentTenant(async (tx) => toSegmentDto(await this.find(tx, id)));
  }

  create(dto: CreateSegmentDto): Promise<CustomerSegment> {
    const tenantId = RequestContext.requireTenantId();
    return this.prisma.withCurrentTenant(async (tx) => {
      const rules = await this.checkRules(tx, tenantId, dto.rules);
      await this.assertNameFree(tx, tenantId, dto.name);
      const row = await tx.customerSegment.create({
        data: {
          tenantId,
          name: dto.name,
          description: dto.description ?? null,
          rules: rules as Prisma.InputJsonValue,
          createdById: RequestContext.principal()?.userId ?? null,
        },
      });
      await this.audit.record(tx, {
        action: 'customer-segment.created',
        entityType: 'customer-segment',
        entityId: row.id,
        after: { name: row.name, rules },
      });
      return toSegmentDto(row);
    });
  }

  update(id: string, dto: UpdateSegmentDto): Promise<CustomerSegment> {
    const tenantId = RequestContext.requireTenantId();
    return this.prisma.withCurrentTenant(async (tx) => {
      const before = await this.find(tx, id);
      const rules = dto.rules ? await this.checkRules(tx, tenantId, dto.rules) : undefined;
      if (dto.name !== undefined && dto.name.toLowerCase() !== before.name.toLowerCase()) {
        await this.assertNameFree(tx, tenantId, dto.name, id);
      }
      const archivedAt =
        dto.archived === undefined
          ? undefined
          : dto.archived
            ? (before.archivedAt ?? new Date())
            : null;
      const row = await tx.customerSegment.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(rules ? { rules: rules as Prisma.InputJsonValue } : {}),
          ...(archivedAt !== undefined ? { archivedAt } : {}),
        },
      });
      await this.audit.record(tx, {
        action: 'customer-segment.updated',
        entityType: 'customer-segment',
        entityId: id,
        before: { name: before.name, rules: before.rules, archived: before.archivedAt !== null },
        after: { name: row.name, rules: row.rules, archived: row.archivedAt !== null },
      });
      return toSegmentDto(row);
    });
  }

  /** How many clients match the rules and how many a campaign could reach. */
  preview(dto: PreviewSegmentDto): Promise<SegmentPreview> {
    const tenantId = RequestContext.requireTenantId();
    return this.prisma.withCurrentTenant(async (tx) => {
      const rules = await this.checkRules(tx, tenantId, dto.rules);
      return this.evaluate(tx, tenantId, rules, dto.channel ?? null);
    });
  }

  /** Counts of a saved segment (the campaign editor shows who it reaches). */
  previewSaved(id: string, channel: MessageChannel | null): Promise<SegmentPreview> {
    const tenantId = RequestContext.requireTenantId();
    return this.prisma.withCurrentTenant(async (tx) => {
      const row = await this.find(tx, id);
      return this.evaluate(tx, tenantId, row.rules as SegmentRules, channel);
    });
  }

  /**
   * Ids of the clients matching the rules who can receive marketing on
   * `channel`, in a stable order. Used by campaigns when they go out.
   */
  async reachableIds(
    tx: Tx,
    tenantId: string,
    rules: SegmentRules,
    channel: MessageChannel,
  ): Promise<string[]> {
    const where = await this.whereSql(tx, tenantId, rules);
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT c.id FROM customers c
       WHERE ${where} AND ${REACHABLE[channel]}
       ORDER BY c.id`;
    return rows.map((r) => r.id);
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  async find(tx: Tx, id: string): Promise<SegmentRow> {
    const row = await tx.customerSegment.findFirst({
      where: { tenantId: RequestContext.requireTenantId(), id },
    });
    if (!row) throw new NotFoundException('Segment not found');
    return row;
  }

  private async assertNameFree(tx: Tx, tenantId: string, name: string, exceptId?: string) {
    const clash = await tx.customerSegment.findFirst({
      where: {
        tenantId,
        name: { equals: name, mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true },
    });
    if (clash) throw conflict('NAME_TAKEN', 'A segment with this name already exists');
  }

  /** The rules without empty conditions, after checking them. */
  private async checkRules(tx: Tx, tenantId: string, dto: SegmentRulesDto): Promise<SegmentRules> {
    const rules = cleanRules(dto);
    const errors = validateSegmentRules(rules);
    if (Object.keys(errors).length) {
      throw new ValidationFailedException(
        Object.fromEntries(Object.entries(errors).map(([k, v]) => [`rules.${k}`, [v]])),
      );
    }
    if (rules.branchIds?.length) {
      await this.branches.assertBranchesExist(tx, tenantId, rules.branchIds);
    }
    return rules;
  }

  private async evaluate(
    tx: Tx,
    tenantId: string,
    rules: SegmentRules,
    channel: MessageChannel | null,
  ): Promise<SegmentPreview> {
    const where = await this.whereSql(tx, tenantId, rules);
    const reach = channel ? REACHABLE[channel] : Prisma.sql`FALSE`;
    const [counts] = await tx.$queryRaw<{ matching: bigint; reachable: bigint }[]>`
      SELECT count(*) AS matching, count(*) FILTER (WHERE ${reach}) AS reachable
        FROM customers c WHERE ${where}`;
    const sample = await tx.$queryRaw<{ id: string; full_name: string }[]>`
      SELECT c.id, c.full_name FROM customers c
       WHERE ${where} ${channel ? Prisma.sql`AND ${reach}` : Prisma.empty}
       ORDER BY c.full_name, c.id LIMIT ${SAMPLE_SIZE}`;
    return {
      matching: Number(counts?.matching ?? 0),
      reachable: Number(counts?.reachable ?? 0),
      sample: sample.map((r) => ({ id: r.id, fullName: r.full_name })),
    };
  }

  /**
   * The rules as a SQL condition over `customers c`. Visits are completed
   * appointments; spend is paid invoices less credit notes; both at the
   * given branches (all when none).
   */
  private async whereSql(tx: Tx, tenantId: string, rules: SegmentRules): Promise<Prisma.Sql> {
    const parts: Prisma.Sql[] = [
      Prisma.sql`c.tenant_id = ${tenantId}::uuid`,
      Prisma.sql`c.deleted_at IS NULL`,
    ];
    const branches = rules.branchIds?.length
      ? Prisma.sql`AND branch_id = ANY(${rules.branchIds}::uuid[])`
      : Prisma.empty;
    const visits = (condition: Prisma.Sql) => Prisma.sql`(
      SELECT ${condition} FROM appointments
       WHERE tenant_id = c.tenant_id AND customer_id = c.id AND status = 'COMPLETED' ${branches})`;
    const lastVisit = visits(Prisma.sql`max(coalesce(completed_at, starts_at))`);

    if (rules.branchIds?.length && !rules.neverVisited) {
      // "Clients of these branches": a visit or a sale there.
      parts.push(Prisma.sql`(
        EXISTS (SELECT 1 FROM appointments WHERE tenant_id = c.tenant_id AND customer_id = c.id
                  AND status = 'COMPLETED' ${branches})
        OR EXISTS (SELECT 1 FROM invoices WHERE tenant_id = c.tenant_id AND customer_id = c.id
                  AND status = 'PAID' ${branches}))`);
    }
    if (rules.neverVisited) parts.push(Prisma.sql`${lastVisit} IS NULL`);
    if (rules.lastVisitOlderThanDays) {
      parts.push(
        Prisma.sql`${lastVisit} <= now() - make_interval(days => ${rules.lastVisitOlderThanDays}::int)`,
      );
    }
    if (rules.lastVisitWithinDays) {
      parts.push(
        Prisma.sql`${lastVisit} > now() - make_interval(days => ${rules.lastVisitWithinDays}::int)`,
      );
    }
    if (rules.minVisits) {
      parts.push(Prisma.sql`${visits(Prisma.sql`count(*)`)} >= ${rules.minVisits}::int`);
    }
    if (rules.minSpend) {
      parts.push(Prisma.sql`(
        SELECT coalesce(sum(total - credited_total), 0) FROM invoices
         WHERE tenant_id = c.tenant_id AND customer_id = c.id AND status = 'PAID' ${branches}
      ) >= ${rules.minSpend}::numeric`);
    }
    if (rules.genders?.length) {
      parts.push(Prisma.sql`c.gender::text = ANY(${rules.genders}::text[])`);
    }
    if (rules.birthdayMonth) {
      parts.push(Prisma.sql`extract(month FROM c.date_of_birth) = ${rules.birthdayMonth}::int`);
    }
    if (rules.createdWithinDays) {
      parts.push(
        Prisma.sql`c.created_at > now() - make_interval(days => ${rules.createdWithinDays}::int)`,
      );
    }
    if (rules.hasActiveMembership !== undefined) {
      const { timezone } = await this.context.business(tx, tenantId);
      const today = localDate(new Date(), timezone);
      const active = Prisma.sql`EXISTS (
        SELECT 1 FROM customer_memberships m
         WHERE m.tenant_id = c.tenant_id AND m.customer_id = c.id AND m.status = 'ACTIVE'
           AND m.starts_on <= ${today}::date AND m.ends_on >= ${today}::date)`;
      parts.push(rules.hasActiveMembership ? active : Prisma.sql`NOT ${active}`);
    }
    return Prisma.join(parts, ' AND ');
  }
}

/** Drops unset and empty conditions, so stored rules hold only what applies. */
export function cleanRules(dto: SegmentRulesDto | SegmentRules): SegmentRules {
  const rules: SegmentRules = {};
  if (dto.branchIds?.length) rules.branchIds = [...dto.branchIds];
  if (dto.lastVisitOlderThanDays) rules.lastVisitOlderThanDays = dto.lastVisitOlderThanDays;
  if (dto.lastVisitWithinDays) rules.lastVisitWithinDays = dto.lastVisitWithinDays;
  if (dto.neverVisited) rules.neverVisited = true;
  if (dto.minVisits) rules.minVisits = dto.minVisits;
  if (dto.minSpend && Number(dto.minSpend) > 0) rules.minSpend = dto.minSpend;
  if (dto.genders?.length) rules.genders = [...dto.genders];
  if (dto.birthdayMonth) rules.birthdayMonth = dto.birthdayMonth;
  if (dto.createdWithinDays) rules.createdWithinDays = dto.createdWithinDays;
  if (typeof dto.hasActiveMembership === 'boolean') {
    rules.hasActiveMembership = dto.hasActiveMembership;
  }
  return rules;
}

export function toSegmentDto(row: SegmentRow): CustomerSegment {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    rules: row.rules as SegmentRules,
    isArchived: row.archivedAt !== null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
