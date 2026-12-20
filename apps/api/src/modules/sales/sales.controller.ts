import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiHeader,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import {
  RequireAnyPermission,
  RequirePermissions,
} from '../auth/decorators/require-permissions.decorator.js';
import { CashDrawerService } from './cash-drawer.service.js';
import {
  AddPaymentsDto,
  BranchQuery,
  type CashDrawerSessionResponseDto,
  CheckoutQueueQuery,
  type CheckoutQueueEntryDto,
  type CheckoutSettingsResponseDto,
  CloseDrawerDto,
  CreateInvoiceDto,
  CreatePaymentMethodDto,
  CreateTaxRateDto,
  DrawerMovementDto,
  type GiftVoucherDetailResponseDto,
  type InvoiceResponseDto,
  ListDrawerSessionsQuery,
  ListGiftVouchersQuery,
  ListInvoicesQuery,
  OpenDrawerDto,
  type PaymentMethodResponseDto,
  type ReceiptResponseDto,
  RefundInvoiceDto,
  type TaxRateResponseDto,
  UpdatePaymentMethodDto,
  UpdateTaxRateDto,
  VoidInvoiceDto,
  VoucherLookupQuery,
} from './dto/sales.dto.js';
import { GiftVouchersService } from './gift-vouchers.service.js';
import { IDEMPOTENCY_HEADER } from './idempotency.service.js';
import { InvoiceCorrectionsService } from './invoice-corrections.service.js';
import { InvoicesService } from './invoices.service.js';
import { SalesSettingsService } from './sales-settings.service.js';

const IDEMPOTENCY_DOC = {
  name: 'Idempotency-Key',
  required: true,
  description:
    'Unique per attempt (8–100 of A–Z a–z 0–9 _ . : -). A retry with the same key and body ' +
    'returns the first result; the same key with another body is 422 IDEMPOTENCY_KEY_REUSED.',
} as const;

const PAYMENT_RULES =
  'OVERPAYMENT, TENDERED_TOO_LOW, UNKNOWN_PAYMENT_METHOD, DRAWER_CLOSED, VOUCHER_CODE_REQUIRED, ' +
  'UNKNOWN_VOUCHER, VOUCHER_NOT_ACTIVE, VOUCHER_EXPIRED, VOUCHER_BALANCE_TOO_LOW, ' +
  'IDEMPOTENCY_KEY_REUSED';

@ApiTags('Sales')
@ApiBearerAuth('access-token')
@Controller('sales/invoices')
export class InvoicesController {
  constructor(
    private readonly invoices: InvoicesService,
    private readonly corrections: InvoiceCorrectionsService,
  ) {}

  @Get()
  @RequirePermissions('sales.view')
  @ApiOperation({
    summary: 'Invoices (filters: branch, client, appointment, status, business-date range)',
  })
  list(@Query() query: ListInvoicesQuery) {
    return this.invoices.list(query);
  }

  @Post()
  @RequirePermissions('sales.create')
  @ApiHeader(IDEMPOTENCY_DOC)
  @ApiOperation({
    summary: 'Check out: issue an invoice (walk-in or appointment) and take payments',
  })
  @ApiConflictResponse({
    description: 'NOT_READY_FOR_CHECKOUT, APPOINTMENT_INVOICED, TOTAL_CHANGED',
  })
  @ApiUnprocessableEntityResponse({
    description:
      'BRANCH_INACTIVE, WRONG_BRANCH, UNKNOWN_SERVICE, UNKNOWN_EMPLOYEE, UNKNOWN_CUSTOMER, ' +
      'UNKNOWN_APPOINTMENT_LINE, ITEM_DETAILS_REQUIRED, DISCOUNT_TOO_LARGE, ' +
      `VOUCHER_NOT_DISCOUNTABLE, ${PAYMENT_RULES}`,
  })
  create(
    @Body() dto: CreateInvoiceDto,
    @Headers(IDEMPOTENCY_HEADER) key?: string,
  ): Promise<InvoiceResponseDto> {
    return this.invoices.create(dto, key);
  }

  @Get(':id')
  @RequirePermissions('sales.view')
  @ApiOperation({ summary: 'An invoice with lines, taxes, tips, payments and credit notes' })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<InvoiceResponseDto> {
    return this.invoices.get(id);
  }

