import { Injectable } from '@nestjs/common';
import { localDate, splitRefund, sumMoney } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { businessRule, conflict } from '../../common/errors/reasoned.exception.js';
import { dateColumn } from '../../common/validation/operations.validators.js';
import { PrismaService, type TenantTransaction } from '../../database/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { BranchesService } from '../branches/branches.service.js';
import { DocumentSequencesService } from './document-sequences.service.js';
import type { InvoiceResponseDto, RefundInvoiceDto, VoidInvoiceDto } from './dto/sales.dto.js';
import { GiftVouchersService } from './gift-vouchers.service.js';
import { IdempotencyService } from './idempotency.service.js';
import { toInvoiceDto } from './invoices.mapper.js';
import { InvoicesService, till } from './invoices.service.js';
import { CREDIT_NOTE_PREFIX, formatDocumentNumber } from './numbering.js';
import { PaymentsService } from './payments.service.js';
import { INVOICE_EVENTS } from './sales.events.js';

type Tx = TenantTransaction;
const ZERO = new Prisma.Decimal(0);

/**
 * Corrections to issued invoices (BR-S5, BR-S6). An invoice is never edited:
 *
 * - **Void** cancels a mistaken invoice outright: every payment is reversed
 *   (same method, same amount), vouchers it sold are voided if unused, and
 *   the number stays used (shown as VOID). Not once refunds were made.
 * - **Refund** credits (part of) the lines of a PAID invoice with a numbered
 *   credit note, split into net / service charge / tax in each line's
 *   proportions, and pays it out at once.
 */
