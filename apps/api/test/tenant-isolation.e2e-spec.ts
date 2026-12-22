/**
 * Proves row-level security isolates tenants. Requires a migrated database:
 *   TEST_DATABASE_URL            → salon_app role (the API's runtime role)
 *   TEST_MIGRATION_DATABASE_URL  → owner role, used only to arrange fixtures
 * Skipped when they are not set (CI provides them).
 */
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { AppConfigModule } from '../src/config/config.module.js';
import { DatabaseModule } from '../src/database/database.module.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { PrismaClient } from '../src/generated/prisma/client.js';

const ownerUrl = process.env.TEST_MIGRATION_DATABASE_URL;
const enabled = Boolean(process.env.TEST_DATABASE_URL && ownerUrl);

describe.skipIf(!enabled)('tenant isolation (row-level security)', () => {
  let owner: PrismaClient;
  let app: PrismaService;
  let closeApp: () => Promise<void>;
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const userA = randomUUID();

  const tenantData = (id: string, slug: string) => ({
    id,
    name: slug,
    slug,
    countryCode: 'LK',
    currencyCode: 'LKR',
    timezone: 'Asia/Colombo',
    defaultLocale: 'en-LK',
  });

  beforeAll(async () => {
    owner = new PrismaClient({ adapter: new PrismaPg({ connectionString: ownerUrl! }) });
    await owner.tenant.createMany({
      data: [
        tenantData(tenantA, `test-a-${tenantA.slice(0, 8)}`),
        tenantData(tenantB, `test-b-${tenantB.slice(0, 8)}`),
      ],
    });
    await owner.branch.createMany({
      data: [
        { tenantId: tenantA, name: 'A main', code: 'A1' },
        { tenantId: tenantB, name: 'B main', code: 'B1' },
      ],
    });
    await owner.user.create({
      data: { id: userA, email: `a-${tenantA.slice(0, 8)}@test.local`, fullName: 'A Owner' },
    });
    await owner.tenantMembership.create({ data: { tenantId: tenantA, userId: userA } });

    // Phase 1 tables
    await owner.businessSetting.createMany({
      data: [{ tenantId: tenantA }, { tenantId: tenantB, invoicePrefix: 'BBB' }],
    });
    const branchB = await owner.branch.findFirstOrThrow({ where: { tenantId: tenantB } });
    await owner.branchSetting.create({
      data: { tenantId: tenantB, branchId: branchB.id, invoicePrefix: 'B1' },
    });
    await owner.auditLog.createMany({
      data: [
        { tenantId: tenantA, action: 'test.created', entityType: 'test' },
        { tenantId: tenantB, action: 'test.created', entityType: 'test' },
        { tenantId: null, action: 'test.platform-event', entityType: 'test' },
      ],
    });
    await owner.authSession.create({
      data: {
        userId: userA,
        refreshTokenHash: randomUUID().replaceAll('-', '').padEnd(64, '0'),
        expiresAt: new Date(Date.now() + 60_000),
        absoluteExpiresAt: new Date(Date.now() + 60_000),
      },
    });

    // Phase 2 tables: one row of each in business B only.
    const at = (h: number) => new Date(Date.UTC(2030, 0, 7, h));
    const b = { tenantId: tenantB };
    await owner.branchBusinessHours.create({
      data: { ...b, branchId: branchB.id, weekday: 1, openMinute: 540, closeMinute: 1080 },
    });
    await owner.branchClosure.create({
      data: { ...b, branchId: branchB.id, date: new Date(Date.UTC(2030, 0, 1)) },
    });
    const customerB = await owner.customer.create({ data: { ...b, fullName: 'B Client' } });
    await owner.customerNote.create({ data: { ...b, customerId: customerB.id, body: 'secret' } });
    const resourceB = await owner.resource.create({
      data: { ...b, branchId: branchB.id, name: 'B chair', type: 'CHAIR' },
    });
    const categoryB = await owner.serviceCategory.create({ data: { ...b, name: 'B hair' } });
    const serviceB = await owner.service.create({
      data: { ...b, categoryId: categoryB.id, name: 'B cut', durationMinutes: 30, price: '100' },
    });
    const addonB = await owner.service.create({
      data: { ...b, name: 'B wash', durationMinutes: 15, price: '50' },
    });
    await owner.serviceBranchPrice.create({
      data: { ...b, serviceId: serviceB.id, branchId: branchB.id, price: '120' },
    });
    await owner.serviceAddon.create({
      data: { ...b, serviceId: serviceB.id, addonServiceId: addonB.id },
    });
    await owner.serviceResource.create({
      data: { ...b, serviceId: serviceB.id, resourceId: resourceB.id },
    });
    const employeeB = await owner.employee.create({
      data: { ...b, branchId: branchB.id, fullName: 'B Stylist' },
    });
    await owner.employeeService.create({
      data: { ...b, employeeId: employeeB.id, serviceId: serviceB.id },
    });
    await owner.employeeShift.create({
      data: {
        ...b,
        employeeId: employeeB.id,
        branchId: branchB.id,
        weekday: 1,
        startMinute: 540,
        endMinute: 1080,
      },
    });
    await owner.employeeLeave.create({
      data: { ...b, employeeId: employeeB.id, type: 'ANNUAL', startsAt: at(0), endsAt: at(23) },
    });
    await owner.employeeAttendance.create({
      data: { ...b, employeeId: employeeB.id, branchId: branchB.id, clockInAt: at(4) },
    });
    const appointmentB = await owner.appointment.create({
      data: {
        ...b,
        branchId: branchB.id,
        customerId: customerB.id,
        startsAt: at(4),
        endsAt: at(5),
      },
    });
    await owner.appointmentLine.create({
      data: {
        ...b,
        appointmentId: appointmentB.id,
        serviceId: serviceB.id,
        employeeId: employeeB.id,
        resourceId: resourceB.id,
        startsAt: at(4),
        endsAt: at(5),
        price: '120',
      },
    });
    await owner.appointmentStatusHistory.create({
      data: { ...b, appointmentId: appointmentB.id, toStatus: 'BOOKED' },
    });

    // Phase 3 tables: one row of each in business B only (an invoice and its
    // lines in one transaction: their totals are checked at commit).
    const businessDate = new Date(Date.UTC(2030, 0, 7));
    await owner.documentSequence.create({
      data: { ...b, branchId: branchB.id, documentType: 'INVOICE', lastNumber: 1 },
    });
    const vatB = await owner.taxRate.create({ data: { ...b, name: 'VAT', rate: '10' } });
    const cardB = await owner.paymentMethod.create({ data: { ...b, name: 'Card', type: 'CARD' } });
    const cashB = await owner.paymentMethod.create({ data: { ...b, name: 'Cash', type: 'CASH' } });
    const drawerB = await owner.cashDrawerSession.create({
      data: { ...b, branchId: branchB.id, businessDate, openingFloat: '1000' },
    });
    await owner.cashDrawerMovement.create({
      data: { ...b, sessionId: drawerB.id, type: 'PAY_IN', amount: '10', reason: 'Change' },
    });
    await owner.$transaction(async (tx) => {
      const invoice = await tx.invoice.create({
        data: {
          ...b,
          branchId: branchB.id,
          sequenceNumber: 1,
          number: 'INV-B1-000001',
          customerId: customerB.id,
          currencyCode: 'LKR',
          pricesIncludeTax: false,
          subtotal: '150',
          discountTotal: '0',
          netTotal: '150',
          serviceChargeTotal: '0',
          taxTotal: '10',
          total: '160',
          tipTotal: '5',
          businessDate,
        },
      });
      const line = await tx.invoiceItem.create({
        data: {
          ...b,
          invoiceId: invoice.id,
          sortOrder: 0,
          type: 'SERVICE',
          serviceId: serviceB.id,
          employeeId: employeeB.id,
          description: 'B cut',
          quantity: '1',
          unitPrice: '100',
          discountAmount: '0',
          netAmount: '100',
          serviceChargeAmount: '0',
          taxAmount: '10',
          lineTotal: '110',
        },
      });
      const voucherLine = await tx.invoiceItem.create({
        data: {
          ...b,
          invoiceId: invoice.id,
          sortOrder: 1,
          type: 'GIFT_VOUCHER',
          description: 'Gift voucher',
          quantity: '1',
          unitPrice: '50',
          discountAmount: '0',
          netAmount: '50',
          serviceChargeAmount: '0',
          taxAmount: '0',
          lineTotal: '50',
        },
      });
      await tx.invoiceTax.create({
        data: {
          ...b,
          invoiceId: invoice.id,
          invoiceItemId: line.id,
          taxRateId: vatB.id,
          name: 'VAT',
          rate: '10',
          taxableAmount: '100',
          amount: '10',
        },
      });
      await tx.invoiceTip.create({
        data: { ...b, invoiceId: invoice.id, employeeId: employeeB.id, amount: '5' },
      });
      await tx.payment.create({
        data: {
          ...b,
          branchId: branchB.id,
          invoiceId: invoice.id,
          kind: 'PAYMENT',
          paymentMethodId: cardB.id,
          methodType: 'CARD',
          methodName: 'Card',
          amount: '165',
          businessDate,
        },
      });
      const voucher = await tx.giftVoucher.create({
        data: {
          ...b,
          branchId: branchB.id,
          code: 'BBBBBBBBBBBB',
          initialAmount: '50',
          balance: '50',
          invoiceId: invoice.id,
          invoiceItemId: voucherLine.id,
        },
      });
      await tx.giftVoucherTransaction.create({
        data: {
          ...b,
          giftVoucherId: voucher.id,
          type: 'ISSUE',
          amount: '50',
          balanceAfter: '50',
          invoiceId: invoice.id,
        },
      });
      const note = await tx.creditNote.create({
        data: {
          ...b,
          branchId: branchB.id,
          invoiceId: invoice.id,
          sequenceNumber: 1,
          number: 'CN-B1-000001',
          reason: 'Test',
          netTotal: '100',
          serviceChargeTotal: '0',
          taxTotal: '10',
          total: '110',
          businessDate,
        },
      });
      await tx.creditNoteItem.create({
        data: {
          ...b,
          creditNoteId: note.id,
          invoiceItemId: line.id,
          amount: '110',
          netAmount: '100',
          serviceChargeAmount: '0',
          taxAmount: '10',
        },
      });
      await tx.payment.create({
        data: {
          ...b,
          branchId: branchB.id,
          invoiceId: invoice.id,
          kind: 'REFUND',
          creditNoteId: note.id,
          paymentMethodId: cashB.id,
          methodType: 'CASH',
          methodName: 'Cash',
          amount: '110',
          cashDrawerSessionId: drawerB.id,
          businessDate,
        },
      });
      await tx.idempotencyKey.create({
        data: {
          ...b,
          key: 'test-key-0001',
          scope: 'invoice.create',
          requestHash: '0'.repeat(64),
          entityId: invoice.id,
        },
      });
    });

    // Phase 4 tables: one row of each in business B only (a payroll run and
    // its rows in one transaction: their totals are checked at commit).
    const lineB = await owner.invoiceItem.findFirstOrThrow({
      where: { ...b, type: 'SERVICE' },
      include: { invoice: true },
    });
    const ruleB = await owner.commissionRule.create({
      data: { ...b, name: 'B services', itemType: 'SERVICE', calcType: 'PERCENT', rate: '10' },
    });
    await owner.commissionRuleTier.create({
      data: { ...b, ruleId: ruleB.id, fromAmount: '100000', rate: '12' },
    });
    await owner.commission.create({
      data: {
        ...b,
        branchId: branchB.id,
        employeeId: employeeB.id,
        kind: 'COMMISSION',
        earnedOn: businessDate,
        amount: '10',
        baseAmount: '100',
        invoiceId: lineB.invoiceId,
        invoiceNumber: lineB.invoice.number,
        invoiceItemId: lineB.id,
        ruleId: ruleB.id,
        ruleName: ruleB.name,
        calcType: 'PERCENT',
        rate: '10',
        description: 'B cut',
      },
    });
    const structureB = await owner.salaryStructure.create({
      data: { ...b, employeeId: employeeB.id, effectiveFrom: businessDate, basicSalary: '1000' },
    });
    await owner.salaryStructureItem.create({
      data: { ...b, structureId: structureB.id, type: 'EARNING', name: 'Travel', amount: '100' },
    });
    await owner.payrollContributionRule.create({
      data: { ...b, name: 'EPF', kind: 'EMPLOYEE_DEDUCTION', rate: '8' },
    });
    await owner.employeeAdvance.create({
      data: {
        ...b,
        employeeId: employeeB.id,
        amount: '500',
        issuedOn: businessDate,
        reason: 'Festival',
      },
    });
    await owner.$transaction(async (tx) => {
      const period = await tx.payrollPeriod.create({
        data: {
          ...b,
          name: 'January 2030',
          startDate: new Date(Date.UTC(2030, 0, 1)),
          endDate: new Date(Date.UTC(2030, 0, 31)),
          currencyCode: 'LKR',
          totalGross: '1000',
          totalNet: '1000',
        },
      });
      const payroll = await tx.payroll.create({
        data: {
          ...b,
          periodId: period.id,
          employeeId: employeeB.id,
          employeeName: 'B Stylist',
          branchId: branchB.id,
          basicSalary: '1000',
          commissionTotal: '0',
          tipTotal: '0',
          grossPay: '1000',
          totalDeductions: '0',
          employerContributions: '0',
          netPay: '1000',
        },
      });
      await tx.payrollItem.create({
        data: {
          ...b,
          payrollId: payroll.id,
          type: 'EARNING',
          category: 'BASIC',
          name: 'Basic salary',
          amount: '1000',
        },
      });
    });

    // Phase 5 tables: one row of each in business B only (a package and a
    // membership sold on one invoice, one session used on it, points earned).
    const servicePackageB = await owner.servicePackage.create({
      data: { ...b, name: 'B five cuts', price: '300', validityDays: 365 },
    });
    await owner.packageService.create({
      data: { ...b, packageId: servicePackageB.id, serviceId: serviceB.id, quantity: 5 },
    });
    const planB = await owner.membershipPlan.create({
      data: { ...b, name: 'B gold', price: '200', durationMonths: 12, discountRate: '10' },
    });
    await owner.loyaltyProgram.create({
      data: { ...b, name: 'B rewards', isEnabled: true, spendPerPoint: '100', pointValue: '1' },
    });
    await owner.$transaction(async (tx) => {
      const line = (
        sortOrder: number,
        type: 'PACKAGE' | 'MEMBERSHIP' | 'SERVICE',
        net: string,
      ) => ({
        ...b,
        sortOrder,
        type,
        description: type,
        quantity: '1',
        unitPrice: net,
        discountAmount: '0',
        netAmount: net,
        serviceChargeAmount: '0',
        taxAmount: '0',
        lineTotal: net,
      });
      const invoice = await tx.invoice.create({
        data: {
          ...b,
          branchId: branchB.id,
          sequenceNumber: 3,
          number: 'INV-B1-000003',
          customerId: customerB.id,
          currencyCode: 'LKR',
          pricesIncludeTax: false,
          subtotal: '500',
          discountTotal: '0',
          netTotal: '500',
          serviceChargeTotal: '0',
          taxTotal: '0',
          total: '500',
          businessDate,
        },
      });
      const packageLine = await tx.invoiceItem.create({
        data: { ...line(0, 'PACKAGE', '300'), invoiceId: invoice.id },
      });
      const membershipLine = await tx.invoiceItem.create({
        data: { ...line(1, 'MEMBERSHIP', '200'), invoiceId: invoice.id },
      });
      const sessionLine = await tx.invoiceItem.create({
        data: {
          ...line(2, 'SERVICE', '0'),
          invoiceId: invoice.id,
          serviceId: serviceB.id,
          employeeId: employeeB.id,
        },
      });
      const held = await tx.customerPackage.create({
        data: {
          ...b,
          customerId: customerB.id,
          packageId: servicePackageB.id,
          branchId: branchB.id,
          name: 'B five cuts',
          price: '300',
          status: 'ACTIVE',
          purchasedOn: businessDate,
          invoiceId: invoice.id,
          invoiceItemId: packageLine.id,
        },
      });
      const heldItem = await tx.customerPackageItem.create({
        data: {
          ...b,
          customerPackageId: held.id,
          serviceId: serviceB.id,
          serviceName: 'B cut',
          quantity: 5,
          used: 1,
        },
      });
      await tx.packageUsage.create({
        data: {
          ...b,
          customerPackageId: held.id,
          customerPackageItemId: heldItem.id,
          type: 'REDEEM',
          quantity: 1,
          invoiceId: invoice.id,
          invoiceItemId: sessionLine.id,
          employeeId: employeeB.id,
          businessDate,
        },
      });
      await tx.customerMembership.create({
        data: {
          ...b,
          customerId: customerB.id,
          planId: planB.id,
          branchId: branchB.id,
          planName: 'B gold',
          price: '200',
          discountRate: '10',
          status: 'ACTIVE',
          startsOn: businessDate,
          endsOn: new Date(Date.UTC(2031, 0, 6)),
          invoiceId: invoice.id,
          invoiceItemId: membershipLine.id,
        },
      });
      await tx.loyaltyTransaction.create({
        data: {
          ...b,
          customerId: customerB.id,
          type: 'EARN',
          points: 5,
          baseAmount: '500',
          invoiceId: invoice.id,
          invoiceNumber: invoice.number,
          branchId: branchB.id,
          businessDate,
        },
      });
    });

    // Phase 6 tables: one row of each in business B only (stock received,
    // adjusted and sent to a second branch; balances checked at commit).
    const branchB2 = await owner.branch.create({ data: { ...b, name: 'B second', code: 'B2' } });
    await owner.inventorySetting.create({ data: { ...b, allowNegativeStock: false } });
    const productCategoryB = await owner.productCategory.create({ data: { ...b, name: 'B hair' } });
    const productB = await owner.product.create({
      data: {
        ...b,
        categoryId: productCategoryB.id,
        name: 'B shampoo',
        isConsumable: true,
        retailPrice: '20',
        trackBatches: true,
      },
    });
    const batchB = await owner.productBatch.create({
      data: { ...b, productId: productB.id, batchNumber: 'B-LOT-1' },
    });
    await owner.serviceRecipeItem.create({
      data: { ...b, serviceId: serviceB.id, productId: productB.id, quantity: '1' },
    });
    const supplierB = await owner.supplier.create({ data: { ...b, name: 'B supplies' } });
    const orderB = await owner.purchaseOrder.create({
      data: {
        ...b,
        branchId: branchB.id,
        supplierId: supplierB.id,
        sequenceNumber: 1,
        number: 'PO-B1-000001',
        total: '100',
      },
    });
    await owner.purchaseOrderItem.create({
      data: {
        ...b,
        purchaseOrderId: orderB.id,
        productId: productB.id,
        quantity: '10',
        unitCost: '10',
        lineTotal: '100',
      },
    });
    await owner.$transaction(async (tx) => {
      const stock = { tenantId: tenantB, branchId: branchB.id, productId: productB.id };
      const move = async (quantity: number, data: object) => {
        await tx.stockBalance.upsert({
          where: { tenantId_branchId_productId: stock },
          create: { ...stock, quantity },
          update: { quantity: { increment: quantity } },
        });
        await tx.stockMovement.create({
          data: { ...stock, batchId: batchB.id, quantity, businessDate, ...data } as never,
        });
      };
      const receipt = await tx.goodsReceipt.create({
        data: {
          ...b,
          branchId: branchB.id,
          sequenceNumber: 1,
          number: 'GRN-B1-000001',
          supplierId: supplierB.id,
          receivedOn: businessDate,
          total: '50',
        },
      });
      await tx.goodsReceiptItem.create({
        data: {
          ...b,
          goodsReceiptId: receipt.id,
          productId: productB.id,
          batchId: batchB.id,
          quantity: '5',
          unitCost: '10',
          lineTotal: '50',
        },
      });
      await move(5, { type: 'RECEIPT', goodsReceiptId: receipt.id, unitCost: '10' });
      const adjustment = await tx.stockAdjustment.create({
        data: {
          ...b,
          branchId: branchB.id,
          sequenceNumber: 1,
          number: 'ADJ-B1-000001',
          reason: 'DAMAGED',
          businessDate,
        },
      });
      await move(-1, { type: 'ADJUSTMENT', adjustmentId: adjustment.id });
      const transfer = await tx.stockTransfer.create({
        data: {
          ...b,
          fromBranchId: branchB.id,
          toBranchId: branchB2.id,
          sequenceNumber: 1,
          number: 'TRF-B1-000001',
        },
      });
      await tx.stockTransferItem.create({
        data: {
          ...b,
          transferId: transfer.id,
          productId: productB.id,
          batchId: batchB.id,
          quantity: '1',
        },
      });
      await move(-1, { type: 'TRANSFER_OUT', transferId: transfer.id });
    });

    // Phase 7 tables: one row of each in business B only (an expense with a receipt).
    const expenseCategoryB = await owner.expenseCategory.create({ data: { ...b, name: 'B rent' } });
    const expenseB = await owner.expense.create({
      data: {
        ...b,
        branchId: branchB.id,
        categoryId: expenseCategoryB.id,
        expenseDate: new Date(Date.UTC(2030, 0, 1)),
        description: 'B January rent',
        amount: '100',
      },
    });
    await owner.expenseAttachment.create({
      data: {
        ...b,
        expenseId: expenseB.id,
        storageKey: `tenants/${tenantB}/expenses/${expenseB.id}/receipt.pdf`,
        fileName: 'receipt.pdf',
        contentType: 'application/pdf',
        sizeBytes: 10,
        sha256: '0'.repeat(64),
      },
    });

    // Phase 8 tables: one row of each in business B only.
    await owner.outboxEvent.create({
      data: { ...b, type: 'appointment.booked', aggregateId: appointmentB.id, payload: {} },
    });
    await owner.notificationSetting.create({ data: { ...b } });
    await owner.notificationTemplate.create({
      data: {
        ...b,
        event: 'appointment.confirmation',
        channel: 'SMS',
        locale: 'en-LK',
        body: 'B template {{customerName}}',
      },
    });
    const segmentB = await owner.customerSegment.create({
      data: { ...b, name: 'B everyone', rules: {} },
    });
    const campaignB = await owner.campaign.create({
      data: { ...b, segmentId: segmentB.id, name: 'B offer', channel: 'SMS', body: 'B offer' },
    });
    const notificationB = await owner.notification.create({
      data: {
        ...b,
        customerId: customerB.id,
        appointmentId: appointmentB.id,
        channel: null,
        purpose: 'TRANSACTIONAL',
        event: 'appointment.confirmation',
        locale: 'en-LK',
        body: 'B message',
        status: 'SKIPPED',
        skipReason: 'NO_CONSENT',
        dedupeKey: `b:${appointmentB.id}`,
      },
    });
    await owner.notification.create({
      data: {
        ...b,
        customerId: customerB.id,
        campaignId: campaignB.id,
        channel: null,
        purpose: 'MARKETING',
        event: 'campaign',
        locale: 'en-LK',
        body: 'B campaign message',
        status: 'SKIPPED',
        skipReason: 'NO_CONSENT',
        dedupeKey: `campaign:${campaignB.id}:${customerB.id}`,
      },
    });
    await owner.messageDelivery.create({
      data: {
        ...b,
        notificationId: notificationB.id,
        kind: 'ATTEMPT',
        status: 'SKIPPED',
        provider: 'none',
      },
    });
    const staffNoticeB = await owner.staffNotification.create({
      data: {
        ...b,
        kind: 'LOW_STOCK',
        permission: 'inventory.view',
        title: 'B low stock',
        body: 'B shampoo is low',
        dedupeKey: 'b-low-stock',
      },
    });
    await owner.staffNotificationRead.create({
      data: { ...b, notificationId: staffNoticeB.id, userId: userA },
    });

    // Phase 9 tables: one row of each in business B only.
    await owner.onlineBookingSetting.create({ data: { ...b, enabled: true } });
    await owner.onlineBookingService.create({ data: { ...b, serviceId: serviceB.id } });
    const onlineBookingB = await owner.onlineBooking.create({
      data: {
        ...b,
        branchId: branchB.id,
        appointmentId: appointmentB.id,
        customerId: customerB.id,
        reference: 'BBBBBBBB',
        status: 'PENDING_PAYMENT',
        holdExpiresAt: new Date(Date.now() + 3600_000),
      },
    });
    await owner.bookingDeposit.create({
      data: {
        ...b,
        onlineBookingId: onlineBookingB.id,
        branchId: branchB.id,
        customerId: customerB.id,
        amount: '500',
        currencyCode: 'LKR',
        provider: 'test',
      },
    });
    await owner.waitlistEntry.create({
      data: {
        ...b,
        branchId: branchB.id,
        customerId: customerB.id,
        serviceId: serviceB.id,
        date: new Date('2030-01-01T00:00:00Z'),
      },
    });

    const moduleRef = await Test.createTestingModule({
      imports: [AppConfigModule, DatabaseModule],
    }).compile();
    const nest = moduleRef.createNestApplication({ logger: ['error'], rawBody: true });
    await nest.init(); // runs the RLS role check in enforce mode
    app = nest.get(PrismaService);
    closeApp = () => nest.close();
  });

  afterAll(async () => {
    await closeApp?.();
    if (!owner) return;
    // audit_logs rows stay: the table is append-only even for the owner role.
    await owner.authSession.deleteMany({ where: { userId: userA } });
    const both = { where: { tenantId: { in: [tenantA, tenantB] } } };
    // Phase 9 rows, children first.
    await owner.waitlistEntry.deleteMany(both);
    await owner.bookingDeposit.deleteMany(both);
    await owner.onlineBooking.deleteMany(both);
    await owner.onlineBookingService.deleteMany(both);
    await owner.onlineBookingSetting.deleteMany(both);
    // Phase 8 rows, children first. Append-only rows (deliveries, notices)
    // refuse DELETE only to the app role; the owner may clean up.
    await owner.staffNotificationRead.deleteMany(both);
    await owner.staffNotification.deleteMany(both);
    await owner.messageDelivery.deleteMany(both);
    await owner.notification.deleteMany(both);
    await owner.campaign.deleteMany(both);
    await owner.customerSegment.deleteMany(both);
    await owner.notificationTemplate.deleteMany(both);
    await owner.notificationSetting.deleteMany(both);
    await owner.outboxEvent.deleteMany(both);
    // Phase 7 rows, children first.
    await owner.expenseAttachment.deleteMany(both);
    await owner.expense.deleteMany(both);
    await owner.expenseCategory.deleteMany(both);
    // Phase 6 rows, children first (the purchase order is still a draft).
    await owner.stockMovement.deleteMany(both);
    await owner.stockBalance.deleteMany(both);
    await owner.goodsReceiptItem.deleteMany(both);
    await owner.goodsReceipt.deleteMany(both);
    await owner.purchaseOrderItem.deleteMany(both);
    await owner.purchaseOrder.deleteMany(both);
    await owner.stockTransferItem.deleteMany(both);
    await owner.stockTransfer.deleteMany(both);
    await owner.stockAdjustment.deleteMany(both);
    await owner.serviceRecipeItem.deleteMany(both);
    await owner.productBatch.deleteMany(both);
    await owner.product.deleteMany(both);
    await owner.productCategory.deleteMany(both);
    await owner.supplier.deleteMany(both);
    await owner.inventorySetting.deleteMany(both);
    // Phase 5 rows, children first.
    await owner.loyaltyTransaction.deleteMany(both);
    await owner.loyaltyProgram.deleteMany(both);
    await owner.packageUsage.deleteMany(both);
    await owner.customerPackageItem.deleteMany(both);
    await owner.customerPackage.deleteMany(both);
    await owner.customerMembership.deleteMany(both);
    await owner.packageService.deleteMany(both);
    await owner.servicePackage.deleteMany(both);
    await owner.membershipPlan.deleteMany(both);
    // Phase 4 rows, children first (a draft run takes its payrolls with it).
    await owner.payrollPeriod.deleteMany(both);
    await owner.commission.deleteMany(both);
    await owner.employeeAdvance.deleteMany(both);
    await owner.payrollContributionRule.deleteMany(both);
    await owner.salaryStructure.deleteMany(both);
    await owner.commissionRule.deleteMany(both);
    // Phase 3 rows, children first.
    await owner.idempotencyKey.deleteMany(both);
    await owner.giftVoucherTransaction.deleteMany(both);
    await owner.payment.deleteMany(both);
    await owner.creditNoteItem.deleteMany(both);
    await owner.creditNote.deleteMany(both);
    await owner.giftVoucher.deleteMany(both);
    await owner.invoiceTax.deleteMany(both);
    await owner.invoiceTip.deleteMany(both);
    await owner.invoiceItem.deleteMany(both);
    await owner.invoice.deleteMany(both);
    await owner.cashDrawerMovement.deleteMany(both);
    await owner.cashDrawerSession.deleteMany(both);
    await owner.paymentMethod.deleteMany(both);
    await owner.taxRate.deleteMany(both);
    await owner.documentSequence.deleteMany(both);
    // Phase 2 rows, children first.
    await owner.appointmentStatusHistory.deleteMany(both);
    await owner.appointmentLine.deleteMany(both);
    await owner.appointment.deleteMany(both);
    await owner.employeeAttendance.deleteMany(both);
    await owner.employeeLeave.deleteMany(both);
    await owner.employeeShift.deleteMany(both);
    await owner.employeeService.deleteMany(both);
    await owner.employee.deleteMany(both);
    await owner.serviceResource.deleteMany(both);
    await owner.serviceAddon.deleteMany(both);
    await owner.serviceBranchPrice.deleteMany(both);
    await owner.service.deleteMany(both);
    await owner.serviceCategory.deleteMany(both);
    await owner.resource.deleteMany(both);
    await owner.customerNote.deleteMany(both);
    await owner.customer.deleteMany(both);
    await owner.branchClosure.deleteMany(both);
    await owner.branchBusinessHours.deleteMany(both);
    await owner.branchSetting.deleteMany({ where: { tenantId: { in: [tenantA, tenantB] } } });
    await owner.businessSetting.deleteMany({ where: { tenantId: { in: [tenantA, tenantB] } } });
    await owner.tenantMembership.deleteMany({ where: { tenantId: { in: [tenantA, tenantB] } } });
    await owner.user.deleteMany({ where: { id: userA } });
    await owner.branch.deleteMany({ where: { tenantId: { in: [tenantA, tenantB] } } });
    await owner.tenant.deleteMany({ where: { id: { in: [tenantA, tenantB] } } });
    await owner.$disconnect();
  });

  it('sees no tenant data without a tenant context (fail closed)', async () => {
    expect(await app.branch.count()).toBe(0);
    expect(await app.tenant.count()).toBe(0);
    expect(await app.user.count()).toBe(0);
  });

  it('sees only the current tenant inside withTenant()', async () => {
    const result = await app.withTenant(tenantA, async (tx) => ({
      branches: await tx.branch.findMany({ select: { tenantId: true } }),
      tenants: await tx.tenant.findMany({ select: { id: true } }),
      users: await tx.user.findMany({ select: { id: true } }),
    }));
    expect(result.branches.map((b) => b.tenantId)).toEqual([tenantA]);
    expect(result.tenants.map((t) => t.id)).toEqual([tenantA]);
    expect(result.users.map((u) => u.id)).toEqual([userA]);
  });

  it('cannot write rows into another tenant', async () => {
    await expect(
      app.withTenant(tenantA, (tx) =>
        tx.branch.create({ data: { tenantId: tenantB, name: 'sneaky', code: 'X1' } }),
      ),
    ).rejects.toThrow();
    expect(await owner.branch.count({ where: { code: 'X1' } })).toBe(0);
  });

  it('cannot update or delete another tenant’s rows', async () => {
    const touched = await app.withTenant(tenantA, async (tx) => ({
      updated: (await tx.branch.updateMany({ where: { tenantId: tenantB }, data: { name: 'x' } }))
        .count,
      deleted: (await tx.branch.deleteMany({ where: { tenantId: tenantB } })).count,
    }));
    expect(touched).toEqual({ updated: 0, deleted: 0 });
  });

  it('does not leak the tenant setting past the transaction', async () => {
    await app.withTenant(tenantA, (tx) => tx.branch.count());
    expect(await app.branch.count()).toBe(0);
  });

  it('composite foreign keys reject cross-tenant links even for the owner role', async () => {
    const branchB = await owner.branch.findFirstOrThrow({ where: { tenantId: tenantB } });
    await expect(
      owner.membershipBranch.create({
        data: { tenantId: tenantA, userId: userA, branchId: branchB.id },
      }),
    ).rejects.toThrow();
  });

  describe('Phase 1 tables', () => {
    it('scopes business and branch settings to the current tenant', async () => {
      const seen = await app.withTenant(tenantA, async (tx) => ({
        business: await tx.businessSetting.findMany({ select: { tenantId: true } }),
        branch: await tx.branchSetting.count(),
        updated: (
          await tx.businessSetting.updateMany({
            where: { tenantId: tenantB },
            data: { invoicePrefix: 'HACK' },
          })
        ).count,
      }));
      expect(seen).toEqual({ business: [{ tenantId: tenantA }], branch: 0, updated: 0 });
      expect(
        (await owner.businessSetting.findUniqueOrThrow({ where: { tenantId: tenantB } }))
          .invoicePrefix,
      ).toBe('BBB');
    });

    it('shows only the tenant’s own audit entries (never platform events)', async () => {
      const tenants = await app.withTenant(tenantA, (tx) =>
        tx.auditLog.findMany({ where: { entityType: 'test' }, select: { tenantId: true } }),
      );
      expect(new Set(tenants.map((r) => r.tenantId))).toEqual(new Set([tenantA]));
      expect(await app.auditLog.count()).toBe(0);
    });

    it('appends audit entries only for the current tenant, and never changes them', async () => {
      await expect(
        app.withTenant(tenantA, (tx) =>
          tx.auditLog.create({
            data: { tenantId: tenantB, action: 'test.forged', entityType: 'test' },
          }),
        ),
      ).rejects.toThrow();
      await expect(
        app.withTenant(tenantA, (tx) =>
          tx.auditLog.create({
            data: { tenantId: null, action: 'test.forged', entityType: 'test' },
          }),
        ),
      ).rejects.toThrow();
      await expect(
        app.withTenant(tenantA, (tx) =>
          tx.auditLog.updateMany({
            where: { tenantId: tenantA },
            data: { action: 'test.changed' },
          }),
        ),
      ).rejects.toThrow();
      await expect(
        app.withTenant(tenantA, (tx) => tx.auditLog.deleteMany({ where: { tenantId: tenantA } })),
      ).rejects.toThrow();
    });

    it('keeps sessions and emailed tokens out of reach of the app role', async () => {
      await expect(app.authSession.count()).rejects.toThrow();
      await expect(app.withTenant(tenantA, (tx) => tx.authSession.count())).rejects.toThrow();
      await expect(app.withTenant(tenantA, (tx) => tx.verificationToken.count())).rejects.toThrow();
    });
  });

  describe('Phase 2 tables', () => {
    const PHASE_2 = [
      'branchBusinessHours',
      'branchClosure',
      'customer',
      'customerNote',
      'resource',
      'serviceCategory',
      'service',
      'serviceBranchPrice',
      'serviceAddon',
      'serviceResource',
      'employee',
      'employeeService',
      'employeeShift',
      'employeeLeave',
      'employeeAttendance',
      'appointment',
      'appointmentLine',
      'appointmentStatusHistory',
    ] as const;
    type Delegate = {
      count(args?: object): Promise<number>;
      updateMany(args: object): Promise<{ count: number }>;
    };
    const delegate = (client: object, model: string) =>
      (client as Record<string, Delegate>)[model]!;

    it.each(PHASE_2)('%s: business B rows exist but are invisible to A', async (model) => {
      expect(await delegate(owner, model).count({ where: { tenantId: tenantB } })).toBeGreaterThan(
        0,
      );
      expect(await app.withTenant(tenantA, (tx) => delegate(tx, model).count())).toBe(0);
      expect(
        await delegate(app, model)
          .count()
          .catch(() => 0),
      ).toBe(0);
    });

    it('cannot change B rows from A', async () => {
      const touched = await app.withTenant(tenantA, async (tx) => ({
        customers: (await tx.customer.updateMany({ data: { fullName: 'x' } })).count,
        services: (await tx.service.updateMany({ data: { name: 'x' } })).count,
        appointments: (await tx.appointment.updateMany({ data: { notes: 'x' } })).count,
        lines: (await tx.appointmentLine.deleteMany({})).count,
      }));
      expect(touched).toEqual({ customers: 0, services: 0, appointments: 0, lines: 0 });
    });

    it('cannot create rows in B, nor link A rows to B rows', async () => {
      await expect(
        app.withTenant(tenantA, (tx) =>
          tx.customer.create({ data: { tenantId: tenantB, fullName: 'sneaky' } }),
        ),
      ).rejects.toThrow();
      const customerB = await owner.customer.findFirstOrThrow({ where: { tenantId: tenantB } });
      await expect(
        app.withTenant(tenantA, (tx) =>
          tx.customerNote.create({
            data: { tenantId: tenantA, customerId: customerB.id, body: 'cross-tenant' },
          }),
        ),
      ).rejects.toThrow();
    });

    it('keeps appointment status history append-only', async () => {
      await expect(
        owner.appointmentStatusHistory.updateMany({
          where: { tenantId: tenantB },
          data: { reason: 'rewritten' },
        }),
      ).rejects.toThrow();
    });
  });

  describe('Phase 3 tables', () => {
    const PHASE_3 = [
      'documentSequence',
      'taxRate',
      'paymentMethod',
      'idempotencyKey',
      'invoice',
      'invoiceItem',
      'invoiceTax',
      'invoiceTip',
      'payment',
      'creditNote',
      'creditNoteItem',
      'giftVoucher',
      'giftVoucherTransaction',
      'cashDrawerSession',
      'cashDrawerMovement',
    ] as const;
    type Delegate = { count(args?: object): Promise<number> };
    const delegate = (client: object, model: string) =>
      (client as Record<string, Delegate>)[model]!;

    it.each(PHASE_3)('%s: business B rows exist but are invisible to A', async (model) => {
      expect(await delegate(owner, model).count({ where: { tenantId: tenantB } })).toBeGreaterThan(
        0,
      );
      expect(await app.withTenant(tenantA, (tx) => delegate(tx, model).count())).toBe(0);
      expect(
        await delegate(app, model)
          .count()
          .catch(() => 0),
      ).toBe(0);
    });

    it('cannot change B rows from A', async () => {
      const touched = await app.withTenant(tenantA, async (tx) => ({
        invoices: (await tx.invoice.updateMany({ data: { status: 'VOID' } })).count,
        vouchers: (await tx.giftVoucher.updateMany({ data: { balance: 0 } })).count,
        drawers: (await tx.cashDrawerSession.updateMany({ data: { closeNote: 'x' } })).count,
        rates: (await tx.taxRate.updateMany({ data: { rate: '0' } })).count,
      }));
      expect(touched).toEqual({ invoices: 0, vouchers: 0, drawers: 0, rates: 0 });
    });

    it('never lets the app role delete or rewrite financial rows', async () => {
      await expect(app.withTenant(tenantB, (tx) => tx.invoice.deleteMany({}))).rejects.toThrow();
      await expect(app.withTenant(tenantB, (tx) => tx.payment.deleteMany({}))).rejects.toThrow();
      await expect(
        app.withTenant(tenantB, (tx) => tx.invoiceItem.updateMany({ data: { description: 'x' } })),
      ).rejects.toThrow();
      await expect(
        app.withTenant(tenantB, (tx) => tx.creditNote.updateMany({ data: { reason: 'x' } })),
      ).rejects.toThrow();
    });

    it('keeps invoice lines, payments and ledgers append-only even for the owner role', async () => {
      for (const update of [
        owner.invoiceItem.updateMany({ where: { tenantId: tenantB }, data: { unitPrice: '1' } }),
        owner.payment.updateMany({ where: { tenantId: tenantB }, data: { amount: '1' } }),
        owner.giftVoucherTransaction.updateMany({
          where: { tenantId: tenantB },
          data: { amount: '1' },
        }),
        owner.invoice.updateMany({ where: { tenantId: tenantB }, data: { total: '1' } }),
      ]) {
        await expect(update).rejects.toThrow();
      }
    });

    it('rejects an invoice whose totals do not match its lines', async () => {
      const branchB = await owner.branch.findFirstOrThrow({ where: { tenantId: tenantB } });
      await expect(
        owner.$transaction(async (tx) => {
          const invoice = await tx.invoice.create({
            data: {
              tenantId: tenantB,
              branchId: branchB.id,
              sequenceNumber: 2,
              number: 'INV-B1-000002',
              currencyCode: 'LKR',
              pricesIncludeTax: false,
              subtotal: '100',
              discountTotal: '0',
              netTotal: '100',
              serviceChargeTotal: '0',
              taxTotal: '0',
              total: '100',
              businessDate: new Date(Date.UTC(2030, 0, 7)),
            },
          });
          await tx.invoiceItem.create({
            data: {
              tenantId: tenantB,
              invoiceId: invoice.id,
              sortOrder: 0,
              type: 'CUSTOM',
              description: 'Wrong',
              quantity: '1',
              unitPrice: '90',
              discountAmount: '0',
              netAmount: '90',
              serviceChargeAmount: '0',
              taxAmount: '0',
              lineTotal: '90',
            },
          });
        }),
      ).rejects.toThrow();
      expect(await owner.invoice.count({ where: { number: 'INV-B1-000002' } })).toBe(0);
    });
  });

  describe('Phase 4 tables', () => {
    const PHASE_4 = [
      'commissionRule',
      'commissionRuleTier',
      'commission',
      'salaryStructure',
      'salaryStructureItem',
      'payrollContributionRule',
      'employeeAdvance',
      'payrollPeriod',
      'payroll',
      'payrollItem',
    ] as const;
    type Delegate = { count(args?: object): Promise<number> };
    const delegate = (client: object, model: string) =>
      (client as Record<string, Delegate>)[model]!;

    it.each(PHASE_4)('%s: business B rows exist but are invisible to A', async (model) => {
      expect(await delegate(owner, model).count({ where: { tenantId: tenantB } })).toBeGreaterThan(
        0,
      );
      expect(await app.withTenant(tenantA, (tx) => delegate(tx, model).count())).toBe(0);
      expect(
        await delegate(app, model)
          .count()
          .catch(() => 0),
      ).toBe(0);
    });

    it('cannot change B rows from A', async () => {
      const touched = await app.withTenant(tenantA, async (tx) => ({
        rules: (await tx.commissionRule.updateMany({ data: { isActive: false } })).count,
        structures: (await tx.salaryStructure.updateMany({ data: { basicSalary: '1' } })).count,
        advances: (await tx.employeeAdvance.updateMany({ data: { reason: 'x' } })).count,
        runs: (await tx.payrollPeriod.deleteMany({})).count,
      }));
      expect(touched).toEqual({ rules: 0, structures: 0, advances: 0, runs: 0 });
    });

    it('keeps the commission ledger append-only (only the payout mark is set, once)', async () => {
      await expect(app.withTenant(tenantB, (tx) => tx.commission.deleteMany({}))).rejects.toThrow();
      await expect(
        owner.commission.updateMany({ where: { tenantId: tenantB }, data: { amount: '99' } }),
      ).rejects.toThrow();
    });

    it('rejects a payroll whose totals do not match its lines', async () => {
      const payroll = await owner.payroll.findFirstOrThrow({ where: { tenantId: tenantB } });
      await expect(
        owner.payroll.update({ where: { id: payroll.id }, data: { grossPay: '2000' } }),
      ).rejects.toThrow();
    });
  });

  describe('Phase 5 tables', () => {
    const PHASE_5 = [
      'servicePackage',
      'packageService',
      'customerPackage',
      'customerPackageItem',
      'packageUsage',
      'membershipPlan',
      'customerMembership',
      'loyaltyProgram',
      'loyaltyTransaction',
    ] as const;
    type Delegate = { count(args?: object): Promise<number> };
    const delegate = (client: object, model: string) =>
      (client as Record<string, Delegate>)[model]!;

    it.each(PHASE_5)('%s: business B rows exist but are invisible to A', async (model) => {
      expect(await delegate(owner, model).count({ where: { tenantId: tenantB } })).toBeGreaterThan(
        0,
      );
      expect(await app.withTenant(tenantA, (tx) => delegate(tx, model).count())).toBe(0);
      expect(
        await delegate(app, model)
          .count()
          .catch(() => 0),
      ).toBe(0);
    });

    it('cannot change B rows from A', async () => {
      const touched = await app.withTenant(tenantA, async (tx) => ({
        packages: (await tx.servicePackage.updateMany({ data: { isActive: false } })).count,
        held: (await tx.customerPackageItem.updateMany({ data: { used: 0 } })).count,
        plans: (await tx.membershipPlan.updateMany({ data: { discountRate: '100' } })).count,
        programs: (await tx.loyaltyProgram.updateMany({ data: { pointValue: '100' } })).count,
      }));
      expect(touched).toEqual({ packages: 0, held: 0, plans: 0, programs: 0 });
    });

    it('cannot create rows in B, nor link A rows to B rows', async () => {
      const customerB = await owner.customer.findFirstOrThrow({ where: { tenantId: tenantB } });
      await expect(
        app.withTenant(tenantA, (tx) =>
          tx.loyaltyTransaction.create({
            data: {
              tenantId: tenantB,
              customerId: customerB.id,
              type: 'ADJUST',
              points: 1000,
              reason: 'x',
              businessDate: new Date(Date.UTC(2030, 0, 7)),
            },
          }),
        ),
      ).rejects.toThrow();
      await expect(
        app.withTenant(tenantA, (tx) =>
          tx.loyaltyTransaction.create({
            data: {
              tenantId: tenantA,
              customerId: customerB.id,
              type: 'ADJUST',
              points: 1000,
              reason: 'x',
              businessDate: new Date(Date.UTC(2030, 0, 7)),
            },
          }),
        ),
      ).rejects.toThrow();
    });

    it('keeps session and points ledgers append-only, even for the owner role', async () => {
      await expect(
        app.withTenant(tenantB, (tx) => tx.packageUsage.deleteMany({})),
      ).rejects.toThrow();
      await expect(
        app.withTenant(tenantB, (tx) => tx.loyaltyTransaction.deleteMany({})),
      ).rejects.toThrow();
      await expect(
        owner.packageUsage.updateMany({ where: { tenantId: tenantB }, data: { quantity: 2 } }),
      ).rejects.toThrow();
      await expect(
        owner.loyaltyTransaction.updateMany({ where: { tenantId: tenantB }, data: { points: 99 } }),
      ).rejects.toThrow();
    });

    it('keeps sessions used equal to the usage ledger, and a sold package as sold', async () => {
      const item = await owner.customerPackageItem.findFirstOrThrow({
        where: { tenantId: tenantB },
      });
      await expect(
        owner.customerPackageItem.update({ where: { id: item.id }, data: { used: 0 } }),
      ).rejects.toThrow();
      await expect(
        owner.customerPackageItem.update({ where: { id: item.id }, data: { quantity: 50 } }),
      ).rejects.toThrow();
      const held = await owner.customerPackage.findFirstOrThrow({ where: { tenantId: tenantB } });
      await expect(
        owner.customerPackage.update({ where: { id: held.id }, data: { price: '1' } }),
      ).rejects.toThrow();
      await expect(
        owner.customerPackage.update({ where: { id: held.id }, data: { status: 'PENDING' } }),
      ).rejects.toThrow();
      expect(
        (await owner.customerPackageItem.findUniqueOrThrow({ where: { id: item.id } })).used,
      ).toBe(1);
    });

    it('keeps the points balance equal to the ledger and never lets a redemption overdraw it', async () => {
      const earned = await owner.loyaltyTransaction.findFirstOrThrow({
        where: { tenantId: tenantB, type: 'EARN' },
      });
      expect(earned.balanceAfter).toBe(5);
      const payment = await owner.payment.findFirstOrThrow({
        where: { tenantId: tenantB, kind: 'PAYMENT' },
      });
      await expect(
        owner.loyaltyTransaction.create({
          data: {
            tenantId: tenantB,
            customerId: earned.customerId,
            type: 'REDEEM',
            points: -6,
            paymentId: payment.id,
            businessDate: new Date(Date.UTC(2030, 0, 7)),
          },
        }),
      ).rejects.toThrow();
    });
  });

  describe('Phase 6 tables', () => {
    const PHASE_6 = [
      'productCategory',
      'product',
      'productBatch',
      'inventorySetting',
      'serviceRecipeItem',
      'stockBalance',
      'stockMovement',
      'supplier',
      'purchaseOrder',
      'purchaseOrderItem',
      'goodsReceipt',
      'goodsReceiptItem',
      'stockAdjustment',
      'stockTransfer',
      'stockTransferItem',
    ] as const;
    type Delegate = { count(args?: object): Promise<number> };
    const delegate = (client: object, model: string) =>
      (client as Record<string, Delegate>)[model]!;

    it.each(PHASE_6)('%s: business B rows exist but are invisible to A', async (model) => {
      expect(await delegate(owner, model).count({ where: { tenantId: tenantB } })).toBeGreaterThan(
        0,
      );
      expect(await app.withTenant(tenantA, (tx) => delegate(tx, model).count())).toBe(0);
      expect(
        await delegate(app, model)
          .count()
          .catch(() => 0),
      ).toBe(0);
    });

    it('cannot change B rows from A', async () => {
      const touched = await app.withTenant(tenantA, async (tx) => ({
        products: (await tx.product.updateMany({ data: { isActive: false } })).count,
        suppliers: (await tx.supplier.updateMany({ data: { isActive: false } })).count,
        balances: (await tx.stockBalance.updateMany({ data: { reorderLevel: '1' } })).count,
        settings: (await tx.inventorySetting.updateMany({ data: { allowNegativeStock: true } }))
          .count,
      }));
      expect(touched).toEqual({ products: 0, suppliers: 0, balances: 0, settings: 0 });
    });

    it('cannot create rows in B, nor link A rows to B rows', async () => {
      const productB = await owner.product.findFirstOrThrow({ where: { tenantId: tenantB } });
      await expect(
        app.withTenant(tenantA, (tx) =>
          tx.productCategory.create({ data: { tenantId: tenantB, name: 'Sneaky' } }),
        ),
      ).rejects.toThrow();
      const serviceA = await app.withTenant(tenantA, (tx) =>
        tx.service.create({
          data: { tenantId: tenantA, name: 'A cut', durationMinutes: 30, price: '10' },
        }),
      );
      await expect(
        app.withTenant(tenantA, (tx) =>
          tx.serviceRecipeItem.create({
            data: {
              tenantId: tenantA,
              serviceId: serviceA.id,
              productId: productB.id,
              quantity: '1',
            },
          }),
        ),
      ).rejects.toThrow();
    });

    it('keeps the stock ledger append-only and every balance equal to its movements', async () => {
      await expect(
        app.withTenant(tenantB, (tx) => tx.stockMovement.deleteMany({})),
      ).rejects.toThrow();
      await expect(
        owner.stockMovement.updateMany({ where: { tenantId: tenantB }, data: { quantity: 9 } }),
      ).rejects.toThrow();
      await expect(
        owner.stockBalance.updateMany({
          where: { tenantId: tenantB },
          data: { quantity: { increment: 1 } },
        }),
      ).rejects.toThrow();
      const balance = await owner.stockBalance.findFirstOrThrow({ where: { tenantId: tenantB } });
      expect(balance.quantity.toString()).toBe('3');
      const last = await owner.stockMovement.findFirstOrThrow({
        where: { tenantId: tenantB },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
      expect(last.balanceAfter.toString()).toBe('3');
    });

    it('refuses a stock-out below zero unless the business allows negative stock', async () => {
      const balance = await owner.stockBalance.findFirstOrThrow({ where: { tenantId: tenantB } });
      const adjustment = await owner.stockAdjustment.findFirstOrThrow({
        where: { tenantId: tenantB },
      });
      await expect(
        owner.$transaction(async (tx) => {
          await tx.stockBalance.update({
            where: {
              tenantId_branchId_productId: {
                tenantId: tenantB,
                branchId: balance.branchId,
                productId: balance.productId,
              },
            },
            data: { quantity: { decrement: 10 } },
          });
          await tx.stockMovement.create({
            data: {
              tenantId: tenantB,
              branchId: balance.branchId,
              productId: balance.productId,
              type: 'ADJUSTMENT',
              quantity: -10,
              adjustmentId: adjustment.id,
              businessDate: new Date(Date.UTC(2030, 0, 7)),
            },
          });
        }),
      ).rejects.toThrow();
    });

    it('keeps a placed purchase order’s lines and a transfer’s contents fixed', async () => {
      const transfer = await owner.stockTransfer.findFirstOrThrow({ where: { tenantId: tenantB } });
      await expect(
        owner.stockTransfer.update({ where: { id: transfer.id }, data: { notes: 'changed' } }),
      ).rejects.toThrow();
      await expect(
        owner.stockTransferItem.updateMany({
          where: { tenantId: tenantB },
          data: { quantity: 5 },
        }),
      ).rejects.toThrow();
      const order = await owner.purchaseOrder.findFirstOrThrow({ where: { tenantId: tenantB } });
      await expect(
        owner.purchaseOrder.update({ where: { id: order.id }, data: { status: 'RECEIVED' } }),
      ).rejects.toThrow();
    });
  });

  describe('Phase 7 tables', () => {
    const PHASE_7 = ['expenseCategory', 'expense', 'expenseAttachment'] as const;
    type Delegate = { count(args?: object): Promise<number> };
    const delegate = (client: object, model: string) =>
      (client as Record<string, Delegate>)[model]!;

    it.each(PHASE_7)('%s: business B rows exist but are invisible to A', async (model) => {
      expect(await delegate(owner, model).count({ where: { tenantId: tenantB } })).toBeGreaterThan(
        0,
      );
      expect(await app.withTenant(tenantA, (tx) => delegate(tx, model).count())).toBe(0);
      expect(
        await delegate(app, model)
          .count()
          .catch(() => 0),
      ).toBe(0);
    });

    it('cannot change or delete B rows from A', async () => {
      const touched = await app.withTenant(tenantA, async (tx) => ({
        categories: (await tx.expenseCategory.updateMany({ data: { isActive: false } })).count,
        expenses: (await tx.expense.updateMany({ data: { description: 'Hijacked' } })).count,
        attachments: (await tx.expenseAttachment.deleteMany({})).count,
      }));
      expect(touched).toEqual({ categories: 0, expenses: 0, attachments: 0 });
    });

    it('cannot create rows in B, nor file an A expense under a B category', async () => {
      const categoryB = await owner.expenseCategory.findFirstOrThrow({
        where: { tenantId: tenantB },
      });
      await expect(
        app.withTenant(tenantA, (tx) =>
          tx.expenseCategory.create({ data: { tenantId: tenantB, name: 'Sneaky' } }),
        ),
      ).rejects.toThrow();
      const branchA = await owner.branch.findFirstOrThrow({ where: { tenantId: tenantA } });
      await expect(
        app.withTenant(tenantA, (tx) =>
          tx.expense.create({
            data: {
              tenantId: tenantA,
              branchId: branchA.id,
              categoryId: categoryB.id,
              expenseDate: new Date(Date.UTC(2030, 0, 1)),
              description: 'Cross-tenant',
              amount: '1',
            },
          }),
        ),
      ).rejects.toThrow();
    });

    it('keeps receipts append-only and amounts positive', async () => {
      await expect(
        owner.expenseAttachment.updateMany({
          where: { tenantId: tenantB },
          data: { fileName: 'other.pdf' },
        }),
      ).rejects.toThrow();
      const expense = await owner.expense.findFirstOrThrow({ where: { tenantId: tenantB } });
      await expect(
        owner.expense.update({ where: { id: expense.id }, data: { amount: '0' } }),
      ).rejects.toThrow();
    });
  });

  describe('Phase 8 tables', () => {
    const PHASE_8 = [
      'outboxEvent',
      'notificationSetting',
      'notificationTemplate',
      'notification',
      'messageDelivery',
      'staffNotification',
      'staffNotificationRead',
      'customerSegment',
      'campaign',
    ] as const;
    type Delegate = { count(args?: object): Promise<number> };
    const delegate = (client: object, model: string) =>
      (client as Record<string, Delegate>)[model]!;

    it.each(PHASE_8)('%s: business B rows exist but are invisible to A', async (model) => {
      expect(await delegate(owner, model).count({ where: { tenantId: tenantB } })).toBeGreaterThan(
        0,
      );
      expect(await app.withTenant(tenantA, (tx) => delegate(tx, model).count())).toBe(0);
      expect(
        await delegate(app, model)
          .count()
          .catch(() => 0),
      ).toBe(0);
    });

    it('cannot change B rows from A', async () => {
      const touched = await app.withTenant(tenantA, async (tx) => ({
        settings: (await tx.notificationSetting.updateMany({ data: { reminders: false } })).count,
        templates: (await tx.notificationTemplate.deleteMany({})).count,
        notifications: (await tx.notification.updateMany({ data: { status: 'CANCELLED' } })).count,
        segments: (await tx.customerSegment.updateMany({ data: { name: 'Hijacked' } })).count,
        campaigns: (await tx.campaign.updateMany({ data: { name: 'Hijacked' } })).count,
      }));
      expect(touched).toEqual({
        settings: 0,
        templates: 0,
        notifications: 0,
        segments: 0,
        campaigns: 0,
      });
    });

    it('cannot create rows in B, nor aim an A campaign at a B segment', async () => {
      const segmentB = await owner.customerSegment.findFirstOrThrow({
        where: { tenantId: tenantB },
      });
      await expect(
        app.withTenant(tenantA, (tx) =>
          tx.customerSegment.create({ data: { tenantId: tenantB, name: 'Sneaky', rules: {} } }),
        ),
      ).rejects.toThrow();
      await expect(
        app.withTenant(tenantA, (tx) =>
          tx.campaign.create({
            data: {
              tenantId: tenantA,
              segmentId: segmentB.id,
              name: 'Cross-tenant',
              channel: 'SMS',
              body: 'x',
            },
          }),
        ),
      ).rejects.toThrow();
    });

    it('never sends without consent, and keeps a skipped message final, even for the owner role', async () => {
      const message = await owner.notification.findFirstOrThrow({
        where: { tenantId: tenantB, status: 'SKIPPED', campaignId: null },
      });
      await expect(
        owner.notification.update({ where: { id: message.id }, data: { status: 'PENDING' } }),
      ).rejects.toThrow();
      await expect(
        owner.notification.update({ where: { id: message.id }, data: { body: 'Rewritten' } }),
      ).rejects.toThrow();
      await expect(
        owner.messageDelivery.updateMany({
          where: { tenantId: tenantB },
          data: { error: 'rewritten' },
        }),
      ).rejects.toThrow();
    });

    it('keeps relayed outbox events out of reach of the app role', async () => {
      await expect(
        app.withTenant(tenantB, (tx) => tx.outboxEvent.updateMany({ data: { attempts: 9 } })),
      ).rejects.toThrow();
      await expect(
        app.withTenant(tenantB, (tx) => tx.outboxEvent.deleteMany({})),
      ).rejects.toThrow();
    });
  });
  describe('Phase 9 tables', () => {
    const PHASE_9 = [
      'onlineBookingSetting',
      'onlineBookingService',
      'onlineBooking',
      'bookingDeposit',
      'waitlistEntry',
    ] as const;
    type Delegate = { count(args?: object): Promise<number> };
    const delegate = (client: object, model: string) =>
      (client as Record<string, Delegate>)[model]!;

    it.each(PHASE_9)('%s: business B rows exist but are invisible to A', async (model) => {
      expect(await delegate(owner, model).count({ where: { tenantId: tenantB } })).toBeGreaterThan(
        0,
      );
      expect(await app.withTenant(tenantA, (tx) => delegate(tx, model).count())).toBe(0);
      expect(
        await delegate(app, model)
          .count()
          .catch(() => 0),
      ).toBe(0);
    });

    it('cannot change B rows from A', async () => {
      const touched = await app.withTenant(tenantA, async (tx) => ({
        settings: (await tx.onlineBookingSetting.updateMany({ data: { enabled: false } })).count,
        services: (await tx.onlineBookingService.deleteMany({})).count,
        bookings: (await tx.onlineBooking.updateMany({ data: { status: 'EXPIRED' } })).count,
        deposits: (await tx.bookingDeposit.updateMany({ data: { status: 'EXPIRED' } })).count,
        waitlist: (await tx.waitlistEntry.updateMany({ data: { status: 'CANCELLED' } })).count,
      }));
      expect(touched).toEqual({ settings: 0, services: 0, bookings: 0, deposits: 0, waitlist: 0 });
    });

    it('never deletes bookings, deposits or waitlist entries, and guards deposit states', async () => {
      await expect(
        app.withTenant(tenantB, (tx) => tx.onlineBooking.deleteMany({})),
      ).rejects.toThrow();
      await expect(
        app.withTenant(tenantB, (tx) => tx.bookingDeposit.deleteMany({})),
      ).rejects.toThrow();
      await expect(
        app.withTenant(tenantB, (tx) => tx.waitlistEntry.deleteMany({})),
      ).rejects.toThrow();
      // PENDING → REFUNDED skips payment; the amount never changes (owner role too).
      const deposit = await owner.bookingDeposit.findFirstOrThrow({ where: { tenantId: tenantB } });
      await expect(
        owner.bookingDeposit.update({
          where: { id: deposit.id },
          data: { status: 'REFUNDED', refundedAt: new Date(), refundedAmount: '1' },
        }),
      ).rejects.toThrow();
      await expect(
        owner.bookingDeposit.update({ where: { id: deposit.id }, data: { amount: '1' } }),
      ).rejects.toThrow();
    });
  });
});
