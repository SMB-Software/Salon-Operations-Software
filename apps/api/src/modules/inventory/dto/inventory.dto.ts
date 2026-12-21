import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  type BatchLevel,
  type InventorySettings,
  type Product,
  type ProductCategory,
  type ProductSummary,
  type RetailProduct,
  type ServiceRecipe,
  type ServiceRecipeLine,
  STOCK_ADJUSTMENT_REASONS,
  STOCK_MOVEMENT_TYPES,
  STOCK_TRANSFER_STATUSES,
  type StockAdjustment,
  type StockAdjustmentLine,
  type StockAdjustmentReason,
  type StockBatch,
  type StockDocumentType,
  type StockLevel,
  type StockMovement,
  type StockMovementType,
  type StockTransfer,
  type StockTransferLine,
  type StockTransferStatus,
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
  ValidateNested,
} from 'class-validator';
import { CursorQueryDto } from '../../../common/dto/cursor-pagination.dto.js';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { IsLocalDate, IsMoney } from '../../../common/validation/operations.validators.js';
import {
  IsNonNegativeQuantity,
  IsPositiveQuantity,
  IsQuantity,
} from '../../../common/validation/quantity.validators.js';
import { queryBoolean, trim, trimToNull } from '../../../common/validation/transforms.js';

// =============================================================================
// Categories and products
// =============================================================================

export class CreateProductCategoryDto {
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name: string;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(999)
  sortOrder?: number;
}

export class UpdateProductCategoryDto extends PartialType(CreateProductCategoryDto) {}

export class CreateProductDto {
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  name: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  categoryId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(1000)
  description?: string | null;

  /** The business's own product code (unique ignoring case). */
  @ApiPropertyOptional({ nullable: true, example: 'SH-250' })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(64)
  sku?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '4800000000017' })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(64)
  barcode?: string | null;

  /** What one unit of stock is: "pcs", "ml", "g"... */
  @ApiPropertyOptional({ default: 'pcs', example: 'ml' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(16)
  unit?: string;

  /** Sold at the till (needs a retail price). */
  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isRetail?: boolean;

  /** Used up by services (recipes). */
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isConsumable?: boolean;

  @ApiPropertyOptional({ nullable: true, example: '2400.00' })
  @IsOptional()
  @IsMoney()
  retailPrice?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '1500.00' })
  @IsOptional()
  @IsMoney()
  costPrice?: string | null;

  /** Record batch numbers and expiry on receipt; stock-outs take the first expiry first. */
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  trackBatches?: boolean;

  /** Low-stock threshold at every branch (a branch may set its own). Null: no alert. */
  @ApiPropertyOptional({ nullable: true, example: '5' })
  @IsOptional()
  @IsNonNegativeQuantity()
  reorderLevel?: string | null;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

/** Changes apply from now on; the stock ledger keeps what happened. */
export class UpdateProductDto extends PartialType(CreateProductDto) {}

const PRODUCT_KINDS = ['retail', 'consumable'] as const;

export class ListProductsQuery extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  /** retail: sold at the till; consumable: used in services. */
  @ApiPropertyOptional({ enum: PRODUCT_KINDS })
  @IsOptional()
  @IsIn(PRODUCT_KINDS)
  kind?: (typeof PRODUCT_KINDS)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(queryBoolean)
  @IsBoolean()
  active?: boolean;
}

export class RetailProductsQuery {
  /** What the branch has of each product. */
  @IsUUID()
  branchId: string;
}

// =============================================================================
// Recipes and settings
// =============================================================================

export class RecipeItemDto {
  @IsUUID()
  productId: string;

  /** Used each time the service is done, in the product's unit. */
  @ApiProperty({ example: '30' })
  @IsPositiveQuantity()
  quantity: string;
}

export class SetRecipeDto {
  /** The whole recipe: replaces what the service used before. Empty: none. */
  @ApiProperty({ type: [RecipeItemDto] })
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => RecipeItemDto)
  items: RecipeItemDto[];
}

export class UpdateInventorySettingsDto {
  @IsBoolean()
  allowNegativeStock: boolean;
}

// =============================================================================
// Stock
// =============================================================================

export class ListStockQuery extends PaginationQueryDto {
  @IsUUID()
  branchId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  /** Only products at or below their reorder level. */
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(queryBoolean)
  @IsBoolean()
  low?: boolean;
}

export class LowStockQuery {
  /** One branch; all accessible branches when absent. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class ListMovementsQuery extends CursorQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  productId?: string;

  @ApiPropertyOptional({ enum: STOCK_MOVEMENT_TYPES })
  @IsOptional()
  @IsIn(STOCK_MOVEMENT_TYPES)
  type?: StockMovementType;

  /** Local business dates, inclusive. */
  @ApiPropertyOptional({ example: '2026-12-01' })
  @IsOptional()
  @IsLocalDate()
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @IsLocalDate()
  to?: string;
}

export class BatchesQuery {
  @IsUUID()
  branchId: string;

  @IsUUID()
  productId: string;
}

export class SetReorderLevelDto {
  @IsUUID()
  branchId: string;

  @IsUUID()
  productId: string;

  /** This branch's threshold; null to follow the product's. */
  @ApiProperty({ nullable: true, example: '3' })
  @IsOptional()
  @IsNonNegativeQuantity()
  reorderLevel: string | null;
}

// =============================================================================
// Adjustments
// =============================================================================

export class AdjustmentLineDto {
  @IsUUID()
  productId: string;

  /** Batch-tracked products: the batch counted or written off (else the first expiry is taken). */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  batchId?: string;

  /** The change, signed (−2 written off, +5 found). Not for counts. */
  @ApiPropertyOptional({ example: '-2' })
  @IsOptional()
  @IsQuantity()
  quantity?: string;

