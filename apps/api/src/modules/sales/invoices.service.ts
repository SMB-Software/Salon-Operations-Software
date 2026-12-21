import { HttpStatus, Injectable, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  isRevenueItem,
  localDate,
  priceInvoice,
  PricingError,
  type PricingResult,
} from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { isUniqueViolation } from '../../common/errors/database-errors.js';
import {
  businessRule,
  conflict,
  ReasonedException,
} from '../../common/errors/reasoned.exception.js';
import { dateColumn } from '../../common/validation/operations.validators.js';
import { PrismaService, type TenantTransaction } from '../../database/prisma.service.js';
import { type Branch, type Invoice, Prisma } from '../../generated/prisma/client.js';
import type { AppointmentRow } from '../appointments/appointments.mapper.js';
import { AppointmentsService } from '../appointments/appointments.service.js';
import { AuditService } from '../audit/audit.service.js';
import { BranchesService } from '../branches/branches.service.js';
import { CustomersService } from '../customers/customers.service.js';
import { EmployeesService } from '../employees/employees.service.js';
import { ServicesService } from '../services/services.service.js';
import { TenantsService } from '../tenants/tenants.service.js';
import { DocumentSequencesService } from './document-sequences.service.js';
import type {
  AddPaymentsDto,
  CheckoutItemDto,
  CheckoutQueueEntryDto,
  CreateInvoiceDto,
  InvoiceResponseDto,
  InvoiceSummaryResponseDto,
  ListInvoicesQuery,
  ReceiptResponseDto,
} from './dto/sales.dto.js';
import { GiftVouchersService } from './gift-vouchers.service.js';
import { IdempotencyService } from './idempotency.service.js';
import {
  INVOICE_INCLUDE,
  INVOICE_SUMMARY_INCLUDE,
  type InvoiceRow,
  toInvoiceDto,
  toInvoiceSummaryDto,
} from './invoices.mapper.js';
import { formatDocumentNumber } from './numbering.js';
import { PaymentsService, type Till } from './payments.service.js';
import { INVOICE_EVENTS, type InvoiceEvent } from './sales.events.js';
import type { CreditedInvoice, InvoiceSettlementParticipant } from './sales.participants.js';
import { type RedeemableItem, SalesPorts, type StockLine } from './sales.ports.js';
import { SalesSettingsService } from './sales-settings.service.js';

type Tx = TenantTransaction;
type SalesBranch = Branch & { effectiveTimezone: string };

/** A cart line resolved against the catalogue or the appointment. */
interface ResolvedLine {
  item: CheckoutItemDto;
  serviceId: string | null;
  /** The retail product sold (PRODUCT lines). */
  productId: string | null;
  appointmentLineId: string | null;
  employeeId: string | null;
  description: string;
  quantity: number;
  unitPrice: string;
  /** A package session pays for this service line (its price is then 0). */
  redemption: { customerPackageItemId: string } | null;
}

const money = (value: Prisma.Decimal) => value.toFixed(2);

/**
 * Checkout and invoices (BR-S1–S4): the point of sale turns an appointment or
 * a walk-in cart into an invoice, numbered gap-free per branch, priced by the
 * shared engine (catalogue and appointment prices, discounts, service charge,
 * taxes), with tips and any number of payments. Less than the total leaves a
 * balance to settle later. Requests are idempotent (Idempotency-Key).
 */