@Injectable()
export class InvoiceCorrectionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly idempotency: IdempotencyService,
    private readonly sequences: DocumentSequencesService,
    private readonly invoices: InvoicesService,
    private readonly payments: PaymentsService,
    private readonly vouchers: GiftVouchersService,
    private readonly branches: BranchesService,
  ) {}

  async void(
    id: string,
    dto: VoidInvoiceDto,
    key: string | undefined,
  ): Promise<InvoiceResponseDto> {
    const afterCommit: (() => void)[] = [];
    const outcome = await this.idempotency.execute(
      { scope: 'invoice.void', key, body: { id, ...dto } },
      async (tx) => {
        const invoice = await this.invoices.lock(tx, id);
        if (invoice.status === 'VOID') {
          throw conflict('INVOICE_NOT_OPEN', 'This invoice is already void');
        }
        const credits = await tx.creditNote.count({
          where: { tenantId: invoice.tenantId, invoiceId: id },
        });
        if (credits) {
          throw businessRule(
            'HAS_REFUNDS',
            'This invoice has refunds, so it cannot be voided. Refund the rest instead.',
          );
        }
        const branch = await this.branches.requireAccessible(tx, invoice.branchId);
        const reversed = await this.payments.reverseAll(tx, invoice, till(branch));
        await this.vouchers.voidForInvoice(tx, id);
        const principal = RequestContext.requirePrincipal();
        await tx.invoice.update({
          where: { id },
          data: {
            status: 'VOID',
            amountRefunded: invoice.amountRefunded.plus(reversed),
            voidedAt: new Date(),
            voidedById: principal.userId,
            voidedByName: principal.fullName,
            voidReason: dto.reason,
          },
        });
        await this.invoices.notifyVoided(tx, invoice, branch.effectiveTimezone);
        await this.audit.record(tx, {
          action: 'invoice.voided',
          entityType: 'invoice',
          entityId: id,
          before: { status: invoice.status, amountPaid: invoice.amountPaid.toFixed(2) },
          after: { status: 'VOID', paidBack: reversed.toFixed(2) },
          metadata: { number: invoice.number, reason: dto.reason },
        });
        const row = await this.invoices.find(tx, id);
        afterCommit.push(() => this.invoices.emit(INVOICE_EVENTS.voided, row));
        return { entityId: id, value: toInvoiceDto(row) };
      },
      (entityId) => this.invoices.get(entityId),
    );
    if (!outcome.replayed) for (const effect of afterCommit) effect();
    return outcome.value;
  }

  async refund(
    id: string,
    dto: RefundInvoiceDto,
    key: string | undefined,
  ): Promise<InvoiceResponseDto> {
    const afterCommit: (() => void)[] = [];
    const outcome = await this.idempotency.execute(
      { scope: 'invoice.refund', key, body: { id, ...dto } },
      async (tx) => {
        const invoice = await this.invoices.lock(tx, id);
        if (invoice.status !== 'PAID') {
          throw businessRule(
            'NOT_PAID',
            invoice.status === 'VOID'
              ? 'This invoice is void'
              : 'Only paid invoices can be refunded. Void it or settle the balance first.',
          );
        }
        if (new Set(dto.items.map((i) => i.invoiceItemId)).size !== dto.items.length) {
          throw businessRule('DUPLICATE_LINE', 'List each line once');
        }
        const parts = await this.creditParts(tx, invoice.tenantId, id, dto);
        const total = sumMoney(dto.items.map((i) => i.amount));
        if (sumMoney(dto.payments.map((p) => p.amount)) !== total) {
          throw businessRule(
            'REFUND_PAYMENTS_MISMATCH',
            `The money paid back must add up to the credited amount (${total})`,
          );
        }

        const branch = await this.branches.requireAccessible(tx, invoice.branchId);
        const principal = RequestContext.requirePrincipal();
        const sequenceNumber = await this.sequences.next(tx, branch.id, 'CREDIT_NOTE');
        const sum = (pick: (p: (typeof parts)[number]) => string) => sumMoney(parts.map(pick));
        const note = await tx.creditNote.create({
          data: {
            tenantId: invoice.tenantId,
            branchId: branch.id,
            invoiceId: id,
            sequenceNumber,
            number: formatDocumentNumber(CREDIT_NOTE_PREFIX, branch.code, sequenceNumber),
            reason: dto.reason,
            netTotal: sum((p) => p.netAmount),
            serviceChargeTotal: sum((p) => p.serviceChargeAmount),
            taxTotal: sum((p) => p.taxAmount),
            total,
            businessDate: dateColumn(localDate(new Date(), branch.effectiveTimezone)),
            issuedById: principal.userId,
            issuedByName: principal.fullName,
          },
        });
        await tx.creditNoteItem.createMany({
          data: parts.map((p) => ({ tenantId: invoice.tenantId, creditNoteId: note.id, ...p })),
        });
        await this.invoices.notifyCredited(
          tx,
          invoice,
          note,
          parts.map((p) => ({
            invoiceItemId: p.invoiceItemId,
            netAmount: p.netAmount,
            restockQuantity: p.restockQuantity,
          })),
          branch.effectiveTimezone,
        );
        await this.payments.refund(tx, invoice, note.id, dto.payments, till(branch));
        await tx.invoice.update({
          where: { id },
          data: {
            amountRefunded: invoice.amountRefunded.plus(total),
            creditedTotal: invoice.creditedTotal.plus(total),
          },
        });
        await this.audit.record(tx, {
          action: 'invoice.refunded',
          entityType: 'invoice',
          entityId: id,
          after: {
            creditNote: note.number,
            total,
            items: dto.items,
            payments: dto.payments.map((p) => ({ methodId: p.methodId, amount: p.amount })),
          },
          metadata: { number: invoice.number, reason: dto.reason },
        });
        const row = await this.invoices.find(tx, id);
        afterCommit.push(() =>
          this.invoices.emit(INVOICE_EVENTS.refunded, row, { creditNoteId: note.id }),
        );
        return { entityId: id, value: toInvoiceDto(row) };
      },
      (entityId) => this.invoices.get(entityId),
    );
    if (!outcome.replayed) for (const effect of afterCommit) effect();
    return outcome.value;
  }

  /**
   * The credit note lines: each within what is left of its invoice line,
   * split in the line's proportions. Voucher sales are not refundable (the
   * voucher would stay spendable). Products brought back may go back in stock,
   * never more units than were sold.
   */
  private async creditParts(tx: Tx, tenantId: string, invoiceId: string, dto: RefundInvoiceDto) {
    const items = await tx.invoiceItem.findMany({
      where: { tenantId, invoiceId, id: { in: dto.items.map((i) => i.invoiceItemId) } },
      include: { creditNoteItems: { select: { amount: true, restockQuantity: true } } },
    });
    const byId = new Map(items.map((i) => [i.id, i]));
    return dto.items.map((input) => {
      const item = byId.get(input.invoiceItemId);
      if (!item) throw businessRule('UNKNOWN_INVOICE_ITEM', 'This line is not on the invoice');
      if (item.type === 'GIFT_VOUCHER') {
        throw businessRule('VOUCHER_NOT_REFUNDABLE', 'Gift voucher sales cannot be refunded');
      }
      const credited = item.creditNoteItems.reduce((s, c) => s.plus(c.amount), ZERO);
      const left = item.lineTotal.minus(credited);
      if (new Prisma.Decimal(input.amount).greaterThan(left)) {
        throw businessRule(
          'REFUND_TOO_LARGE',
          `At most ${left.toFixed(2)} of "${item.description}" can still be refunded`,
        );
      }
      const restockQuantity = input.restockQuantity ?? null;
      if (restockQuantity) {
        if (item.type !== 'PRODUCT') {
          throw businessRule('RESTOCK_PRODUCTS_ONLY', 'Only products sold can go back in stock');
        }
        const restocked = item.creditNoteItems.reduce(
          (s, c) => s.plus(c.restockQuantity ?? 0),
          ZERO,
        );
        const returnable = item.quantity.minus(restocked);
        if (new Prisma.Decimal(restockQuantity).greaterThan(returnable)) {
          throw businessRule(
            'RESTOCK_TOO_LARGE',
            `At most ${returnable.toFixed(3).replace(/\.?0+$/, '')} of "${item.description}" can go back in stock`,
          );
        }
      }
      return {
        invoiceItemId: item.id,
        amount: input.amount,
        restockQuantity,
        ...splitRefund(input.amount, {
          netAmount: item.netAmount.toFixed(2),
          serviceChargeAmount: item.serviceChargeAmount.toFixed(2),
          taxAmount: item.taxAmount.toFixed(2),
          lineTotal: item.lineTotal.toFixed(2),
        }),
      };
    });
  }
}
