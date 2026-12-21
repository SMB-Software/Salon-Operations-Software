import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { CursorPaginatedResult } from '../../common/dto/cursor-pagination.dto.js';
import type { PaginatedResult } from '../../common/dto/pagination.dto.js';
import {
  RequireAnyPermission,
  RequirePermissions,
} from '../auth/decorators/require-permissions.decorator.js';
import { IDEMPOTENCY_DOC, IDEMPOTENCY_HEADER } from '../sales/idempotency.service.js';
import { AdjustmentsService } from './adjustments.service.js';
import {
  BatchesQuery,
  type BatchLevelResponseDto,
  CancelDocumentDto,
  CreateAdjustmentDto,
  CreateProductCategoryDto,
  CreateProductDto,
  CreateTransferDto,
  type InventorySettingsResponseDto,
  ListAdjustmentsQuery,
  ListMovementsQuery,
  ListProductsQuery,
  ListStockQuery,
  ListTransfersQuery,
  LowStockQuery,
  type ProductCategoryResponseDto,
  type ProductResponseDto,
  type RetailProductResponseDto,
  RetailProductsQuery,
  type ServiceRecipeResponseDto,
  SetRecipeDto,
  SetReorderLevelDto,
  type StockAdjustmentResponseDto,
  type StockLevelResponseDto,
  type StockMovementResponseDto,
  type StockTransferResponseDto,
  UpdateInventorySettingsDto,
  UpdateProductCategoryDto,
  UpdateProductDto,
} from './dto/inventory.dto.js';
import {
  CreateGoodsReceiptDto,
  CreatePurchaseOrderDto,
  type GoodsReceiptResponseDto,
  ListGoodsReceiptsQuery,
  ListPurchaseOrdersQuery,
  type PurchaseOrderResponseDto,
  type PurchaseOrderSummaryResponseDto,
  UpdatePurchaseOrderDto,
} from './dto/purchasing.dto.js';
import { ProductsService } from './products.service.js';
import { PurchasingService } from './purchasing.service.js';
import { RecipesService } from './recipes.service.js';
import { StockService } from './stock.service.js';
import { TransfersService } from './transfers.service.js';

/** Everyone who works with stock reads the catalogue. */
const CATALOGUE_READERS = [
  'inventory.view',
  'inventory.manage',
  'inventory.adjust',
  'inventory.transfer',
  'purchase-orders.manage',
  'purchase-orders.receive',
] as const;

const STOCK_OUT_RULES = 'INSUFFICIENT_STOCK, UNKNOWN_PRODUCT, UNKNOWN_BATCH, DUPLICATE_PRODUCT';

@ApiTags('Inventory')
@ApiBearerAuth('access-token')
@Controller('inventory')
export class CatalogueController {
  constructor(
    private readonly products: ProductsService,
    private readonly recipes: RecipesService,
  ) {}

  @Get('categories')
  @RequireAnyPermission(...CATALOGUE_READERS)
  @ApiOperation({ summary: 'Product categories with their product counts' })
  categories(): Promise<ProductCategoryResponseDto[]> {
    return this.products.categories();
  }

  @Post('categories')
  @RequirePermissions('inventory.manage')
  @ApiOperation({ summary: 'Add a product category' })
  @ApiConflictResponse({ description: 'CATEGORY_NAME_TAKEN' })
  createCategory(@Body() dto: CreateProductCategoryDto): Promise<ProductCategoryResponseDto> {
    return this.products.createCategory(dto);
  }

  @Patch('categories/:id')
  @RequirePermissions('inventory.manage')
  @ApiOperation({ summary: 'Rename or reorder a category' })
  @ApiConflictResponse({ description: 'CATEGORY_NAME_TAKEN' })
  updateCategory(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductCategoryDto,
  ): Promise<ProductCategoryResponseDto> {
    return this.products.updateCategory(id, dto);
  }