@Injectable()
export class InvoicesService implements OnModuleInit {
  private readonly participants: InvoiceSettlementParticipant[] = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventEmitter2,
    private readonly idempotency: IdempotencyService,
    private readonly sequences: DocumentSequencesService,
    private readonly settings: SalesSettingsService,
    private readonly payments: PaymentsService,
    private readonly vouchers: GiftVouchersService,
    private readonly branches: BranchesService,
    private readonly tenants: TenantsService,
    private readonly customers: CustomersService,
    private readonly employees: EmployeesService,
    private readonly services: ServicesService,
    private readonly appointments: AppointmentsService,
    private readonly ports: SalesPorts,
  ) {}

  onModuleInit(): void {
    // Merging clients moves their invoices and the vouchers they bought.
    this.customers.registerMergeParticipant('sales', {
      reassignCustomer: async (tx, tenantId, sourceId, targetId) => {
        const invoices = await tx.invoice.updateMany({
          where: { tenantId, customerId: sourceId },
          data: { customerId: targetId },
        });
        const vouchers = await tx.giftVoucher.updateMany({
          where: { tenantId, customerId: sourceId },
          data: { customerId: targetId },
        });
        return invoices.count + vouchers.count;
      },
    });
  }

  /** Called by modules that act on settlements in the same transaction (commissions). */
  registerSettlementParticipant(participant: InvoiceSettlementParticipant): void {
    this.participants.push(participant);
  }

  // ---------------------------------------------------------------------------
  // Reads
  // ---------------------------------------------------------------------------

  list(query: ListInvoicesQuery): Promise<PaginatedResult<InvoiceSummaryResponseDto>> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const allowed = RequestContext.branchFilter();
      if (query.branchId && allowed && !allowed.includes(query.branchId)) {
        return PaginatedResult.of([], 0, query);
      }
      const term = query.search?.trim();
      const where: Prisma.InvoiceWhereInput = {
        tenantId: RequestContext.requireTenantId(),
        ...(query.branchId
          ? { branchId: query.branchId }
          : allowed
            ? { branchId: { in: [...allowed] } }
            : {}),
        ...(query.customerId ? { customerId: query.customerId } : {}),
        ...(query.appointmentId ? { appointmentId: query.appointmentId } : {}),
        ...(query.status?.length ? { status: { in: query.status } } : {}),
        ...(query.from || query.to
          ? {
              businessDate: {
                ...(query.from ? { gte: dateColumn(query.from) } : {}),
                ...(query.to ? { lte: dateColumn(query.to) } : {}),
              },
            }
          : {}),
        ...(term
          ? {
              OR: [
                { number: { contains: term, mode: 'insensitive' } },
                { guestName: { contains: term, mode: 'insensitive' } },
                { customer: { fullName: { contains: term, mode: 'insensitive' } } },
              ],
            }
          : {}),
      };
      const rows = await tx.invoice.findMany({
        where,
        include: INVOICE_SUMMARY_INCLUDE,
        orderBy: [{ [query.sort]: query.order }, { id: query.order }],
        skip: query.skip,
        take: query.pageSize,
      });
      const total = await tx.invoice.count({ where });
      return PaginatedResult.of(rows.map(toInvoiceSummaryDto), total, query);
    });
  }

  get(id: string): Promise<InvoiceResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => toInvoiceDto(await this.find(tx, id)));
  }

  /** The invoice with the business and branch details printed on the receipt. */
  receipt(id: string): Promise<ReceiptResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const invoice = await this.find(tx, id);
      const branch = await this.branches.requireAccessible(tx, invoice.branchId);
      const { tenant, settings } = await this.tenants.forDocuments(tx);
      const local = await this.branches.settingsFor(tx, branch.id);
      return {
        invoice: toInvoiceDto(invoice),
        business: {
          name: tenant.name,
          legalName: tenant.legalName,
          phone: settings.phone,
          email: settings.email,
          website: settings.website,
          address: addressLines(settings),
          registrationNumber: settings.registrationNumber,
          taxRegistrationNumber: settings.taxRegistrationNumber,
          footer: local?.invoiceFooter ?? settings.invoiceFooter,
          brandColor: settings.brandColor,
        },
        branch: {
          name: branch.name,
          code: branch.code,
          phone: branch.phone,
          address: addressLines(branch),
        },
        timezone: branch.effectiveTimezone,
      };
    });
  }

  /** Appointments at a branch on a day that are ready to pay and not billed yet. */
  checkoutQueue(branchId: string, date?: string): Promise<CheckoutQueueEntryDto[]> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const branch = await this.branches.requireAccessible(tx, branchId);
      const day = date ?? localDate(new Date(), branch.effectiveTimezone);
      const candidates = await this.appointments.checkoutCandidates(
        tx,
        branch.id,
        day,
        branch.effectiveTimezone,
      );
      if (!candidates.length) return [];
      const billed = await tx.invoice.findMany({
        where: {
          tenantId: branch.tenantId,
          appointmentId: { in: candidates.map((c) => c.id) },
          status: { not: 'VOID' },
        },
        select: { appointmentId: true },
      });
      const done = new Set(billed.map((b) => b.appointmentId));
      return candidates.filter((c) => !done.has(c.id)).map(toQueueEntry);
    });
  }

  // ---------------------------------------------------------------------------
  // Checkout
  // ---------------------------------------------------------------------------

  async create(dto: CreateInvoiceDto, key: string | undefined): Promise<InvoiceResponseDto> {
    const afterCommit: (() => void)[] = [];
    const outcome = await this.idempotency.execute(
      { scope: 'invoice.create', key, body: dto },
      async (tx) => {
        const invoice = await this.issue(tx, dto, afterCommit);
        return { entityId: invoice.id, value: invoice };
      },
      (id) => this.get(id),
    );
    if (!outcome.replayed) for (const effect of afterCommit) effect();
    return outcome.value;
  }

  /** Settles (part of) the balance of an issued invoice. */
  async addPayments(
    id: string,
    dto: AddPaymentsDto,
    key: string | undefined,
  ): Promise<InvoiceResponseDto> {
    const afterCommit: (() => void)[] = [];
    const outcome = await this.idempotency.execute(
      { scope: 'invoice.payment', key, body: { id, ...dto } },
      async (tx) => {
        const invoice = await this.lock(tx, id);
        if (invoice.status !== 'ISSUED') {
          throw conflict(
            'INVOICE_NOT_OPEN',
            invoice.status === 'PAID' ? 'This invoice is already paid' : 'This invoice is void',
          );
        }
        const branch = await this.branches.requireAccessible(tx, invoice.branchId);
        const paid = await this.payments.receive(tx, invoice, dto.payments, till(branch));
        if (paid) await this.notifyPaid(tx, invoice, branch.effectiveTimezone);
        await this.audit.record(tx, {
          action: 'invoice.payment-received',
          entityType: 'invoice',
          entityId: id,
          after: {
            number: invoice.number,
            payments: dto.payments.map((p) => ({ methodId: p.methodId, amount: p.amount })),
            paid,
          },
        });
        const row = await this.find(tx, id);
        if (paid) afterCommit.push(() => this.emit(INVOICE_EVENTS.paid, row));
        return { entityId: id, value: toInvoiceDto(row) };
      },
      (entityId) => this.get(entityId),
    );
    if (!outcome.replayed) for (const effect of afterCommit) effect();
    return outcome.value;
  }

  private async issue(
    tx: Tx,
    dto: CreateInvoiceDto,
    afterCommit: (() => void)[],
  ): Promise<InvoiceResponseDto> {
    const tenantId = RequestContext.requireTenantId();
    const principal = RequestContext.requirePrincipal();
    const branch = await this.branches.requireAccessible(tx, dto.branchId);
    RequestContext.assertBranchAccess(branch.id);
    if (branch.status !== 'ACTIVE') {
      throw businessRule('BRANCH_INACTIVE', 'This branch is closed for sales');
    }
    const discounted = Boolean(dto.discount) || dto.items.some((i) => i.discount);
    if (dto.items.some((i) => i.customerPackageItemId && i.discount)) {
      throw businessRule('REDEMPTION_NOT_DISCOUNTABLE', 'A package session is already paid for');
    }
    if (discounted && !RequestContext.hasPermission('sales.discount')) {
      throw new ReasonedException(
        HttpStatus.FORBIDDEN,
        'Your role cannot give discounts',
        'DISCOUNT_NOT_ALLOWED',
      );
    }

    const appointment = dto.appointmentId
      ? await this.appointmentForCheckout(tx, dto.appointmentId, branch.id)
      : null;
    const customerId = dto.customerId ?? appointment?.customerId ?? null;
    if (customerId) await this.customers.requireActive(tx, customerId);
    const guestName = customerId ? null : (dto.guestName ?? appointment?.guestName ?? null);
    const businessDate = localDate(new Date(), branch.effectiveTimezone);

    const lines = await this.resolveLines(tx, branch, dto.items, appointment, {
      customerId,
      businessDate,
    });
    const tips = dto.tips ?? [];
    if (new Set(tips.map((t) => t.employeeId)).size !== tips.length) {
      throw businessRule('DUPLICATE_TIP', 'Give each person one tip amount');
    }
    await this.employees.namesFor(tx, [
      ...lines.flatMap((l) => (l.employeeId ? [l.employeeId] : [])),
      ...tips.map((t) => t.employeeId),
    ]);
    for (const line of lines) {
      const expiresOn = line.item.giftVoucher?.expiresOn;
      if (expiresOn && expiresOn < businessDate) {
        throw businessRule('INVALID_EXPIRY', 'A gift voucher cannot expire in the past');
      }
    }

    // Price the cart with the shared engine (the till shows the same figures).
    // Members get their membership's discount on services automatically.
    const context = await this.settings.pricingContext(tx, branch);
    const member =
      customerId && this.ports.memberships
        ? await this.ports.memberships.memberDiscount(tx, customerId, businessDate)
        : null;
    const priced = price(() =>
      priceInvoice({
        pricesIncludeTax: context.pricesIncludeTax,
        serviceChargeRate: context.serviceChargeRate,
        taxes: context.taxes,
        lines: lines.map((l) => ({
          type: l.item.type,
          quantity: String(l.quantity),
          unitPrice: l.unitPrice,
          discount: l.item.discount ?? null,
        })),
        invoiceDiscount: dto.discount ?? null,
        memberDiscountRate: member?.rate ?? null,
      }),
    );
    const memberDiscounted =
      member && new Prisma.Decimal(priced.memberDiscountTotal).greaterThan(0);
    if (dto.expectedTotal && !new Prisma.Decimal(dto.expectedTotal).equals(priced.total)) {
      throw conflict(
        'TOTAL_CHANGED',
        `Prices changed: the total is now ${priced.total}. Check the cart and charge again.`,
      );
    }
    const tipTotal = tips.reduce((sum, t) => sum.plus(t.amount), new Prisma.Decimal(0));

    // Number last: the sequence row stays locked until commit.
    const sequenceNumber = await this.sequences.next(tx, branch.id, 'INVOICE');
    let invoice: Invoice;
    try {
      invoice = await tx.invoice.create({
        data: {
          tenantId,
          branchId: branch.id,
          sequenceNumber,
          number: formatDocumentNumber(context.invoicePrefix, branch.code, sequenceNumber),
          customerId,
          guestName,
          appointmentId: appointment?.id ?? null,
          customerMembershipId: memberDiscounted ? member.customerMembershipId : null,
          currencyCode: context.currencyCode,
          pricesIncludeTax: context.pricesIncludeTax,
          serviceChargeRate: context.serviceChargeRate,
          discountType: dto.discount?.type ?? null,
          discountValue: dto.discount?.value ?? null,
          discountReason: dto.discountReason ?? null,
          subtotal: priced.subtotal,
          discountTotal: priced.discountTotal,
          netTotal: priced.netTotal,
          serviceChargeTotal: priced.serviceChargeTotal,
          taxTotal: priced.taxTotal,
          total: priced.total,
          tipTotal,
          businessDate: dateColumn(businessDate),
          notes: dto.notes ?? null,
          issuedById: principal.userId,
          issuedByName: principal.fullName,
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw conflict('APPOINTMENT_INVOICED', 'This appointment has already been checked out');
      }
      throw error;
    }
    await this.writeLines(tx, invoice, branch, lines, priced, customerId, businessDate);
    if (tips.length) {
      await tx.invoiceTip.createMany({
        data: tips.map((t) => ({
          tenantId,
          invoiceId: invoice.id,
          employeeId: t.employeeId,
          amount: t.amount,
        })),
      });
    }
    const paid = await this.payments.receive(tx, invoice, dto.payments ?? [], till(branch));
    if (paid) await this.notifyPaid(tx, invoice, branch.effectiveTimezone);
    if (appointment) afterCommit.push(await this.appointments.completeForCheckout(tx, appointment));

    await this.audit.record(tx, {
      action: 'invoice.issued',
      entityType: 'invoice',
      entityId: invoice.id,
      after: {
        number: invoice.number,
        branchId: branch.id,
        customerId,
        appointmentId: invoice.appointmentId,
        total: priced.total,
        tipTotal: money(tipTotal),
        items: lines.length,
        paid,
        ...(memberDiscounted ? { memberDiscount: priced.memberDiscountTotal } : {}),
        ...(lines.some((l) => l.redemption)
          ? { packageSessions: lines.filter((l) => l.redemption).length }
          : {}),
        ...(lines.some((l) => l.productId)
          ? { products: lines.filter((l) => l.productId).length }
          : {}),
      },
      metadata: discounted
        ? { discountTotal: priced.discountTotal, discountReason: dto.discountReason ?? null }
        : null,
    });
    const row = await this.find(tx, invoice.id);
    afterCommit.push(() => this.emit(INVOICE_EVENTS.issued, row));
    if (paid) afterCommit.push(() => this.emit(INVOICE_EVENTS.paid, row));
    return toInvoiceDto(row);
  }

  /** The appointment being checked out, locked, at this branch, not billed yet. */
  private async appointmentForCheckout(
    tx: Tx,
    appointmentId: string,
    branchId: string,
  ): Promise<AppointmentRow> {
    const appointment = await this.appointments.lockForCheckout(tx, appointmentId);
    if (appointment.branchId !== branchId) {
      throw businessRule('WRONG_BRANCH', 'Check this appointment out at its own branch');
    }
    const billed = await tx.invoice.count({
      where: { tenantId: appointment.tenantId, appointmentId, status: { not: 'VOID' } },
    });
    if (billed) {
      throw conflict('APPOINTMENT_INVOICED', 'This appointment has already been checked out');
    }
    return appointment;
  }

  /**
   * Prices come from the API, never the till: appointment lines keep their
   * quoted price, other services take today's branch price, packages and
   * memberships their catalogue price, products their till price, a service
   * paid with a package session is 0, and only custom items and voucher
   * values are typed in.
   */
  private async resolveLines(
    tx: Tx,
    branch: SalesBranch,
    items: readonly CheckoutItemDto[],
    appointment: AppointmentRow | null,
    sale: { customerId: string | null; businessDate: string },
  ): Promise<ResolvedLine[]> {
    const needsClient = items.some(
      (i) => i.type === 'PACKAGE' || i.type === 'MEMBERSHIP' || i.customerPackageItemId,
    );
    if (needsClient && !sale.customerId) {
      throw businessRule(
        'CLIENT_REQUIRED',
        'Packages, memberships and package sessions belong to a client: choose the client first',
      );
    }
    const redeemable = await this.redeemable(tx, items, sale);
    const fromCatalogue = items.filter(
      (i) =>
        i.type === 'SERVICE' && !i.appointmentLineId && !i.customerPackageItemId && i.serviceId,
    );
    const catalogue = fromCatalogue.length
      ? await this.services.forBooking(
          tx,
          branch.id,
          fromCatalogue.map((i) => i.serviceId!),
        )
      : new Map();
    const usedLines = new Set<string>();
    const quotes = await this.quotes(tx, items);

    return items.map((item, index): ResolvedLine => {
      const quantity = item.quantity ?? 1;
      const base = { item, appointmentLineId: null, productId: null, quantity, redemption: null };
      switch (item.type) {
        case 'SERVICE': {
          const session = item.customerPackageItemId
            ? redeemable.get(item.customerPackageItemId)!
            : null;
          const redemption = session
            ? { customerPackageItemId: item.customerPackageItemId! }
            : null;
          if (item.appointmentLineId) {
            const line = appointment?.lines.find((l) => l.id === item.appointmentLineId);
            if (!line || (item.serviceId && item.serviceId !== line.serviceId)) {
              throw businessRule(
                'UNKNOWN_APPOINTMENT_LINE',
                'This service is not part of the appointment being checked out',
              );
            }
            if (usedLines.has(line.id)) {
              throw businessRule('DUPLICATE_LINE', 'Each booked service can be billed once');
            }
            usedLines.add(line.id);
            if (session && session.serviceId !== line.serviceId) throw sessionMismatch(session);
            return {
              ...base,
              serviceId: line.serviceId,
              appointmentLineId: line.id,
              employeeId: item.employeeId ?? line.employeeId,
              description: line.service.name,
              unitPrice: session ? '0.00' : money(line.price),
              redemption,
            };
          }
          if (session) {
            if (item.serviceId && item.serviceId !== session.serviceId) {
              throw sessionMismatch(session);
            }
            return {
              ...base,
              serviceId: session.serviceId,
              employeeId: item.employeeId ?? null,
              description: session.serviceName,
              unitPrice: '0.00',
              redemption,
            };
          }
          if (!item.serviceId) throw businessRule('SERVICE_REQUIRED', 'Choose the service sold');
          const service = catalogue.get(item.serviceId)!;
          return {
            ...base,
            serviceId: service.id,
            employeeId: item.employeeId ?? null,
            description: service.name,
            unitPrice: money(service.price),
          };
        }
        case 'PACKAGE':
        case 'MEMBERSHIP': {
          if (quantity !== 1) {
            throw businessRule('ONE_PER_LINE', 'Sell each package or membership on its own line');
          }
          const quote = quotes.get(index)!;
          return {
            ...base,
            serviceId: null,
            employeeId: item.employeeId ?? null,
            description: quote.description,
            unitPrice: quote.unitPrice,
          };
        }
        case 'PRODUCT': {
          const quote = quotes.get(index)!;
          return {
            ...base,
            serviceId: null,
            productId: item.productId!,
            employeeId: item.employeeId ?? null,
            description: quote.description,
            unitPrice: quote.unitPrice,
          };
        }
        case 'CUSTOM':
          if (!item.description || !item.unitPrice) {
            throw businessRule('ITEM_DETAILS_REQUIRED', 'Give the item a name and a price');
          }
          return {
            ...base,
            serviceId: null,
            employeeId: item.employeeId ?? null,
            description: item.description,
            unitPrice: item.unitPrice,
          };
        case 'GIFT_VOUCHER':
          if (!item.unitPrice || new Prisma.Decimal(item.unitPrice).lessThanOrEqualTo(0)) {
            throw businessRule('ITEM_DETAILS_REQUIRED', 'Enter the value of the gift voucher');
          }
          if (quantity !== 1) {
            throw businessRule('ONE_VOUCHER_PER_LINE', 'Sell each gift voucher on its own line');
          }
          return {
            ...base,
            serviceId: null,
            employeeId: null,
            description: item.description ?? 'Gift voucher',
            unitPrice: item.unitPrice,
          };
      }
    });
  }

  /** Package sessions the cart uses, checked together (totals per item) and locked. */
  private async redeemable(
    tx: Tx,
    items: readonly CheckoutItemDto[],
    sale: { customerId: string | null; businessDate: string },
  ): Promise<Map<string, RedeemableItem>> {
    const totals = new Map<string, number>();
    for (const item of items) {
      if (!item.customerPackageItemId) continue;
      if (item.type !== 'SERVICE') {
        throw businessRule('SERVICE_REQUIRED', 'A package session pays for a service');
      }
      const id = item.customerPackageItemId;
      totals.set(id, (totals.get(id) ?? 0) + (item.quantity ?? 1));
    }
    if (!totals.size) return new Map();
    return this.ports.packages().checkRedemptions(tx, {
      customerId: sale.customerId!,
      businessDate: sale.businessDate,
      redemptions: [...totals].map(([customerPackageItemId, quantity]) => ({
        customerPackageItemId,
        quantity,
      })),
    });
  }

  /** Catalogue names and prices of the packages, memberships and products sold, by line index. */
  private async quotes(
    tx: Tx,
    items: readonly CheckoutItemDto[],
  ): Promise<Map<number, { description: string; unitPrice: string }>> {
    const quotes = new Map<number, { description: string; unitPrice: string }>();
    const products = items.filter((i) => i.type === 'PRODUCT');
    if (products.some((i) => !i.productId)) {
      throw businessRule('PRODUCT_REQUIRED', 'Choose the product sold');
    }
    const productQuotes = products.length
      ? await this.ports
          .products()
          .quoteProducts(tx, [...new Set(products.map((i) => i.productId!))])
      : new Map<string, { description: string; unitPrice: string }>();
    for (const [index, item] of items.entries()) {
      if (item.type === 'PRODUCT') quotes.set(index, productQuotes.get(item.productId!)!);
      if (item.type === 'PACKAGE') {
        if (!item.packageId) throw businessRule('PACKAGE_REQUIRED', 'Choose the package sold');
        quotes.set(index, await this.ports.packages().quotePackage(tx, item.packageId));
      } else if (item.type === 'MEMBERSHIP') {
        if (!item.membershipPlanId) {
          throw businessRule('PLAN_REQUIRED', 'Choose the membership plan sold');
        }
        quotes.set(index, await this.ports.membershipSales().quotePlan(tx, item.membershipPlanId));
      }
    }
    return quotes;
  }

  /** Lines with their frozen figures and taxes, and the vouchers they sell. */
  private async writeLines(
    tx: Tx,
    invoice: Invoice,
    branch: SalesBranch,
    lines: readonly ResolvedLine[],
    priced: PricingResult,
    customerId: string | null,
    businessDate: string,
  ): Promise<void> {
    const stock: StockLine[] = [];
    for (const [index, line] of lines.entries()) {
      const figures = priced.lines[index]!;
      const item = await tx.invoiceItem.create({
        data: {
          tenantId: invoice.tenantId,
          invoiceId: invoice.id,
          sortOrder: index,
          type: line.item.type,
          serviceId: line.serviceId,
          productId: line.productId,
          appointmentLineId: line.appointmentLineId,
          employeeId: line.employeeId,
          description: line.description,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          discountType: line.item.discount?.type ?? null,
          discountValue: line.item.discount?.value ?? null,
          discountAmount: figures.discountAmount,
          memberDiscountAmount: figures.memberDiscountAmount,
          netAmount: figures.netAmount,
          serviceChargeAmount: figures.serviceChargeAmount,
          taxAmount: figures.taxAmount,
          lineTotal: figures.lineTotal,
        },
      });
      if (isRevenueItem(line.item.type) && figures.taxes.length) {
        await tx.invoiceTax.createMany({
          data: figures.taxes.map((t) => ({
            tenantId: invoice.tenantId,
            invoiceId: invoice.id,
            invoiceItemId: item.id,
            taxRateId: t.taxId,
            name: t.name,
            rate: t.rate,
            taxableAmount: t.taxableAmount,
            amount: t.amount,
          })),
        });
      }
      if (line.item.type === 'GIFT_VOUCHER') {
        await this.vouchersIssue(tx, invoice, branch, line, item.id, customerId);
      }
      const sold = {
        invoiceId: invoice.id,
        invoiceItemId: item.id,
        branchId: branch.id,
        customerId: customerId!,
        businessDate,
        unitPrice: line.unitPrice,
      };
      if (line.item.type === 'PACKAGE') {
        await this.ports.packages().sellPackage(tx, { ...sold, packageId: line.item.packageId! });
      }
      if (line.item.type === 'MEMBERSHIP') {
        await this.ports
          .membershipSales()
          .sellMembership(tx, { ...sold, planId: line.item.membershipPlanId! });
      }
      if (line.redemption) {
        await this.ports.packages().redeem(tx, {
          customerPackageItemId: line.redemption.customerPackageItemId,
          quantity: line.quantity,
          invoiceId: invoice.id,
          invoiceItemId: item.id,
          employeeId: line.employeeId,
          businessDate,
        });
      }
      if (line.item.type === 'PRODUCT' || line.item.type === 'SERVICE') {
        stock.push({
          invoiceItemId: item.id,
          type: line.item.type,
          productId: line.productId,
          serviceId: line.serviceId,
          quantity: line.quantity,
        });
      }
    }
    // Products sold and what the services' recipes use leave the branch's stock.
    if (stock.length && this.ports.inventory) {
      await this.ports.inventory.stockOut(tx, {
        invoiceId: invoice.id,
        branchId: branch.id,
        businessDate,
        lines: stock,
      });
    }
  }

  private vouchersIssue(
    tx: Tx,
    invoice: Invoice,
    branch: SalesBranch,
    line: ResolvedLine,
    invoiceItemId: string,
    customerId: string | null,
  ) {
    return this.vouchers.issue(tx, {
      branchId: branch.id,
      amount: new Prisma.Decimal(line.unitPrice),
      expiresOn: line.item.giftVoucher?.expiresOn ?? null,
      customerId,
      recipientName: line.item.giftVoucher?.recipientName ?? null,
      invoiceId: invoice.id,
      invoiceItemId,
    });
  }

  // ---------------------------------------------------------------------------
  // Shared with corrections
  // ---------------------------------------------------------------------------

  /** Locks an invoice for a change (payments, void, refund). 404 if not visible. */
  async lock(tx: Tx, id: string): Promise<Invoice> {
    const tenantId = RequestContext.requireTenantId();
    await tx.$queryRaw`SELECT id FROM invoices
      WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE`;
    const invoice = await tx.invoice.findFirst({ where: { id, tenantId } });
    if (!invoice || !RequestContext.canAccessBranch(invoice.branchId)) {
      throw new NotFoundException('Invoice not found');
    }
    return invoice;
  }

  /** 404 for unknown, other-tenant and inaccessible invoices alike. */
  async find(tx: Tx, id: string): Promise<InvoiceRow> {
    const row = await tx.invoice.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId() },
      include: INVOICE_INCLUDE,
    });
    if (!row || !RequestContext.canAccessBranch(row.branchId)) {
      throw new NotFoundException('Invoice not found');
    }
    return row;
  }

  /** Settlement participants (commissions): the invoice is now paid in full. */
  private async notifyPaid(tx: Tx, invoice: Invoice, timeZone: string): Promise<void> {
    if (!this.participants.length) return;
    const where = { tenantId: invoice.tenantId, invoiceId: invoice.id };
    const items = await tx.invoiceItem.findMany({ where, orderBy: { sortOrder: 'asc' } });
    const tips = await tx.invoiceTip.findMany({ where });
    const payments = await tx.payment.findMany({
      where: { ...where, kind: 'PAYMENT' },
      orderBy: { createdAt: 'asc' },
    });
    const settled = {
      ...correction(invoice, timeZone),
      lines: items.map((i) => ({
        id: i.id,
        type: i.type,
        serviceId: i.serviceId,
        employeeId: i.employeeId,
        description: i.description,
        quantity: i.quantity.toString(),
        netAmount: money(i.netAmount),
      })),
      tips: tips.map((t) => ({ employeeId: t.employeeId, amount: money(t.amount) })),
      payments: payments.map((p) => ({ methodType: p.methodType, amount: money(p.amount) })),
    };
    for (const participant of this.participants) await participant.invoicePaid(tx, settled);
  }

  /** Settlement participants: the invoice was voided in this transaction. */
  async notifyVoided(tx: Tx, invoice: Invoice, timeZone: string): Promise<void> {
    for (const participant of this.participants) {
      await participant.invoiceVoided(tx, correction(invoice, timeZone));
    }
  }

  /** Settlement participants: a credit note was issued against the invoice. */
  async notifyCredited(
    tx: Tx,
    invoice: Invoice,
    note: { id: string; number: string },
    items: CreditedInvoice['items'],
    timeZone: string,
  ): Promise<void> {
    for (const participant of this.participants) {
      await participant.invoiceCredited(tx, {
        ...correction(invoice, timeZone),
        creditNoteId: note.id,
        creditNoteNumber: note.number,
        items,
      });
    }
  }

  emit(event: string, row: Invoice, extra: Partial<InvoiceEvent> = {}): void {
    const payload: InvoiceEvent = {
      tenantId: row.tenantId,
      invoiceId: row.id,
      branchId: row.branchId,
      customerId: row.customerId,
      appointmentId: row.appointmentId,
      total: money(row.total),
      actorUserId: RequestContext.principal()?.userId ?? null,
      ...extra,
    };
    this.events.emit(event, payload);
  }
}

