import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  CASH_MOVEMENT_TYPES,
  type CashDrawerSession,
  type CashDrawerStatus,
  type CashMovement,
  type CashMovementType,
  type CheckoutQueueEntry,
  type CheckoutSettings,
  type CreditNote,
  type CustomerSummary,
  type Discount,
  DISCOUNT_TYPES,
  type DiscountType,
  type GiftVoucher,
  type GiftVoucherDetail,
  type GiftVoucherStatus,
  GIFT_VOUCHER_STATUSES,
  type GiftVoucherTransaction,
  type Invoice,
  type InvoiceItem,
  INVOICE_ITEM_TYPES,
  MANUAL_PAYMENT_METHOD_TYPES,
  INVOICE_STATUSES,
  type InvoiceItemType,
  type InvoiceStatus,
  type InvoiceSummary,
  type InvoiceTip,
  isMoney,
  isRate,
  type Payment,
  type PaymentMethod,
  type PaymentMethodType,
  type Receipt,
  type TaxRate,
  type TaxSummary,
} from '@salon/shared';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateBy,
  ValidateNested,
  type ValidationOptions,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { IsLocalDate, IsMoney } from '../../../common/validation/operations.validators.js';
import { IsPositiveQuantity } from '../../../common/validation/quantity.validators.js';
import { trim, trimToNull } from '../../../common/validation/transforms.js';

/** A percentage 0–100 with up to 4 decimals, as a string ("18", "2.5"). */
const IsRate = (options?: ValidationOptions): PropertyDecorator =>
  ValidateBy(
    {
      name: 'isRate',
      validator: {
        validate: (value: unknown) => isRate(value),
        defaultMessage: () => '$property must be a percentage from 0 to 100, as a string ("18")',
      },
    },
    options,
  );

/** A positive amount ("0.01" or more). */
const IsPositiveMoney = (options?: ValidationOptions): PropertyDecorator =>
  ValidateBy(
    {
      name: 'isPositiveMoney',
      validator: {
        validate: (value: unknown) => isMoney(value) && Number(value) > 0,
        defaultMessage: () => '$property must be an amount above zero, as a string ("2500.00")',
      },
    },
    options,
  );

// =============================================================================
// Configuration
// =============================================================================

export class CreateTaxRateDto {
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  name: string;

  @ApiProperty({ example: '18' })
  @IsRate()
  rate: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(999)
  sortOrder?: number;
}

export class UpdateTaxRateDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  name?: string;

  @ApiPropertyOptional({ example: '18' })
  @IsOptional()
  @IsRate()
  rate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(999)
  sortOrder?: number;
}

export class CreatePaymentMethodDto {
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  name: string;

  /** LOYALTY_POINTS is not listed: the loyalty programme manages its own method. */
  @ApiProperty({ enum: MANUAL_PAYMENT_METHOD_TYPES })
  @IsIn(MANUAL_PAYMENT_METHOD_TYPES)
  type: PaymentMethodType;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(999)
  sortOrder?: number;
}

/** The type of a method can't change: past payments were made with it. */
export class UpdatePaymentMethodDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(999)
  sortOrder?: number;
}

export class BranchQuery {
  @IsUUID()
  branchId: string;
}

export class CheckoutQueueQuery extends BranchQuery {
  /** Local date at the branch (default: today there). */
  @ApiPropertyOptional()
  @IsOptional()
  @IsLocalDate()
  date?: string;
}

// =============================================================================
// Checkout
// =============================================================================

export class DiscountDto implements Discount {
  @ApiProperty({ enum: DISCOUNT_TYPES })
  @IsIn(DISCOUNT_TYPES)
  type: DiscountType;

  /** Percentage ("10") or amount ("500.00"). */
  @ApiProperty({ example: '10' })
  @IsString()
  @Matches(/^\d{1,12}(\.\d{1,4})?$/, { message: 'value must be a number as a string, e.g. "10"' })
  value: string;
}