  @Delete('categories/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('inventory.manage')
  @ApiOperation({ summary: 'Delete an empty category' })
  @ApiConflictResponse({ description: 'CATEGORY_IN_USE' })
  deleteCategory(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.products.deleteCategory(id);
  }

  @Get('products')
  @RequireAnyPermission(...CATALOGUE_READERS)
  @ApiOperation({
    summary:
      'Products with what the user’s branches hold (filters: category, kind, active, search)',
  })
  listProducts(@Query() query: ListProductsQuery): Promise<PaginatedResult<ProductResponseDto>> {
    return this.products.list(query);
  }

  @Get('products/retail')
  @RequireAnyPermission('sales.create', 'inventory.view')
  @ApiOperation({ summary: 'The till’s product list: active retail products and branch stock' })
  retail(@Query() query: RetailProductsQuery): Promise<RetailProductResponseDto[]> {
    return this.products.retail(query.branchId);
  }

  @Get('products/:id')
  @RequireAnyPermission(...CATALOGUE_READERS)
  @ApiOperation({ summary: 'One product' })
  getProduct(@Param('id', ParseUUIDPipe) id: string): Promise<ProductResponseDto> {
    return this.products.get(id);
  }

  @Post('products')
  @RequirePermissions('inventory.manage')
  @ApiOperation({ summary: 'Add a product' })
  @ApiConflictResponse({ description: 'PRODUCT_TAKEN (name, SKU or barcode)' })
  @ApiUnprocessableEntityResponse({
    description: 'UNKNOWN_CATEGORY, RETAIL_PRICE_REQUIRED, PRODUCT_USE_REQUIRED',
  })
  createProduct(@Body() dto: CreateProductDto): Promise<ProductResponseDto> {
    return this.products.create(dto);
  }

  @Patch('products/:id')
  @RequirePermissions('inventory.manage')
  @ApiOperation({ summary: 'Change, reprice or retire a product (audited)' })
  @ApiConflictResponse({ description: 'PRODUCT_TAKEN' })
  @ApiUnprocessableEntityResponse({
    description: 'UNKNOWN_CATEGORY, RETAIL_PRICE_REQUIRED, PRODUCT_USE_REQUIRED',
  })
  updateProduct(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductDto,
  ): Promise<ProductResponseDto> {
    return this.products.update(id, dto);
  }

  @Get('service-recipes')
  @RequireAnyPermission('inventory.view', 'inventory.manage')
  @ApiOperation({ summary: 'Services with a recipe and the products each uses' })
  recipesList(): Promise<ServiceRecipeResponseDto[]> {
    return this.recipes.list();
  }

  @Get('service-recipes/:serviceId')
  @RequireAnyPermission('inventory.view', 'inventory.manage')
  @ApiOperation({ summary: 'What a service uses each time it is done' })
  recipe(@Param('serviceId', ParseUUIDPipe) serviceId: string): Promise<ServiceRecipeResponseDto> {
    return this.recipes.get(serviceId);
  }

  @Put('service-recipes/:serviceId')
  @RequirePermissions('inventory.manage')
  @ApiOperation({ summary: 'Replace a service’s recipe (empty: it uses nothing)' })
  @ApiUnprocessableEntityResponse({
    description: 'UNKNOWN_PRODUCT, NOT_CONSUMABLE, DUPLICATE_PRODUCT',
  })
  setRecipe(
    @Param('serviceId', ParseUUIDPipe) serviceId: string,
    @Body() dto: SetRecipeDto,
  ): Promise<ServiceRecipeResponseDto> {
    return this.recipes.set(serviceId, dto);
  }

  @Get('settings')
  @RequireAnyPermission('inventory.view', 'inventory.manage')
  @ApiOperation({ summary: 'The business’s stock policy' })
  settings(): Promise<InventorySettingsResponseDto> {
    return this.recipes.settings();
  }

  @Put('settings')
  @RequirePermissions('inventory.manage')
  @ApiOperation({ summary: 'Allow or forbid negative stock for sales, adjustments and transfers' })
  updateSettings(@Body() dto: UpdateInventorySettingsDto): Promise<InventorySettingsResponseDto> {
    return this.recipes.updateSettings(dto);
  }
}

@ApiTags('Inventory')
@ApiBearerAuth('access-token')
@Controller('inventory')
export class StockController {
  constructor(
    private readonly stock: StockService,
    private readonly adjustments: AdjustmentsService,
    private readonly transfers: TransfersService,
  ) {}

  @Get('stock')
  @RequirePermissions('inventory.view')
  @ApiOperation({ summary: 'Stock levels at a branch (filters: category, low, search)' })
  levels(@Query() query: ListStockQuery): Promise<PaginatedResult<StockLevelResponseDto>> {
    return this.stock.levels(query);
  }

  @Get('stock/low')
  @RequirePermissions('inventory.view')
  @ApiOperation({ summary: 'Low-stock alerts: products at or below their reorder level' })
  low(@Query() query: LowStockQuery): Promise<StockLevelResponseDto[]> {
    return this.stock.low(query);
  }

  @Get('stock/movements')
  @RequirePermissions('inventory.view')
  @ApiOperation({ summary: 'The stock ledger, newest first (cursor-paginated)' })
  movements(
    @Query() query: ListMovementsQuery,
  ): Promise<CursorPaginatedResult<StockMovementResponseDto>> {
    return this.stock.movements(query);
  }

  @Get('stock/batches')
  @RequireAnyPermission('inventory.view', 'inventory.adjust', 'inventory.transfer')
  @ApiOperation({ summary: 'What is left of each batch of a product at a branch' })
  batches(@Query() query: BatchesQuery): Promise<BatchLevelResponseDto[]> {
    return this.stock.batches(query);
  }

