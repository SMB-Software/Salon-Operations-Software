import { Injectable, NotFoundException } from '@nestjs/common';
import type { PricingTax } from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { isUniqueViolation } from '../../common/errors/database-errors.js';
import { businessRule, conflict } from '../../common/errors/reasoned.exception.js';
import { PrismaService, type TenantTransaction } from '../../database/prisma.service.js';
import type {
  Branch,
  PaymentMethod,
  PaymentMethodType,
  TaxRate,
} from '../../generated/prisma/client.js';
import { diffSnapshots } from '../audit/audit-snapshot.js';
import { AuditService } from '../audit/audit.service.js';
import { BranchesService } from '../branches/branches.service.js';
import { TenantsService } from '../tenants/tenants.service.js';
import type {
  CheckoutSettingsResponseDto,
  CreatePaymentMethodDto,
  CreateTaxRateDto,
  PaymentMethodResponseDto,
  TaxRateResponseDto,
  UpdatePaymentMethodDto,
  UpdateTaxRateDto,
} from './dto/sales.dto.js';

type Tx = TenantTransaction;

/** Methods every business starts with (created on first use; renamable, deactivatable). */
const DEFAULT_PAYMENT_METHODS: { name: string; type: PaymentMethodType }[] = [
  { name: 'Cash', type: 'CASH' },
  { name: 'Card', type: 'CARD' },
  { name: 'QR payment', type: 'QR' },
  { name: 'Bank transfer', type: 'BANK_TRANSFER' },
  { name: 'Gift voucher', type: 'GIFT_VOUCHER' },
];

/** What prices a cart at a branch: frozen onto the invoice. */
export interface PricingContext {
  currencyCode: string;
  pricesIncludeTax: boolean;
  serviceChargeRate: string | null;
  taxes: (PricingTax & { row: TaxRate })[];
  invoicePrefix: string;
}

/**
 * Sales configuration (BR-S3, BR-T3): the business's taxes and payment
 * methods, and the pricing context of a branch (service charge and invoice
 * prefix overridden per branch, tax mode and taxes business-wide). Changes
 * to rates never touch issued invoices: they freeze their own copies.
 */
