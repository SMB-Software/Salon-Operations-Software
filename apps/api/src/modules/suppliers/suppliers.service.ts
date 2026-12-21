import { Injectable, NotFoundException } from '@nestjs/common';
import { normalizePhone } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { isUniqueViolation } from '../../common/errors/database-errors.js';
import { businessRule, conflict } from '../../common/errors/reasoned.exception.js';
import { ValidationFailedException } from '../../common/validation/validation.js';
import { PrismaService, type TenantTransaction } from '../../database/prisma.service.js';
import type { Prisma, Supplier } from '../../generated/prisma/client.js';
import { diffSnapshots } from '../audit/audit-snapshot.js';
import { AuditService } from '../audit/audit.service.js';
import type {
  CreateSupplierDto,
  ListSuppliersQuery,
  SupplierResponseDto,
  UpdateSupplierDto,
} from './dto/suppliers.dto.js';

type Tx = TenantTransaction;

const PHONE_MESSAGE = 'Enter a valid phone number, e.g. 011 234 5678 or +94112345678';

/**
 * Suppliers (Phase 6, BR-I3): who the business buys stock from. Retired,
 * never deleted: purchase orders and receipts refer to them. Inventory reads
 * them through `forOrder()` (an active supplier) and `summaries()`.
 */
@Injectable()
export class SuppliersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list(query: ListSuppliersQuery): Promise<PaginatedResult<SupplierResponseDto>> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const term = query.search?.trim();
      const where: Prisma.SupplierWhereInput = {
        tenantId: RequestContext.requireTenantId(),
        ...(query.active !== undefined ? { isActive: query.active } : {}),
        ...(term
          ? {
              OR: [
                { name: { contains: term, mode: 'insensitive' } },
                { contactName: { contains: term, mode: 'insensitive' } },
                { email: { contains: term.toLowerCase() } },
              ],
            }
          : {}),
      };
      const rows = await tx.supplier.findMany({
        where,
        orderBy: [{ isActive: 'desc' }, { name: 'asc' }, { id: 'asc' }],
        skip: query.skip,
        take: query.pageSize,
      });
      const total = await tx.supplier.count({ where });
      return PaginatedResult.of(rows.map(toSupplierDto), total, query);
    });
  }

  get(id: string): Promise<SupplierResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => toSupplierDto(await this.find(tx, id)));
  }

  create(dto: CreateSupplierDto): Promise<SupplierResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const row = await guardName(() =>
        tx.supplier.create({
          data: {
            tenantId: RequestContext.requireTenantId(),
            name: dto.name,
            contactName: dto.contactName ?? null,
            phone: normalise(dto.phone),
            email: dto.email ?? null,
            address: dto.address ?? null,
            taxNumber: dto.taxNumber ?? null,
            notes: dto.notes ?? null,
            isActive: dto.isActive ?? true,
          },
        }),
      );
      await this.audit.record(tx, {
        action: 'supplier.created',
        entityType: 'supplier',
        entityId: row.id,
        after: snapshot(row),
      });
      return toSupplierDto(row);
    });
  }

  update(id: string, dto: UpdateSupplierDto): Promise<SupplierResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const before = await this.find(tx, id);
      const row = await guardName(() =>
        tx.supplier.update({
          where: { id },
          data: {
            ...(dto.name !== undefined ? { name: dto.name } : {}),
            ...(dto.contactName !== undefined ? { contactName: dto.contactName } : {}),
            ...(dto.phone !== undefined ? { phone: normalise(dto.phone) } : {}),
            ...(dto.email !== undefined ? { email: dto.email } : {}),
            ...(dto.address !== undefined ? { address: dto.address } : {}),
            ...(dto.taxNumber !== undefined ? { taxNumber: dto.taxNumber } : {}),
            ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
            ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          },
        }),
      );
      const diff = diffSnapshots(snapshot(before), snapshot(row));
      if (diff) {
        await this.audit.record(tx, {
          action: 'supplier.updated',
          entityType: 'supplier',
          entityId: id,
          ...diff,
        });
      }
      return toSupplierDto(row);
    });
  }

  // --- For inventory (in the caller's transaction) ------------------------------

  /** An active supplier to order from or receive against (422 UNKNOWN_SUPPLIER otherwise). */
  async forOrder(tx: Tx, id: string): Promise<{ id: string; name: string }> {
    const row = await tx.supplier.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId(), isActive: true },
      select: { id: true, name: true },
    });
    if (!row) throw businessRule('UNKNOWN_SUPPLIER', 'Choose an active supplier');
    return row;
  }

  private async find(tx: Tx, id: string): Promise<Supplier> {
    const row = await tx.supplier.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId() },
    });
    if (!row) throw new NotFoundException('Supplier not found');
    return row;
  }
}

function normalise(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const e164 = normalizePhone(phone, RequestContext.requireTenantRegion().countryCode);
  if (!e164) throw new ValidationFailedException({ phone: [PHONE_MESSAGE] });
  return e164;
}

async function guardName<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw conflict('SUPPLIER_NAME_TAKEN', 'A supplier with this name exists');
    }
    throw error;
  }
}

function snapshot(row: Supplier) {
  return {
    name: row.name,
    contactName: row.contactName,
    phone: row.phone,
    email: row.email,
    address: row.address,
    taxNumber: row.taxNumber,
    notes: row.notes,
    isActive: row.isActive,
  };
}

export function toSupplierDto(row: Supplier): SupplierResponseDto {
  return {
    id: row.id,
    name: row.name,
    contactName: row.contactName,
    phone: row.phone,
    email: row.email,
    address: row.address,
    taxNumber: row.taxNumber,
    notes: row.notes,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
