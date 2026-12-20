import type { InvoiceItemType } from '@salon/shared';
import type { TenantTransaction } from '../../database/prisma.service.js';

/**
 * Lets modules that pay people for sales (commissions, Phase 4) act inside
 * the transaction that settles, voids or refunds an invoice, without the
 * sales module depending on them (same pattern as customer merge
 * participants). Unlike the after-commit invoice.* events, a participant's
 * writes commit or roll back with the sale, so what staff are owed always
 * reconciles with sales (ADR-016).
 */
export interface InvoiceSettlementParticipant {
  /** The invoice was just settled in full (status PAID). */
  invoicePaid(tx: TenantTransaction, invoice: SettledInvoice): Promise<void>;
  /** The invoice was just voided (it may or may not have been paid). */
  invoiceVoided(tx: TenantTransaction, invoice: InvoiceCorrection): Promise<void>;
  /** A credit note was just issued against the (paid) invoice. */
  invoiceCredited(tx: TenantTransaction, invoice: CreditedInvoice): Promise<void>;
}

export interface InvoiceCorrection {
  tenantId: string;
  invoiceId: string;
  /** Printed number, e.g. "INV-MAIN-000012". */
  number: string;
  branchId: string;
  /** Local date at the branch now: the day this settlement or correction counts on. */
  businessDate: string;
}

export interface SettledInvoiceLine {
  id: string;
  type: InvoiceItemType;
  serviceId: string | null;
  /** Who did the work. */
  employeeId: string | null;
  description: string;
  quantity: string;
  /** After discounts, before service charge and tax. */
  netAmount: string;
}

export interface SettledInvoice extends InvoiceCorrection {
  lines: SettledInvoiceLine[];
  tips: { employeeId: string; amount: string }[];
}

export interface CreditedInvoice extends InvoiceCorrection {
  creditNoteId: string;
  creditNoteNumber: string;
  /** The net part of each line credited. */
  items: { invoiceItemId: string; netAmount: string }[];
}