const correction = (invoice: Invoice, timeZone: string) => ({
  tenantId: invoice.tenantId,
  invoiceId: invoice.id,
  number: invoice.number,
  branchId: invoice.branchId,
  customerId: invoice.customerId,
  businessDate: localDate(new Date(), timeZone),
});

export const till = (branch: SalesBranch): Till => ({
  branchId: branch.id,
  timeZone: branch.effectiveTimezone,
});

const sessionMismatch = (session: RedeemableItem) =>
  businessRule(
    'PACKAGE_SERVICE_MISMATCH',
    `The session from "${session.packageName}" is for ${session.serviceName}`,
  );

/** Engine rule violations → 422 with the engine's reason. */
function price(run: () => PricingResult): PricingResult {
  try {
    return run();
  } catch (error) {
    if (error instanceof PricingError) throw businessRule(error.reason, error.message);
    throw error;
  }
}

function addressLines(a: {
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  postalCode: string | null;
}): string[] {
  return [a.addressLine1, a.addressLine2, [a.city, a.postalCode].filter(Boolean).join(' ')].filter(
    (line): line is string => Boolean(line),
  );
}

function toQueueEntry(row: AppointmentRow): CheckoutQueueEntryDto {
  const total = row.lines.reduce((sum, l) => sum.plus(l.price), new Prisma.Decimal(0));
  return {
    appointmentId: row.id,
    status: row.status as CheckoutQueueEntryDto['status'],
    startsAt: row.startsAt.toISOString(),
    customer: row.customer
      ? {
          id: row.customer.id,
          fullName: row.customer.fullName,
          phone: row.customer.phone,
          email: row.customer.email,
        }
      : null,
    guestName: row.guestName,
    lines: row.lines.map((l) => ({
      appointmentLineId: l.id,
      serviceId: l.serviceId,
      serviceName: l.service.name,
      employeeId: l.employeeId,
      employeeName: l.employee.fullName,
      price: money(l.price),
    })),
    total: money(total),
  };
}