@Injectable()
export class SalesSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly branches: BranchesService,
    private readonly tenants: TenantsService,
  ) {}

  // --- Taxes -------------------------------------------------------------------

  listTaxRates(): Promise<TaxRateResponseDto[]> {
    return this.prisma.withCurrentTenant(async (tx) =>
      (
        await tx.taxRate.findMany({
          where: { tenantId: RequestContext.requireTenantId() },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        })
      ).map(toTaxRateDto),
    );
  }

  createTaxRate(dto: CreateTaxRateDto): Promise<TaxRateResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const row = await tx.taxRate.create({
        data: { tenantId: RequestContext.requireTenantId(), ...dto },
      });
      await this.audit.record(tx, {
        action: 'tax-rate.created',
        entityType: 'tax-rate',
        entityId: row.id,
        after: { name: row.name, rate: row.rate, isActive: row.isActive },
      });
      return toTaxRateDto(row);
    });
  }

  updateTaxRate(id: string, dto: UpdateTaxRateDto): Promise<TaxRateResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const before = await tx.taxRate.findFirst({
        where: { id, tenantId: RequestContext.requireTenantId() },
      });
      if (!before) throw new NotFoundException('Tax not found');
      const row = await tx.taxRate.update({ where: { id }, data: dto });
      const diff = diffSnapshots(
        { ...before, rate: before.rate.toFixed(4) },
        { ...dto, ...(dto.rate !== undefined ? { rate: row.rate.toFixed(4) } : {}) },
      );
      if (diff) {
        await this.audit.record(tx, {
          action: 'tax-rate.updated',
          entityType: 'tax-rate',
          entityId: id,
          ...diff,
        });
      }
      return toTaxRateDto(row);
    });
  }

  // --- Payment methods -----------------------------------------------------------

  listPaymentMethods(): Promise<PaymentMethodResponseDto[]> {
    return this.prisma.withCurrentTenant(async (tx) =>
      (await this.paymentMethods(tx)).map(toPaymentMethodDto),
    );
  }

  createPaymentMethod(dto: CreatePaymentMethodDto): Promise<PaymentMethodResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      await this.ensureDefaults(tx);
      const row = await this.guardName(() =>
        tx.paymentMethod.create({ data: { tenantId: RequestContext.requireTenantId(), ...dto } }),
      );
      await this.audit.record(tx, {
        action: 'payment-method.created',
        entityType: 'payment-method',
        entityId: row.id,
        after: { name: row.name, type: row.type },
      });
      return toPaymentMethodDto(row);
    });
  }

  updatePaymentMethod(id: string, dto: UpdatePaymentMethodDto): Promise<PaymentMethodResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const before = await tx.paymentMethod.findFirst({
        where: { id, tenantId: RequestContext.requireTenantId() },
      });
      if (!before) throw new NotFoundException('Payment method not found');
      if (before.type === 'LOYALTY_POINTS' && dto.isActive !== undefined) {
        // On while the loyalty programme is, off while it is not.
        throw businessRule(
          'SYSTEM_METHOD',
          'Loyalty points are switched on or off with the loyalty programme',
        );
      }
      if (before.type === 'ONLINE_DEPOSIT' && dto.isActive !== undefined) {
        // Deposits already paid must stay usable at the till: always on once created.
        throw businessRule(
          'SYSTEM_METHOD',
          'Online deposits are managed by online booking and stay available for deposits already paid',
        );
      }
      const row = await this.guardName(() => tx.paymentMethod.update({ where: { id }, data: dto }));
      const diff = diffSnapshots(before, { ...dto });
      if (diff) {
        await this.audit.record(tx, {
          action: 'payment-method.updated',
          entityType: 'payment-method',
          entityId: id,
          ...diff,
        });
      }
      return toPaymentMethodDto(row);
    });
  }

  // --- Checkout ------------------------------------------------------------------

  checkoutSettings(branchId: string): Promise<CheckoutSettingsResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const branch = await this.branches.requireAccessible(tx, branchId);
      const context = await this.pricingContext(tx, branch);
      const methods = await this.paymentMethods(tx);
      return {
        branchId: branch.id,
        currencyCode: context.currencyCode,
        pricesIncludeTax: context.pricesIncludeTax,
        serviceChargeRate: context.serviceChargeRate,
        taxes: context.taxes.map((t) => toTaxRateDto(t.row)),
        paymentMethods: methods.filter((m) => m.isActive).map(toPaymentMethodDto),
      };
    });
  }

  /** How a cart is priced at `branch` right now. */
  async pricingContext(tx: Tx, branch: Branch): Promise<PricingContext> {
    const { tenant, settings } = await this.tenants.forDocuments(tx);
    const local = await this.branches.settingsFor(tx, branch.id);
    const rate = local?.serviceChargeRate ?? settings.serviceChargeRate;
    const taxes = await tx.taxRate.findMany({
      where: { tenantId: tenant.id, isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    return {
      currencyCode: tenant.currencyCode,
      pricesIncludeTax: settings.pricesIncludeTax,
      serviceChargeRate: rate && rate.greaterThan(0) ? rate.toFixed(4) : null,
      taxes: taxes.map((row) => ({ id: row.id, name: row.name, rate: row.rate.toFixed(4), row })),
      invoicePrefix: local?.invoicePrefix ?? settings.invoicePrefix,
    };
  }

  /** The business's payment methods, creating the defaults the first time. */
  async paymentMethods(tx: Tx): Promise<PaymentMethod[]> {
    await this.ensureDefaults(tx);
    return tx.paymentMethod.findMany({
      where: { tenantId: RequestContext.requireTenantId() },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
  }

  /**
   * Turns the business's method of a system-managed type (loyalty points) on
   * or off, creating it the first time. Called by the loyalty programme.
   */
  async setSystemMethod(
    tx: Tx,
    type: PaymentMethodType,
    name: string,
    isActive: boolean,
  ): Promise<void> {
    await this.ensureDefaults(tx);
    const tenantId = RequestContext.requireTenantId();
    const existing = await tx.paymentMethod.findFirst({ where: { tenantId, type } });
    if (existing) {
      if (existing.isActive !== isActive) {
        await tx.paymentMethod.update({ where: { id: existing.id }, data: { isActive } });
      }
      return;
    }
    if (!isActive) return;
    const taken = await tx.paymentMethod.count({
      where: { tenantId, name: { equals: name, mode: 'insensitive' } },
    });
    await tx.paymentMethod.create({
      data: {
        tenantId,
        type,
        name: taken ? `${name} (${type.toLowerCase()})` : name,
        sortOrder: 90,
      },
    });
  }

  /** Active payment methods among `ids` (callers refuse the missing ones). */
  async activeMethods(tx: Tx, ids: readonly string[]): Promise<Map<string, PaymentMethod>> {
    const rows = await tx.paymentMethod.findMany({
      where: { id: { in: [...new Set(ids)] }, tenantId: RequestContext.requireTenantId() },
    });
    return new Map(rows.filter((m) => m.isActive).map((m) => [m.id, m]));
  }

  /**
   * Inserts the default methods for a business that has none yet. Concurrent
   * first requests both try; ON CONFLICT DO NOTHING (the lower(name) index)
   * keeps one of each.
   */
  private async ensureDefaults(tx: Tx): Promise<void> {
    const tenantId = RequestContext.requireTenantId();
    if (await tx.paymentMethod.count({ where: { tenantId } })) return;
    await tx.paymentMethod.createMany({
      data: DEFAULT_PAYMENT_METHODS.map((m, index) => ({ tenantId, ...m, sortOrder: index })),
      skipDuplicates: true,
    });
  }

  private async guardName<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw conflict('PAYMENT_METHOD_NAME_TAKEN', 'A payment method with this name exists');
      }
      throw error;
    }
  }
}

export function toTaxRateDto(row: TaxRate): TaxRateResponseDto {
  return {
    id: row.id,
    name: row.name,
    rate: row.rate.toFixed(4),
    isActive: row.isActive,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toPaymentMethodDto(row: PaymentMethod): PaymentMethodResponseDto {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    isActive: row.isActive,
    sortOrder: row.sortOrder,
  };
}
