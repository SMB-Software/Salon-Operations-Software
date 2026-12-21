import { Module } from '@nestjs/common';
import { BranchesModule } from '../branches/branches.module.js';
import { SalesModule } from '../sales/sales.module.js';
import { SuppliersModule } from '../suppliers/suppliers.module.js';
import { AdjustmentsService } from './adjustments.service.js';
import {
  CatalogueController,
  PurchasingController,
  StockController,
} from './inventory.controller.js';
import { InventoryCheckoutService } from './inventory-checkout.service.js';
import { ProductsService } from './products.service.js';
import { PurchasingService } from './purchasing.service.js';
import { RecipesService } from './recipes.service.js';
import { StockService } from './stock.service.js';
import { StockLedgerService } from './stock-ledger.service.js';
import { TransfersService } from './transfers.service.js';

/**
 * Inventory (Phase 6): the product catalogue, service recipes, the stock
 * ledger and balances, adjustments, transfers, purchase orders and goods
 * receipts. A checkout port of sales and a settlement participant (stock-out
 * on sale, back on void or refund; ADR-019). Depends on sales (ports,
 * document numbers, idempotency), branches and suppliers.
 */
@Module({
  imports: [SalesModule, BranchesModule, SuppliersModule],
  controllers: [CatalogueController, StockController, PurchasingController],
  providers: [
    StockLedgerService,
    ProductsService,
    RecipesService,
    StockService,
    AdjustmentsService,
    TransfersService,
    PurchasingService,
    InventoryCheckoutService,
  ],
})
export class InventoryModule {}
