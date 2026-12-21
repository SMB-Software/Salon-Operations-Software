import type { AttachmentContentType } from '@salon/shared';
import { fromDateColumn } from '../../common/validation/operations.validators.js';
import type { ExpenseAttachment, Prisma } from '../../generated/prisma/client.js';
import type { ExpenseAttachmentDto, ExpenseResponseDto } from './dto/expenses.dto.js';

export const EXPENSE_INCLUDE = {
  branch: { select: { id: true, name: true } },
  category: { select: { id: true, name: true } },
  attachments: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
} as const satisfies Prisma.ExpenseInclude;

export type ExpenseRow = Prisma.ExpenseGetPayload<{ include: typeof EXPENSE_INCLUDE }>;

export function toAttachmentDto(row: ExpenseAttachment): ExpenseAttachmentDto {
  return {
    id: row.id,
    fileName: row.fileName,
    contentType: row.contentType as AttachmentContentType,
    sizeBytes: row.sizeBytes,
    uploadedByName: row.uploadedByName,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toExpenseDto(row: ExpenseRow): ExpenseResponseDto {
  return {
    id: row.id,
    branch: row.branch,
    category: row.category,
    expenseDate: fromDateColumn(row.expenseDate),
    description: row.description,
    amount: row.amount.toFixed(2),
    paymentMethod: row.paymentMethod,
    payee: row.payee,
    reference: row.reference,
    notes: row.notes,
    status: row.status,
    attachments: row.attachments.map(toAttachmentDto),
    createdByName: row.createdByName,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    voidedAt: row.voidedAt?.toISOString() ?? null,
    voidedByName: row.voidedByName,
    voidReason: row.voidReason,
  };
}