  @Get(':id/receipt')
  @RequireAnyPermission('sales.view', 'sales.create')
  @ApiOperation({ summary: 'An invoice with the business and branch details to print' })
  receipt(@Param('id', ParseUUIDPipe) id: string): Promise<ReceiptResponseDto> {
    return this.invoices.receipt(id);
  }

  @Post(':id/payments')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('sales.create')
  @ApiHeader(IDEMPOTENCY_DOC)
  @ApiOperation({ summary: 'Take payments towards the balance of an issued invoice' })
  @ApiConflictResponse({ description: 'INVOICE_NOT_OPEN' })
  @ApiUnprocessableEntityResponse({ description: PAYMENT_RULES })
  addPayments(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddPaymentsDto,
    @Headers(IDEMPOTENCY_HEADER) key?: string,
  ): Promise<InvoiceResponseDto> {
    return this.invoices.addPayments(id, dto, key);
  }

  @Post(':id/void')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('sales.void')
  @ApiHeader(IDEMPOTENCY_DOC)
  @ApiOperation({ summary: 'Void an invoice: reverses its payments and unused sold vouchers' })
  @ApiConflictResponse({ description: 'INVOICE_NOT_OPEN' })
  @ApiUnprocessableEntityResponse({ description: 'HAS_REFUNDS, VOUCHER_USED, DRAWER_CLOSED' })
  void(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VoidInvoiceDto,
    @Headers(IDEMPOTENCY_HEADER) key?: string,
  ): Promise<InvoiceResponseDto> {
    return this.corrections.void(id, dto, key);
  }

  @Post(':id/refunds')
  @RequirePermissions('sales.refund')
  @ApiHeader(IDEMPOTENCY_DOC)
  @ApiOperation({ summary: 'Refund (part of) a paid invoice with a credit note' })
  @ApiUnprocessableEntityResponse({
    description:
      'NOT_PAID, UNKNOWN_INVOICE_ITEM, VOUCHER_NOT_REFUNDABLE, REFUND_TOO_LARGE, ' +
      'REFUND_PAYMENTS_MISMATCH, REFUND_METHOD_NOT_ALLOWED, DRAWER_CLOSED',
  })
  refund(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RefundInvoiceDto,
    @Headers(IDEMPOTENCY_HEADER) key?: string,
  ): Promise<InvoiceResponseDto> {
    return this.corrections.refund(id, dto, key);
  }
}

@ApiTags('Sales')
@ApiBearerAuth('access-token')
@Controller('sales')
export class SalesSetupController {
  constructor(
    private readonly settings: SalesSettingsService,
    private readonly invoices: InvoicesService,
  ) {}

  @Get('checkout-settings')
  @RequireAnyPermission('sales.create', 'sales.view')
  @ApiOperation({
    summary: 'What the till needs to price a cart at a branch: tax mode, rates, methods',
  })
  checkoutSettings(@Query() query: BranchQuery): Promise<CheckoutSettingsResponseDto> {
    return this.settings.checkoutSettings(query.branchId);
  }

  @Get('checkout-queue')
  @RequirePermissions('sales.create')
  @ApiOperation({ summary: "Appointments ready to check out at a branch on a day (today's)" })
  checkoutQueue(@Query() query: CheckoutQueueQuery): Promise<CheckoutQueueEntryDto[]> {
    return this.invoices.checkoutQueue(query.branchId, query.date);
  }

  @Get('tax-rates')
  @RequireAnyPermission('settings.view', 'sales.view')
  @ApiOperation({ summary: 'Taxes (applied in order; inactive ones included)' })
  taxRates(): Promise<TaxRateResponseDto[]> {
    return this.settings.listTaxRates();
  }

  @Post('tax-rates')
  @RequirePermissions('settings.manage')
  @ApiOperation({ summary: 'Add a tax (applies to new invoices only)' })
  createTaxRate(@Body() dto: CreateTaxRateDto): Promise<TaxRateResponseDto> {
    return this.settings.createTaxRate(dto);
  }