  @Patch('stock/reorder-level')
  @RequireAnyPermission('inventory.manage', 'inventory.adjust')
  @ApiOperation({ summary: 'Set or clear a branch’s own low-stock threshold for a product' })
  setReorderLevel(@Body() dto: SetReorderLevelDto): Promise<StockLevelResponseDto> {
    return this.stock.setReorderLevel(dto);
  }

  @Get('adjustments')
  @RequirePermissions('inventory.view')
  @ApiOperation({ summary: 'Stock adjustments, newest first' })
  listAdjustments(
    @Query() query: ListAdjustmentsQuery,
  ): Promise<PaginatedResult<StockAdjustmentResponseDto>> {
    return this.adjustments.list(query);
  }

  @Get('adjustments/:id')
  @RequirePermissions('inventory.view')
  @ApiOperation({ summary: 'One stock adjustment' })
  getAdjustment(@Param('id', ParseUUIDPipe) id: string): Promise<StockAdjustmentResponseDto> {
    return this.adjustments.get(id);
  }

  @Post('adjustments')
  @RequirePermissions('inventory.adjust')
  @ApiHeader(IDEMPOTENCY_DOC)
  @ApiOperation({ summary: 'Adjust stock with a reason (COUNT: give what is on the shelf)' })
  @ApiUnprocessableEntityResponse({
    description: `ADJUSTMENT_QUANTITY, NO_CHANGE, ${STOCK_OUT_RULES}, IDEMPOTENCY_KEY_REUSED`,
  })
  adjust(
    @Body() dto: CreateAdjustmentDto,
    @Headers(IDEMPOTENCY_HEADER) key?: string,
  ): Promise<StockAdjustmentResponseDto> {
    return this.adjustments.create(dto, key);
  }

  @Get('transfers')
  @RequireAnyPermission('inventory.view', 'inventory.transfer')
  @ApiOperation({ summary: 'Transfers from or to the user’s branches (filters: branch, status)' })
  listTransfers(
    @Query() query: ListTransfersQuery,
  ): Promise<PaginatedResult<StockTransferResponseDto>> {
    return this.transfers.list(query);
  }

  @Get('transfers/destinations')
  @RequirePermissions('inventory.transfer')
  @ApiOperation({ summary: 'Active branches stock can be sent to (all of the business)' })
  destinations(): Promise<{ id: string; name: string; code: string }[]> {
    return this.transfers.destinations();
  }

  @Get('transfers/:id')
  @RequireAnyPermission('inventory.view', 'inventory.transfer')
  @ApiOperation({ summary: 'One transfer' })
  getTransfer(@Param('id', ParseUUIDPipe) id: string): Promise<StockTransferResponseDto> {
    return this.transfers.get(id);
  }

  @Post('transfers')
  @RequirePermissions('inventory.transfer')
  @ApiHeader(IDEMPOTENCY_DOC)
  @ApiOperation({ summary: 'Send stock to another branch (it leaves the source now)' })
  @ApiUnprocessableEntityResponse({
    description: `SAME_BRANCH, UNKNOWN_BRANCH, ${STOCK_OUT_RULES}, IDEMPOTENCY_KEY_REUSED`,
  })
  send(
    @Body() dto: CreateTransferDto,
    @Headers(IDEMPOTENCY_HEADER) key?: string,
  ): Promise<StockTransferResponseDto> {
    return this.transfers.send(dto, key);
  }

  @Post('transfers/:id/receive')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('inventory.transfer')
  @ApiOperation({ summary: 'Receive a transfer at the destination branch' })
  @ApiConflictResponse({ description: 'TRANSFER_NOT_IN_TRANSIT' })
  @ApiForbiddenResponse({ description: 'Not a user of the receiving branch' })
  receive(@Param('id', ParseUUIDPipe) id: string): Promise<StockTransferResponseDto> {
    return this.transfers.receive(id);
  }

  @Post('transfers/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('inventory.transfer')
  @ApiOperation({ summary: 'Call back a transfer in transit: the stock returns to the source' })
  @ApiConflictResponse({ description: 'TRANSFER_NOT_IN_TRANSIT' })
  @ApiForbiddenResponse({ description: 'Not a user of the sending branch' })
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelDocumentDto,
  ): Promise<StockTransferResponseDto> {
    return this.transfers.cancel(id, dto);
  }
}

const ORDER_READERS = [
  'purchase-orders.manage',
  'purchase-orders.receive',
  'inventory.view',
] as const;

@ApiTags('Inventory')
@ApiBearerAuth('access-token')
@Controller('inventory')
export class PurchasingController {
  constructor(private readonly purchasing: PurchasingService) {}

