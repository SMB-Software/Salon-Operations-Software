import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, NotFoundException, type StreamableFile } from '@nestjs/common';
import {
  type AttachmentContentType,
  EXPENSE_PAYMENT_METHOD_LABELS,
  type ExportFormat,
  localDate,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_EXPENSE,
  sumMoney,
} from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { exportSheets } from '../../common/export/file.js';
import { col } from '../../common/export/table.js';
import { businessRule, conflict } from '../../common/errors/reasoned.exception.js';
import { dateColumn, fromDateColumn } from '../../common/validation/operations.validators.js';
import { AppConfigService } from '../../config/app-config.service.js';
import { PrismaService, type TenantTransaction } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { diffSnapshots } from '../audit/audit-snapshot.js';
import { AuditService } from '../audit/audit.service.js';
import { BranchesService } from '../branches/branches.service.js';
import { cleanFileName, EXTENSION, sha256Hex, sniffContentType } from '../storage/file-content.js';
import { FILE_STORAGE, type FileStorage } from '../storage/file-storage.js';
import { ExpenseCategoriesService } from './expense-categories.service.js';
import type {
  CreateExpenseDto,
  ExpenseFilterQuery,
  ExpenseResponseDto,
  ExpenseTotalsDto,
  ExportExpensesQuery,
  FileLinkDto,
  ListExpensesQuery,
  UpdateExpenseDto,
  VoidExpenseDto,
} from './dto/expenses.dto.js';
import { EXPENSE_INCLUDE, type ExpenseRow, toExpenseDto } from './expenses.mapper.js';

type Tx = TenantTransaction;

/** The most rows one export writes. */
export const MAX_EXPORT_ROWS = 10_000;

/** A file as multer hands it over (memory storage). */
export interface UploadedFileInput {
  buffer: Buffer;
  originalname?: string;
  size: number;
}

/**
 * Expenses (Phase 7, BR-F1): running costs of a branch, with receipt files.
 * An expense is changed until it is voided (never deleted); reports count
 * active expenses by their local date. Every change is audited.
 */
@Injectable()
export class ExpensesService {
  private readonly logger = new Logger(ExpensesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly branches: BranchesService,
    private readonly categories: ExpenseCategoriesService,
    private readonly config: AppConfigService,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
  ) {}

