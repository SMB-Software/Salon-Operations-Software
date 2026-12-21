import { Injectable, NotFoundException } from '@nestjs/common';
import { DEFAULT_EXPENSE_CATEGORIES } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { isUniqueViolation } from '../../common/errors/database-errors.js';
import { businessRule, conflict } from '../../common/errors/reasoned.exception.js';
import { PrismaService, type TenantTransaction } from '../../database/prisma.service.js';
import type { ExpenseCategory } from '../../generated/prisma/client.js';
import { diffSnapshots } from '../audit/audit-snapshot.js';
import { AuditService } from '../audit/audit.service.js';
import type {
  CreateExpenseCategoryDto,
  ExpenseCategoryResponseDto,
  ListExpenseCategoriesQuery,
  UpdateExpenseCategoryDto,
} from './dto/expenses.dto.js';

type Tx = TenantTransaction;

/**
 * Expense categories: a business starts with a usual set (created the first
 * time they are read) and renames, adds or retires them. Never deleted.
 */
@Injectable()
export class ExpenseCategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list(query: ListExpenseCategoriesQuery): Promise<ExpenseCategoryResponseDto[]> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      if ((await tx.expenseCategory.count({ where: { tenantId } })) === 0) {
        await tx.expenseCategory.createMany({
          data: DEFAULT_EXPENSE_CATEGORIES.map((name) => ({ tenantId, name })),
          skipDuplicates: true,
        });
      }
      const rows = await tx.expenseCategory.findMany({
        where: { tenantId, ...(query.active !== undefined ? { isActive: query.active } : {}) },
        orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      });
      return rows.map(toCategoryDto);
    });
  }

  create(dto: CreateExpenseCategoryDto): Promise<ExpenseCategoryResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const row = await guardName(() =>
        tx.expenseCategory.create({
          data: {
            tenantId: RequestContext.requireTenantId(),
            name: dto.name,
            description: dto.description ?? null,
            isActive: dto.isActive ?? true,
          },
        }),
      );
      await this.audit.record(tx, {
        action: 'expense-category.created',
        entityType: 'expense-category',
        entityId: row.id,
        after: snapshot(row),
      });
      return toCategoryDto(row);
    });
  }

  update(id: string, dto: UpdateExpenseCategoryDto): Promise<ExpenseCategoryResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const before = await this.find(tx, id);
      const row = await guardName(() =>
        tx.expenseCategory.update({
          where: { id },
          data: {
            ...(dto.name !== undefined ? { name: dto.name } : {}),
            ...(dto.description !== undefined ? { description: dto.description } : {}),
            ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          },
        }),
      );
      const diff = diffSnapshots(snapshot(before), snapshot(row));
      if (diff) {
        await this.audit.record(tx, {
          action: 'expense-category.updated',
          entityType: 'expense-category',
          entityId: id,
          ...diff,
        });
      }
      return toCategoryDto(row);
    });
  }

  /** An active category for a new or changed expense (422 UNKNOWN_CATEGORY otherwise). */
  async forExpense(tx: Tx, id: string): Promise<ExpenseCategory> {
    const row = await tx.expenseCategory.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId(), isActive: true },
    });
    if (!row) throw businessRule('UNKNOWN_CATEGORY', 'Choose an active expense category');
    return row;
  }

  private async find(tx: Tx, id: string): Promise<ExpenseCategory> {
    const row = await tx.expenseCategory.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId() },
    });
    if (!row) throw new NotFoundException('Expense category not found');
    return row;
  }
}

async function guardName<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw conflict('CATEGORY_NAME_TAKEN', 'An expense category with this name exists');
    }
    throw error;
  }
}

const snapshot = (row: ExpenseCategory) => ({
  name: row.name,
  description: row.description,
  isActive: row.isActive,
});

export function toCategoryDto(row: ExpenseCategory): ExpenseCategoryResponseDto {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