  @Get('purchase-orders')
  @RequireAnyPermission(...ORDER_READERS)
  @ApiOperation({ summary: 'Purchase orders (filters: branch, supplier, status, search)' })
  listOrders(
    @Query() query: ListPurchaseOrdersQuery,
  ): Promise<PaginatedResult<PurchaseOrderSummaryResponseDto>> {
    return this.purchasing.listOrders(query);
  }

  @Get('purchase-orders/:id')
  @RequireAnyPermission(...ORDER_READERS)
  @ApiOperation({ summary: 'A purchase order with its lines and receipts' })
  getOrder(@Param('id', ParseUUIDPipe) id: string): Promise<PurchaseOrderResponseDto> {
    return this.purchasing.getOrder(id);
  }

  @Post('purchase-orders')
  @RequirePermissions('purchase-orders.manage')
  @ApiOperation({ summary: 'Draft a purchase order' })
  @ApiUnprocessableEntityResponse({
    description: 'UNKNOWN_SUPPLIER, UNKNOWN_PRODUCT, DUPLICATE_PRODUCT',
  })
  createOrder(@Body() dto: CreatePurchaseOrderDto): Promise<PurchaseOrderResponseDto> {
    return this.purchasing.createOrder(dto);
  }

  @Patch('purchase-orders/:id')
  @RequirePermissions('purchase-orders.manage')
  @ApiOperation({ summary: 'Change a draft (lines given replace the old ones)' })
  @ApiConflictResponse({ description: 'PO_NOT_DRAFT' })
  updateOrder(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePurchaseOrderDto,
  ): Promise<PurchaseOrderResponseDto> {
    return this.purchasing.updateOrder(id, dto);
  }

  @Post('purchase-orders/:id/order')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('purchase-orders.manage')
  @ApiOperation({ summary: 'Place a draft with the supplier' })
  @ApiConflictResponse({ description: 'PO_NOT_DRAFT' })
  placeOrder(@Param('id', ParseUUIDPipe) id: string): Promise<PurchaseOrderResponseDto> {
    return this.purchasing.placeOrder(id);
  }

  @Post('purchase-orders/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('purchase-orders.manage')
  @ApiOperation({ summary: 'Cancel a draft, or an order nothing was received against' })
  @ApiConflictResponse({ description: 'PO_NOT_CANCELLABLE' })
  cancelOrder(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelDocumentDto,
  ): Promise<PurchaseOrderResponseDto> {
    return this.purchasing.cancelOrder(id, dto);
  }

  @Post('purchase-orders/:id/close')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('purchase-orders.manage')
  @ApiOperation({ summary: 'Close a part-received order: the rest will not come' })
  @ApiConflictResponse({ description: 'PO_NOT_CLOSABLE' })
  closeOrder(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelDocumentDto,
  ): Promise<PurchaseOrderResponseDto> {
    return this.purchasing.closeOrder(id, dto);
  }

  @Get('goods-receipts')
  @RequireAnyPermission(...ORDER_READERS)
  @ApiOperation({ summary: 'Goods received (filters: branch, purchase order, search)' })
  listReceipts(
    @Query() query: ListGoodsReceiptsQuery,
  ): Promise<PaginatedResult<GoodsReceiptResponseDto>> {
    return this.purchasing.listReceipts(query);
  }

  @Get('goods-receipts/:id')
  @RequireAnyPermission(...ORDER_READERS)
  @ApiOperation({ summary: 'One goods receipt' })
  getReceipt(@Param('id', ParseUUIDPipe) id: string): Promise<GoodsReceiptResponseDto> {
    return this.purchasing.getReceipt(id);
  }

  @Post('goods-receipts')
  @RequirePermissions('purchase-orders.receive')
  @ApiHeader(IDEMPOTENCY_DOC)
  @ApiOperation({
    summary: 'Receive goods, against a purchase order (partial deliveries allowed) or without',
  })
  @ApiConflictResponse({ description: 'PO_NOT_RECEIVABLE' })
  @ApiUnprocessableEntityResponse({
    description:
      'PO_OTHER_BRANCH, SUPPLIER_MISMATCH, NOT_ON_ORDER, OVER_RECEIPT, UNIT_COST_REQUIRED, ' +
      'BATCH_REQUIRED, NOT_BATCH_TRACKED, BATCH_EXPIRY_MISMATCH, FUTURE_DATE, UNKNOWN_SUPPLIER, ' +
      'UNKNOWN_PRODUCT, IDEMPOTENCY_KEY_REUSED',
  })
  receiveGoods(
    @Body() dto: CreateGoodsReceiptDto,
    @Headers(IDEMPOTENCY_HEADER) key?: string,
  ): Promise<GoodsReceiptResponseDto> {
    return this.purchasing.receive(dto, key);
  }
}
