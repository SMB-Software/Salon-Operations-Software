/**
 * Domain events of the sales module, emitted in-process after the
 * transaction commits (docs/10 boundary rule 4). Commissions (Phase 4) and
 * notifications (Phase 8) subscribe to them; never on a replayed request.
 */
export const INVOICE_EVENTS = {
  issued: 'invoice.issued',
  /** Settled in full (at checkout or later). */
  paid: 'invoice.paid',
  voided: 'invoice.voided',
  /** A credit note was issued and paid out. */
  refunded: 'invoice.refunded',
} as const;

export interface InvoiceEvent {
  tenantId: string;
  invoiceId: string;
  branchId: string;
  customerId: string | null;
  appointmentId: string | null;
  /** Invoice total, as a decimal string. */
  total: string;
  /** For refunds: the credit note. */
  creditNoteId?: string;
  actorUserId: string | null;
}
