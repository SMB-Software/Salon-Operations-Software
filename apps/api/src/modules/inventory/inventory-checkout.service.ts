import { Injectable, type OnModuleInit } from '@nestjs/common';
import { fromMilli, multiplyQuantity, toMilli } from '@salon/shared';
import type { TenantTransaction } from '../../database/prisma.service.js';
import { RequestContext } from '../../common/context/request-context.js';
import { InvoicesService } from '../sales/invoices.service.js';
import type {
  CreditedInvoice,
  InvoiceCorrection,
  InvoiceSettlementParticipant,
} from '../sales/sales.participants.js';
import {
  type InventoryCheckoutPort,
  type Quote,
  SalesPorts,
  type StockLine,
} from '../sales/sales.ports.js';
import { qty } from './inventory.mapper.js';
import { ProductsService } from './products.service.js';
import { RecipesService } from './recipes.service.js';
import { StockLedgerService } from './stock-ledger.service.js';

type Tx = TenantTransaction;

/**
 * Inventory at the till (ADR-019). A sale takes its retail products (SALE)
 * and what its services' recipes use (CONSUMPTION) from the branch's stock
 * in the checkout transaction; products first, so a short product refuses
 * the sale before anything is used. A void puts everything back
 * (SALE_RETURN / CONSUMPTION_RETURN against the movement it reverses); a
 * refund puts back the units the cashier says came back (restockQuantity).
 */
@Injectable()
export class InventoryCheckoutService
  implements InventoryCheckoutPort, InvoiceSettlementParticipant, OnModuleInit
{
  constructor(
    private readonly ports: SalesPorts,
    private readonly invoices: InvoicesService,
    private readonly products: ProductsService,
    private readonly recipes: RecipesService,
    private readonly ledger: StockLedgerService,
  ) {}

  onModuleInit(): void {
    this.ports.registerInventory(this);
    this.invoices.registerSettlementParticipant(this);
  }

  quoteProducts(tx: Tx, productIds: readonly string[]): Promise<Map<string, Quote>> {
    return this.products.quotes(tx, productIds);
  }

  async stockOut(
    tx: Tx,
    sale: { invoiceId: string; branchId: string; businessDate: string; lines: StockLine[] },
  ): Promise<void> {
    const recipes = await this.recipes.recipesOf(
      tx,
      sale.lines.flatMap((l) => (l.type === 'SERVICE' && l.serviceId ? [l.serviceId] : [])),
    );
    const outs: {
      line: StockLine;
      productId: string;
      quantity: string;
      type: 'SALE' | 'CONSUMPTION';
    }[] = [];
    for (const line of sale.lines) {
      if (line.type === 'PRODUCT' && line.productId) {
        outs.push({
          line,
          productId: line.productId,
          quantity: String(line.quantity),
          type: 'SALE',
        });
      }
    }
    for (const line of sale.lines) {
      if (line.type !== 'SERVICE' || !line.serviceId) continue;
      for (const item of recipes.get(line.serviceId) ?? []) {
        outs.push({
          line,
          productId: item.productId,
          quantity: multiplyQuantity(item.quantity, String(line.quantity)),
          type: 'CONSUMPTION',
        });
      }
    }
    if (!outs.length) return;

    const products = await this.products.require(
      tx,
      outs.map((o) => o.productId),
    );
    await this.ledger.lock(
      tx,
      sale.branchId,
      outs.map((o) => o.productId),
    );
    const allowNegative = await this.ledger.allowNegative(tx);
    for (const out of outs) {
      await this.ledger.takeOut(tx, {
        branchId: sale.branchId,
        product: products.get(out.productId)!,
        quantity: out.quantity,
        type: out.type,
        refs: { invoiceId: sale.invoiceId, invoiceItemId: out.line.invoiceItemId },
        businessDate: sale.businessDate,
        allowNegative,
      });
    }
  }

  async invoicePaid(): Promise<void> {
    // Stock left at checkout; payment changes nothing.
  }

  /** A void gives back everything the sale took that has not come back already. */
  async invoiceVoided(tx: Tx, invoice: InvoiceCorrection): Promise<void> {
    const outs = await this.outstandingOuts(tx, invoice.invoiceId);
    if (!outs.length) return;
    await this.ledger.lock(
      tx,
      invoice.branchId,
      outs.map((o) => o.productId),
    );
    for (const out of outs) {
      await this.putBack(tx, out, out.left, invoice.businessDate, null);
    }
  }

  /** A refund puts back the units of PRODUCT lines that came back (latest stock-outs first). */
  async invoiceCredited(tx: Tx, invoice: CreditedInvoice): Promise<void> {
    const restock = invoice.items.filter((i) => i.restockQuantity !== null);
    if (!restock.length) return;
    const outs = (await this.outstandingOuts(tx, invoice.invoiceId)).filter(
      (o) => o.type === 'SALE',
    );
    if (!outs.length) return;
    await this.ledger.lock(
      tx,
      invoice.branchId,
      outs.map((o) => o.productId),
    );
    for (const item of restock) {
      let left = toMilli(item.restockQuantity!);
      const ofItem = outs.filter((o) => o.invoiceItemId === item.invoiceItemId).reverse();
      for (const out of ofItem) {
        if (left <= 0n) break;
        const take = out.left < left ? out.left : left;
        await this.putBack(tx, out, take, invoice.businessDate, invoice.creditNoteId);
        left -= take;
      }
    }
  }

  /** The sale's SALE and CONSUMPTION movements, with what has not come back yet. */
  private async outstandingOuts(tx: Tx, invoiceId: string) {
    const rows = await tx.stockMovement.findMany({
      where: {
        tenantId: RequestContext.requireTenantId(),
        invoiceId,
        type: { in: ['SALE', 'CONSUMPTION'] },
      },
      include: { returnedBy: { select: { quantity: true } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows
      .map((row) => {
        const back = row.returnedBy.reduce((total, r) => total + toMilli(qty(r.quantity)), 0n);
        return {
          id: row.id,
          type: row.type as 'SALE' | 'CONSUMPTION',
          branchId: row.branchId,
          productId: row.productId,
          batchId: row.batchId,
          invoiceId,
          invoiceItemId: row.invoiceItemId!,
          unitCost: row.unitCost,
          left: -toMilli(qty(row.quantity)) - back,
        };
      })
      .filter((o) => o.left > 0n);
  }

  private async putBack(
    tx: Tx,
    out: Awaited<ReturnType<InventoryCheckoutService['outstandingOuts']>>[number],
    milli: bigint,
    businessDate: string,
    creditNoteId: string | null,
  ): Promise<void> {
    await this.ledger.move(tx, {
      branchId: out.branchId,
      productId: out.productId,
      batchId: out.batchId,
      type: out.type === 'SALE' ? 'SALE_RETURN' : 'CONSUMPTION_RETURN',
      quantity: fromMilli(milli),
      unitCost: out.unitCost,
      refs: {
        invoiceId: out.invoiceId,
        invoiceItemId: out.invoiceItemId,
        reversesId: out.id,
        ...(creditNoteId ? { creditNoteId } : {}),
      },
      businessDate,
    });
  }
}