export class GiftVoucherSaleDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(150)
  recipientName?: string | null;

  /** Last day it can be used (local date). Leave out for no expiry. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsLocalDate()
  expiresOn?: string | null;
}

export class CheckoutItemDto {
  @ApiProperty({ enum: INVOICE_ITEM_TYPES })
  @IsIn(INVOICE_ITEM_TYPES)
  type: InvoiceItemType;

  /** SERVICE: the service (price from the appointment line, else the branch price). */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  serviceId?: string;

  /** SERVICE from the appointment being checked out: its quoted price and person. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  appointmentLineId?: string;

  /**
   * SERVICE paid with a session of the client's package (the line is then
   * priced 0 and cannot be discounted). The service comes from the package.
   */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  customerPackageItemId?: string;

  /** PACKAGE: the package sold (catalogue price). Needs a client. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  packageId?: string;

  /** MEMBERSHIP: the plan sold (catalogue price). Needs a client. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  membershipPlanId?: string;

  /** PRODUCT: the retail product sold (till price; taken from the branch's stock). */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  productId?: string;

  /** Who performed the service (defaults to the appointment line's person). */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  employeeId?: string | null;

  /** CUSTOM: what is sold. */
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  description?: string;

  /** CUSTOM: the price. GIFT_VOUCHER: the voucher value. Services are priced by the API. */
  @ApiPropertyOptional({ example: '2500.00' })
  @IsOptional()
  @IsMoney()
  unitPrice?: string;

  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: 999 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(999)
  quantity?: number;

  /** Needs sales.discount. */
  @ApiPropertyOptional({ type: DiscountDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => DiscountDto)
  discount?: DiscountDto | null;

  /** GIFT_VOUCHER: who it is for and when it expires. */
  @ApiPropertyOptional({ type: GiftVoucherSaleDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => GiftVoucherSaleDto)
  giftVoucher?: GiftVoucherSaleDto;
}

export class TipDto {
  @IsUUID()
  employeeId: string;

  @ApiProperty({ example: '200.00' })
  @IsPositiveMoney()
  amount: string;
}

export class PaymentInputDto {
  @IsUUID()
  methodId: string;

  /** Applied to the invoice (for cash: what stays in the drawer). */
  @ApiProperty({ example: '2500.00' })
  @IsPositiveMoney()
  amount: string;

  /** Cash handed over; the change is worked out. */
  @ApiPropertyOptional({ example: '3000.00' })
  @IsOptional()
  @IsMoney()
  tenderedAmount?: string | null;

  /** Card approval code, transfer reference... */
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(100)
  reference?: string | null;

  /** Gift voucher payments: the voucher code (dashes and spaces are ignored). */
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(30)
  giftVoucherCode?: string;

  /** Online deposit payments (Phase 9): the client's paid deposit to use. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  bookingDepositId?: string;
}

export class CreateInvoiceDto {
  @IsUUID()
  branchId: string;

  /** Check out this appointment; it is marked completed. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  appointmentId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  customerId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(150)
  guestName?: string | null;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => CheckoutItemDto)
  items: CheckoutItemDto[];

  /** Invoice-level discount, shared across services and custom items. Needs sales.discount. */
  @ApiPropertyOptional({ type: DiscountDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => DiscountDto)
  discount?: DiscountDto | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(255)
  discountReason?: string | null;

  @ApiPropertyOptional({ type: [TipDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => TipDto)
  tips?: TipDto[];

  /** Payments taken now. Less than the total leaves a balance due (partial payment). */
  @ApiPropertyOptional({ type: [PaymentInputDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => PaymentInputDto)
  payments?: PaymentInputDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(500)
  notes?: string | null;

  /**
   * The total the till showed. When given and the API prices the cart
   * differently (a price changed meanwhile), 409 TOTAL_CHANGED.
   */
  @ApiPropertyOptional({ example: '3245.00' })
  @IsOptional()
  @IsMoney()
  expectedTotal?: string;
}

export class AddPaymentsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => PaymentInputDto)
  payments: PaymentInputDto[];
}

export class VoidInvoiceDto {
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(255)
  reason: string;
}

export class RefundItemDto {
  @IsUUID()
  invoiceItemId: string;

  /** Part of the line total to credit (incl. its tax and service charge). */
  @ApiProperty({ example: '1000.00' })
  @IsPositiveMoney()
  amount: string;

  /**
   * PRODUCT lines: units the client brought back that go back on the shelf
   * (at most the units sold, less those put back by earlier refunds). Leave
   * it out when nothing comes back (e.g. a damaged product).
   */
  @ApiPropertyOptional({ example: '1' })
  @IsOptional()
  @IsPositiveQuantity()
  restockQuantity?: string;
}

export class RefundPaymentDto {
  @IsUUID()
  methodId: string;

  @ApiProperty({ example: '1000.00' })
  @IsPositiveMoney()
  amount: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(100)
  reference?: string | null;
}

export class RefundInvoiceDto {
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(255)
  reason: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => RefundItemDto)
  items: RefundItemDto[];

  /** How the money goes back; must add up to the credited amount. */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => RefundPaymentDto)
  payments: RefundPaymentDto[];
}

const INVOICE_SORTABLE = ['issuedAt', 'total'] as const;

export class ListInvoicesQuery extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: INVOICE_SORTABLE, default: 'issuedAt' })
  @IsOptional()
  @IsIn(INVOICE_SORTABLE)
  sort: (typeof INVOICE_SORTABLE)[number] = 'issuedAt';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  appointmentId?: string;

  @ApiPropertyOptional({ enum: INVOICE_STATUSES, isArray: true })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (Array.isArray(value) ? value : [value]))
  @IsIn(INVOICE_STATUSES, { each: true })
  status?: InvoiceStatus[];

  /** First business date. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsLocalDate()
  from?: string;

  /** Last business date, inclusive. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsLocalDate()
  to?: string;
}

// =============================================================================
// Gift vouchers and cash drawer
// =============================================================================

export class ListGiftVouchersQuery extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: GIFT_VOUCHER_STATUSES })
  @IsOptional()
  @IsIn(GIFT_VOUCHER_STATUSES)
  status?: GiftVoucherStatus;
}

export class VoucherLookupQuery {
  @IsString()
  @MinLength(4)
  @MaxLength(30)
  code: string;
}

export class OpenDrawerDto {
  @IsUUID()
  branchId: string;

  /** Cash in the drawer at the start. */
  @ApiProperty({ example: '5000.00' })
  @IsMoney()
  openingFloat: string;
}