  /** COUNT: what is on the shelf (of the batch, when one is given). The change is worked out. */
  @ApiPropertyOptional({ example: '12' })
  @IsOptional()
  @IsNonNegativeQuantity()
  countedQuantity?: string;
}

export class CreateAdjustmentDto {
  @IsUUID()
  branchId: string;

  @ApiProperty({ enum: STOCK_ADJUSTMENT_REASONS })
  @IsIn(STOCK_ADJUSTMENT_REASONS)
  reason: StockAdjustmentReason;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(500)
  note?: string | null;

  @ApiProperty({ type: [AdjustmentLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => AdjustmentLineDto)
  lines: AdjustmentLineDto[];
}

export class ListAdjustmentsQuery extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

// =============================================================================
// Transfers
// =============================================================================

export class TransferLineDto {
  @IsUUID()
  productId: string;

  @ApiProperty({ example: '4' })
  @IsPositiveQuantity()
  quantity: string;

  /** Batch-tracked products: the batch sent (else the first expiry is taken). */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  batchId?: string;
}

export class CreateTransferDto {
  @IsUUID()
  fromBranchId: string;

  @IsUUID()
  toBranchId: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(500)
  notes?: string | null;

  @ApiProperty({ type: [TransferLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => TransferLineDto)
  lines: TransferLineDto[];
}

export class CancelDocumentDto {
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(255)
  reason: string;
}

export class ListTransfersQuery extends PaginationQueryDto {
  /** Transfers from or to this branch. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: STOCK_TRANSFER_STATUSES })
  @IsOptional()
  @IsIn(STOCK_TRANSFER_STATUSES)
  status?: StockTransferStatus;
}

// =============================================================================
// Responses
// =============================================================================

export class ProductCategoryResponseDto implements ProductCategory {
  id: string;
  name: string;
  sortOrder: number;
  productCount: number;
}

export class ProductResponseDto implements Product {
  id: string;
  name: string;
  sku: string | null;
  unit: string;
  categoryId: string | null;
  categoryName: string | null;
  description: string | null;
  barcode: string | null;
  isRetail: boolean;
  isConsumable: boolean;
  retailPrice: string | null;
  costPrice: string | null;
  trackBatches: boolean;
  reorderLevel: string | null;
  isActive: boolean;
  onHand: string;
  createdAt: string;
  updatedAt: string;
}

export class RetailProductResponseDto implements RetailProduct {
  id: string;
  name: string;
  sku: string | null;
  unit: string;
  barcode: string | null;
  retailPrice: string;
  categoryName: string | null;
  onHand: string;
}

export class ServiceRecipeResponseDto implements ServiceRecipe {
  serviceId: string;
  serviceName: string;
  @ApiProperty({ type: [Object] })
  items: ServiceRecipeLine[];
}

export class InventorySettingsResponseDto implements InventorySettings {
  allowNegativeStock: boolean;
}

export class StockLevelResponseDto implements StockLevel {
  @ApiProperty({ type: Object })
  product: ProductSummary & { categoryName: string | null; isActive: boolean };
  @ApiProperty({ type: Object })
  branch: { id: string; name: string };
  quantity: string;
  reorderLevel: string | null;
  branchReorderLevel: string | null;
  low: boolean;
  value: string;
}

export class StockMovementResponseDto implements StockMovement {
  id: string;
  @ApiProperty({ enum: STOCK_MOVEMENT_TYPES })
  type: StockMovementType;
  @ApiProperty({ type: Object })
  product: ProductSummary;
  @ApiProperty({ type: Object })
  branch: { id: string; name: string };
  @ApiProperty({ type: Object, nullable: true })
  batch: StockBatch | null;
  quantity: string;
  balanceAfter: string;
  unitCost: string | null;
  @ApiProperty({ type: Object, nullable: true })
  document: { type: StockDocumentType; id: string; number: string } | null;
  @ApiProperty({ enum: STOCK_ADJUSTMENT_REASONS, nullable: true })
  reason: StockAdjustmentReason | null;
  note: string | null;
  businessDate: string;
  actorName: string | null;
  createdAt: string;
}

export class BatchLevelResponseDto implements BatchLevel {
  id: string;
  batchNumber: string;
  expiresOn: string | null;
  quantity: string;
  receivedOn: string;
}

export class StockAdjustmentResponseDto implements StockAdjustment {
  id: string;
  number: string;
  @ApiProperty({ type: Object })
  branch: { id: string; name: string };
  @ApiProperty({ enum: STOCK_ADJUSTMENT_REASONS })
  reason: StockAdjustmentReason;
  note: string | null;
  businessDate: string;
  @ApiProperty({ type: [Object] })
  lines: StockAdjustmentLine[];
  createdByName: string | null;
  createdAt: string;
}

export class StockTransferResponseDto implements StockTransfer {
  id: string;
  number: string;
  @ApiProperty({ enum: STOCK_TRANSFER_STATUSES })
  status: StockTransferStatus;
  @ApiProperty({ type: Object })
  fromBranch: { id: string; name: string };
  @ApiProperty({ type: Object })
  toBranch: { id: string; name: string };
  notes: string | null;
  @ApiProperty({ type: [Object] })
  lines: StockTransferLine[];
  sentByName: string | null;
  sentAt: string;
  receivedByName: string | null;
  receivedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
}

/** A batch number as typed on a delivery: letters, digits and - / . _ */
export const BATCH_NUMBER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9\-/._ ]{0,63}$/;
export const BatchNumber = (): PropertyDecorator => (target, key) => {
  Transform(trim)(target, key);
  IsString()(target, key);
  Matches(BATCH_NUMBER_PATTERN, { message: 'batchNumber may hold letters, digits and - / . _' })(
    target,
    key,
  );
};