  list(query: ListExpensesQuery): Promise<PaginatedResult<ExpenseResponseDto>> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const where = this.where(query);
      const rows = await tx.expense.findMany({
        where,
        include: EXPENSE_INCLUDE,
        orderBy: [{ expenseDate: query.order }, { createdAt: query.order }, { id: query.order }],
        skip: query.skip,
        take: query.pageSize,
      });
      const total = await tx.expense.count({ where });
      return PaginatedResult.of(rows.map(toExpenseDto), total, query);
    });
  }

  totals(query: ExpenseFilterQuery): Promise<ExpenseTotalsDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const result = await tx.expense.aggregate({
        where: this.where(query),
        _count: { _all: true },
        _sum: { amount: true },
      });
      return {
        count: result._count._all,
        amount: sumMoney([result._sum.amount?.toFixed(2) ?? '0']),
      };
    });
  }

  get(id: string): Promise<ExpenseResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => toExpenseDto(await this.find(tx, id)));
  }

  create(dto: CreateExpenseDto): Promise<ExpenseResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const tenantId = RequestContext.requireTenantId();
      await this.checkDate(tx, dto.branchId, dto.expenseDate);
      await this.categories.forExpense(tx, dto.categoryId);
      const principal = RequestContext.requirePrincipal();
      const row = await tx.expense.create({
        data: {
          tenantId,
          branchId: dto.branchId,
          categoryId: dto.categoryId,
          expenseDate: dateColumn(dto.expenseDate),
          description: dto.description,
          amount: dto.amount,
          paymentMethod: dto.paymentMethod ?? 'CASH',
          payee: dto.payee ?? null,
          reference: dto.reference ?? null,
          notes: dto.notes ?? null,
          createdById: principal.userId,
          createdByName: principal.fullName,
        },
        include: EXPENSE_INCLUDE,
      });
      await this.audit.record(tx, {
        action: 'expense.recorded',
        entityType: 'expense',
        entityId: row.id,
        after: snapshot(row),
      });
      return toExpenseDto(row);
    });
  }

  update(id: string, dto: UpdateExpenseDto): Promise<ExpenseResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const before = await this.find(tx, id);
      assertActive(before);
      const branchId = dto.branchId ?? before.branchId;
      const expenseDate = dto.expenseDate ?? fromDateColumn(before.expenseDate);
      if (dto.branchId !== undefined || dto.expenseDate !== undefined) {
        await this.checkDate(tx, branchId, expenseDate);
      }
      if (dto.categoryId !== undefined && dto.categoryId !== before.categoryId) {
        await this.categories.forExpense(tx, dto.categoryId);
      }
      const row = await tx.expense.update({
        where: { id },
        data: {
          ...(dto.branchId !== undefined ? { branchId: dto.branchId } : {}),
          ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId } : {}),
          ...(dto.expenseDate !== undefined ? { expenseDate: dateColumn(dto.expenseDate) } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.amount !== undefined ? { amount: dto.amount } : {}),
          ...(dto.paymentMethod !== undefined ? { paymentMethod: dto.paymentMethod } : {}),
          ...(dto.payee !== undefined ? { payee: dto.payee } : {}),
          ...(dto.reference !== undefined ? { reference: dto.reference } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
        },
        include: EXPENSE_INCLUDE,
      });
      const diff = diffSnapshots(snapshot(before), snapshot(row));
      if (diff) {
        await this.audit.record(tx, {
          action: 'expense.updated',
          entityType: 'expense',
          entityId: id,
          ...diff,
        });
      }
      return toExpenseDto(row);
    });
  }

  void(id: string, dto: VoidExpenseDto): Promise<ExpenseResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const before = await this.find(tx, id);
      assertActive(before);
      const principal = RequestContext.requirePrincipal();
      const row = await tx.expense.update({
        where: { id },
        data: {
          status: 'VOID',
          voidedAt: new Date(),
          voidedById: principal.userId,
          voidedByName: principal.fullName,
          voidReason: dto.reason,
        },
        include: EXPENSE_INCLUDE,
      });
      await this.audit.record(tx, {
        action: 'expense.voided',
        entityType: 'expense',
        entityId: id,
        before: snapshot(before),
        metadata: { reason: dto.reason },
      });
      return toExpenseDto(row);
    });
  }

  // --- Receipts ---------------------------------------------------------------------

  /**
   * Stores a receipt. The type is sniffed from the bytes; the key is made
   * here. The file is written before the row, and removed again if the row
   * cannot be written, so no row ever points at a missing file.
   */
  addAttachment(
    expenseId: string,
    file: UploadedFileInput | undefined,
  ): Promise<ExpenseResponseDto> {
    if (!file?.buffer?.length) {
      throw businessRule('FILE_REQUIRED', 'Choose a photo or PDF of the receipt');
    }
    if (file.size > MAX_ATTACHMENT_BYTES || file.buffer.length > MAX_ATTACHMENT_BYTES) {
      throw businessRule('FILE_TOO_LARGE', 'A receipt can be at most 5 MB');
    }
    const type = sniffContentType(file.buffer);
    if (!type) {
      throw businessRule(
        'UNSUPPORTED_FILE_TYPE',
        'Receipts must be JPEG, PNG or WebP photos or PDFs',
      );
    }
    return this.prisma.withTenant(
      RequestContext.requireTenantId(),
      async (tx) => {
        const tenantId = RequestContext.requireTenantId();
        const expense = await this.find(tx, expenseId);
        assertActive(expense);
        if (expense.attachments.length >= MAX_ATTACHMENTS_PER_EXPENSE) {
          throw businessRule(
            'TOO_MANY_ATTACHMENTS',
            `An expense can have at most ${MAX_ATTACHMENTS_PER_EXPENSE} receipts`,
          );
        }
        const key = `tenants/${tenantId}/expenses/${expenseId}/${randomUUID()}.${EXTENSION[type]}`;
        const fileName = cleanFileName(file.originalname, type);
        await this.storage.put(key, file.buffer, type);
        try {
          const principal = RequestContext.requirePrincipal();
          const attachment = await tx.expenseAttachment.create({
            data: {
              tenantId,
              expenseId,
              storageKey: key,
              fileName,
              contentType: type,
              sizeBytes: file.buffer.length,
              sha256: sha256Hex(file.buffer),
              uploadedById: principal.userId,
              uploadedByName: principal.fullName,
            },
          });
          await this.audit.record(tx, {
            action: 'expense.receipt-added',
            entityType: 'expense',
            entityId: expenseId,
            after: {
              attachmentId: attachment.id,
              fileName,
              contentType: type,
              sizeBytes: file.buffer.length,
            },
          });
        } catch (error) {
          await this.storage.remove(key).catch(() => undefined);
          throw error;
        }
        return toExpenseDto(await this.find(tx, expenseId));
      },
      { timeoutMs: 30_000 },
    );
  }

  async removeAttachment(expenseId: string, attachmentId: string): Promise<ExpenseResponseDto> {
    const { dto, key } = await this.prisma.withCurrentTenant(async (tx) => {
      const expense = await this.find(tx, expenseId);
      assertActive(expense);
      const attachment = expense.attachments.find((a) => a.id === attachmentId);
      if (!attachment) throw new NotFoundException('Receipt not found');
      await tx.expenseAttachment.delete({ where: { id: attachmentId } });
      await this.audit.record(tx, {
        action: 'expense.receipt-removed',
        entityType: 'expense',
        entityId: expenseId,
        before: { attachmentId, fileName: attachment.fileName, sha256: attachment.sha256 },
      });
      return { dto: toExpenseDto(await this.find(tx, expenseId)), key: attachment.storageKey };
    });
    // After commit: a failure here leaves an orphan file, never a dangling row.
    await this.storage
      .remove(key)
      .catch((error: unknown) =>
        this.logger.warn(`Could not remove stored receipt: ${(error as Error).message}`),
      );
    return dto;
  }

  /** A short-lived link to open a receipt (also for voided expenses: they keep theirs). */
  attachmentLink(expenseId: string, attachmentId: string): Promise<FileLinkDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const expense = await this.find(tx, expenseId);
      const attachment = expense.attachments.find((a) => a.id === attachmentId);
      if (!attachment) throw new NotFoundException('Receipt not found');
      return this.storage.link(attachment.storageKey, {
        fileName: attachment.fileName,
        contentType: attachment.contentType as AttachmentContentType,
        ttlSeconds: this.config.get('STORAGE_LINK_TTL_SECONDS'),
      });
    });
  }

  // --- Export -----------------------------------------------------------------------

  export(query: ExportExpensesQuery): Promise<StreamableFile> {
    const format: ExportFormat = query.format ?? 'csv';
    return this.prisma.withCurrentTenant(async (tx) => {
      const rows = await tx.expense.findMany({
        where: this.where(query),
        include: EXPENSE_INCLUDE,
        orderBy: [{ expenseDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        take: MAX_EXPORT_ROWS + 1,
      });
      if (rows.length > MAX_EXPORT_ROWS) {
        throw businessRule(
          'EXPORT_TOO_LARGE',
          `An export holds at most ${MAX_EXPORT_ROWS} expenses: choose a shorter period`,
        );
      }
      const result = exportSheets(format, `expenses-${query.from ?? 'all'}-${query.to ?? 'all'}`, [
        {
          name: 'Expenses',
          columns: [
            col('Date', 'date'),
            col('Branch'),
            col('Category'),
            col('Description'),
            col('Payee'),
            col('Reference'),
            col('Paid by'),
            col('Amount', 'money'),
            col('Status'),
            col('Receipts', 'number'),
            col('Recorded by'),
          ],
          rows: rows.map((r) => [
            fromDateColumn(r.expenseDate),
            r.branch.name,
            r.category.name,
            r.description,
            r.payee,
            r.reference,
            EXPENSE_PAYMENT_METHOD_LABELS[r.paymentMethod],
            r.amount.toFixed(2),
            r.status === 'VOID' ? `Void: ${r.voidReason ?? ''}` : 'Active',
            r.attachments.length,
            r.createdByName,
          ]),
        },
      ]);
      await this.audit.record(tx, {
        action: 'report.exported',
        entityType: 'report',
        entityId: null,
        metadata: { report: 'expenses', format, rows: result.rows, filters: { ...query } },
      });
      return result.file;
    });
  }

  // --- Internals --------------------------------------------------------------------

  private where(query: ExpenseFilterQuery): Prisma.ExpenseWhereInput {
    if (query.branchId) RequestContext.assertBranchAccess(query.branchId);
    const allowed = RequestContext.branchFilter();
    const term = query.search?.trim();
    return {
      tenantId: RequestContext.requireTenantId(),
      status: query.status ?? 'ACTIVE',
      ...(query.branchId
        ? { branchId: query.branchId }
        : allowed
          ? { branchId: { in: [...allowed] } }
          : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.from || query.to
        ? {
            expenseDate: {
              ...(query.from ? { gte: dateColumn(query.from) } : {}),
              ...(query.to ? { lte: dateColumn(query.to) } : {}),
            },
          }
        : {}),
      ...(term
        ? {
            OR: [
              { description: { contains: term, mode: 'insensitive' } },
              { payee: { contains: term, mode: 'insensitive' } },
              { reference: { contains: term, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
  }

  /** The branch must be one the caller works at, and the date not after its today. */
  private async checkDate(tx: Tx, branchId: string, expenseDate: string): Promise<void> {
    const branch = await this.branches.requireAccessible(tx, branchId);
    if (expenseDate > localDate(new Date(), branch.effectiveTimezone)) {
      throw businessRule('FUTURE_DATE', 'An expense cannot be dated in the future');
    }
  }

  /** 404 for unknown, other-tenant and inaccessible-branch expenses alike. */
  private async find(tx: Tx, id: string): Promise<ExpenseRow> {
    const row = await tx.expense.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId() },
      include: EXPENSE_INCLUDE,
    });
    if (!row || !RequestContext.canAccessBranch(row.branchId)) {
      throw new NotFoundException('Expense not found');
    }
    return row;
  }
}

function assertActive(row: ExpenseRow): void {
  if (row.status === 'VOID') throw conflict('EXPENSE_VOID', 'This expense was voided');
}

function snapshot(row: ExpenseRow) {
  return {
    branchId: row.branchId,
    categoryId: row.categoryId,
    category: row.category.name,
    expenseDate: fromDateColumn(row.expenseDate),
    description: row.description,
    amount: row.amount.toFixed(2),
    paymentMethod: row.paymentMethod,
    payee: row.payee,
    reference: row.reference,
    notes: row.notes,
  };
}