  @Patch('tax-rates/:id')
  @RequirePermissions('settings.manage')
  @ApiOperation({ summary: 'Change or deactivate a tax (issued invoices keep their copy)' })
  updateTaxRate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTaxRateDto,
  ): Promise<TaxRateResponseDto> {
    return this.settings.updateTaxRate(id, dto);
  }

  @Get('payment-methods')
  @RequireAnyPermission('settings.view', 'sales.view', 'sales.create')
  @ApiOperation({ summary: 'Payment methods (the defaults are added on first use)' })
  paymentMethods(): Promise<PaymentMethodResponseDto[]> {
    return this.settings.listPaymentMethods();
  }

  @Post('payment-methods')
  @RequirePermissions('settings.manage')
  @ApiOperation({ summary: 'Add a payment method' })
  @ApiConflictResponse({ description: 'PAYMENT_METHOD_NAME_TAKEN' })
  createPaymentMethod(@Body() dto: CreatePaymentMethodDto): Promise<PaymentMethodResponseDto> {
    return this.settings.createPaymentMethod(dto);
  }

  @Patch('payment-methods/:id')
  @RequirePermissions('settings.manage')
  @ApiOperation({ summary: 'Rename, reorder or deactivate a payment method' })
  @ApiConflictResponse({ description: 'PAYMENT_METHOD_NAME_TAKEN' })
  @ApiUnprocessableEntityResponse({
    description: 'SYSTEM_METHOD (loyalty points follow the loyalty programme)',
  })
  updatePaymentMethod(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePaymentMethodDto,
  ): Promise<PaymentMethodResponseDto> {
    return this.settings.updatePaymentMethod(id, dto);
  }
}

@ApiTags('Sales')
@ApiBearerAuth('access-token')
@Controller('sales/gift-vouchers')
export class GiftVouchersController {
  constructor(private readonly vouchers: GiftVouchersService) {}

  @Get()
  @RequirePermissions('sales.view')
  @ApiOperation({ summary: 'Gift vouchers (search by code, client or recipient)' })
  list(@Query() query: ListGiftVouchersQuery) {
    return this.vouchers.list(query);
  }

  @Get('lookup')
  @RequireAnyPermission('sales.create', 'sales.view')
  @ApiOperation({ summary: 'A voucher by its code (balance check at the till)' })
  lookup(@Query() query: VoucherLookupQuery): Promise<GiftVoucherDetailResponseDto> {
    return this.vouchers.lookup(query.code);
  }

  @Get(':id')
  @RequirePermissions('sales.view')
  @ApiOperation({ summary: 'A voucher with its ledger' })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<GiftVoucherDetailResponseDto> {
    return this.vouchers.get(id);
  }
}

@ApiTags('Sales')
@ApiBearerAuth('access-token')
@Controller('sales/cash-drawer')
export class CashDrawerController {
  constructor(private readonly drawer: CashDrawerService) {}

  @Get('current')
  @RequireAnyPermission('cash-drawer.manage', 'sales.view')
  @ApiOperation({ summary: "The branch's open drawer session (null when the drawer is closed)" })
  current(@Query() query: BranchQuery): Promise<CashDrawerSessionResponseDto | null> {
    return this.drawer.current(query.branchId);
  }

  @Get('sessions')
  @RequireAnyPermission('cash-drawer.manage', 'sales.view')
  @ApiOperation({ summary: 'Drawer sessions, newest first' })
  list(@Query() query: ListDrawerSessionsQuery) {
    return this.drawer.list(query);
  }

  @Post('sessions')
  @RequirePermissions('cash-drawer.manage')
  @ApiOperation({ summary: 'Open the drawer with a counted float' })
  @ApiConflictResponse({ description: 'DRAWER_ALREADY_OPEN' })
  open(@Body() dto: OpenDrawerDto): Promise<CashDrawerSessionResponseDto> {
    return this.drawer.open(dto);
  }

  @Get('sessions/:id')
  @RequireAnyPermission('cash-drawer.manage', 'sales.view')
  @ApiOperation({ summary: 'A drawer session with its movements and cash figures' })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<CashDrawerSessionResponseDto> {
    return this.drawer.get(id);
  }

  @Post('sessions/:id/movements')
  @RequirePermissions('cash-drawer.manage')
  @ApiOperation({ summary: 'Put cash in or take it out (with a reason)' })
  @ApiUnprocessableEntityResponse({ description: 'DRAWER_CLOSED, NOT_ENOUGH_CASH' })
  addMovement(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DrawerMovementDto,
  ): Promise<CashDrawerSessionResponseDto> {
    return this.drawer.addMovement(id, dto);
  }

  @Post('sessions/:id/close')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('cash-drawer.manage')
  @ApiOperation({ summary: 'Day-end close: record the counted cash against the expected' })
  @ApiUnprocessableEntityResponse({ description: 'DRAWER_CLOSED' })
  close(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CloseDrawerDto,
  ): Promise<CashDrawerSessionResponseDto> {
    return this.drawer.close(id, dto);
  }
}