export class DrawerMovementDto {
  @ApiProperty({ enum: CASH_MOVEMENT_TYPES })
  @IsIn(CASH_MOVEMENT_TYPES)
  type: CashMovementType;

  @ApiProperty({ example: '1500.00' })
  @IsPositiveMoney()
  amount: string;

  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(255)
  reason: string;
}

export class CloseDrawerDto {
  /** Cash counted in the drawer. */
  @ApiProperty({ example: '48250.00' })
  @IsMoney()
  countedCash: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(500)
  note?: string | null;
}

export class ListDrawerSessionsQuery extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

// =============================================================================
// Responses
// =============================================================================

export class TaxRateResponseDto implements TaxRate {
  id: string;
  name: string;
  rate: string;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export class PaymentMethodResponseDto implements PaymentMethod {
  id: string;
  name: string;
  type: PaymentMethodType;
  isActive: boolean;
  sortOrder: number;
}

export class CheckoutSettingsResponseDto implements CheckoutSettings {
  branchId: string;
  currencyCode: string;
  pricesIncludeTax: boolean;
  serviceChargeRate: string | null;
  taxes: TaxRateResponseDto[];
  paymentMethods: PaymentMethodResponseDto[];
}

export class InvoiceSummaryResponseDto implements InvoiceSummary {
  id: string;
  number: string;
  branchId: string;
  status: InvoiceStatus;
  customer: CustomerSummary | null;
  guestName: string | null;
  appointmentId: string | null;
  businessDate: string;
  issuedAt: string;
  total: string;
  tipTotal: string;
  amountPaid: string;
  amountRefunded: string;
  creditedTotal: string;
  balanceDue: string;
}

export class InvoiceResponseDto extends InvoiceSummaryResponseDto implements Invoice {
  currencyCode: string;
  pricesIncludeTax: boolean;
  serviceChargeRate: string | null;
  subtotal: string;
  discountTotal: string;
  invoiceDiscount: Discount | null;
  discountReason: string | null;
  netTotal: string;
  serviceChargeTotal: string;
  taxTotal: string;
  taxSummary: Omit<TaxSummary, 'taxId'>[];
  notes: string | null;
  items: InvoiceItem[];
  tips: InvoiceTip[];
  payments: Payment[];
  creditNotes: CreditNote[];
  issuedBy: { userId: string | null; name: string | null };
  paidAt: string | null;
  voidedAt: string | null;
  voidedBy: { userId: string | null; name: string | null } | null;
  voidReason: string | null;
  @ApiProperty({
    type: Object,
    nullable: true,
    description: 'The membership whose discount applied.',
  })
  membership: Invoice['membership'];
  loyaltyPointsEarned: number;
}

export class ReceiptResponseDto implements Receipt {
  invoice: InvoiceResponseDto;
  // Indexed types are invisible to the Swagger plugin: name the schema type.
  @ApiProperty({ type: Object, description: 'Business details printed on the receipt.' })
  business: Receipt['business'];
  @ApiProperty({ type: Object, description: 'Branch details printed on the receipt.' })
  branch: Receipt['branch'];
  timezone: string;
}

export class CheckoutQueueEntryDto implements CheckoutQueueEntry {
  appointmentId: string;
  status: CheckoutQueueEntry['status'];
  startsAt: string;
  customer: CustomerSummary | null;
  guestName: string | null;
  @ApiProperty({
    type: [Object],
    description: 'The services done, with who did them and the price.',
  })
  lines: CheckoutQueueEntry['lines'];
  total: string;
}

export class GiftVoucherResponseDto implements GiftVoucher {
  id: string;
  code: string;
  branchId: string;
  status: GiftVoucherStatus;
  initialAmount: string;
  balance: string;
  expiresOn: string | null;
  customer: CustomerSummary | null;
  recipientName: string | null;
  soldInvoice: { id: string; number: string } | null;
  createdAt: string;
}

export class GiftVoucherDetailResponseDto
  extends GiftVoucherResponseDto
  implements GiftVoucherDetail
{
  transactions: GiftVoucherTransaction[];
}

export class CashDrawerSessionResponseDto implements CashDrawerSession {
  id: string;
  branchId: string;
  status: CashDrawerStatus;
  businessDate: string;
  openedAt: string;
  openedBy: string | null;
  openingFloat: string;
  cashReceived: string;
  cashRefunded: string;
  payIns: string;
  payOuts: string;
  expectedCash: string;
  countedCash: string | null;
  difference: string | null;
  closedAt: string | null;
  closedBy: string | null;
  closeNote: string | null;
  movements: CashMovement[];
}
