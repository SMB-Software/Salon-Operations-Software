import type {
  CashMovementType,
  GiftVoucherStatus,
  InvoiceStatus,
  PaymentMethodType,
} from '@salon/shared';
import { Badge } from '@/components/ui/badge';

type Tone = 'info' | 'success' | 'muted' | 'warning' | 'destructive' | 'secondary';

const INVOICE: Record<InvoiceStatus, { tone: Tone; label: string }> = {
  ISSUED: { tone: 'warning', label: 'Balance due' },
  PAID: { tone: 'success', label: 'Paid' },
  VOID: { tone: 'muted', label: 'Void' },
};

export function InvoiceStatusBadge({ status }: { status: InvoiceStatus }) {
  const { tone, label } = INVOICE[status];
  return <Badge variant={tone}>{label}</Badge>;
}

const VOUCHER: Record<GiftVoucherStatus, { tone: Tone; label: string }> = {
  PENDING: { tone: 'info', label: 'Awaiting payment' },
  ACTIVE: { tone: 'success', label: 'Active' },
  VOID: { tone: 'muted', label: 'Void' },
};

export function VoucherStatusBadge({ status }: { status: GiftVoucherStatus }) {
  const { tone, label } = VOUCHER[status];
  return <Badge variant={tone}>{label}</Badge>;
}

export const METHOD_TYPE_LABEL: Record<PaymentMethodType, string> = {
  CASH: 'Cash',
  CARD: 'Card',
  QR: 'QR payment',
  BANK_TRANSFER: 'Bank transfer',
  GIFT_VOUCHER: 'Gift voucher',
  LOYALTY_POINTS: 'Loyalty points',
  ONLINE_DEPOSIT: 'Online deposit',
  OTHER: 'Other',
};

export const MOVEMENT_LABEL: Record<CashMovementType, string> = {
  PAY_IN: 'Cash in',
  PAY_OUT: 'Cash out',
};

/** "ABCD EFGH JKMN" — vouchers are printed and read out in groups of four. */
export const formatVoucherCode = (code: string): string => code.replace(/(.{4})(?=.)/g, '$1 ');
