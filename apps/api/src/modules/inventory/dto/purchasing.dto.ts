import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  type GoodsReceipt,
  type GoodsReceiptLine,
  PURCHASE_ORDER_STATUSES,
  type PurchaseOrder,
  type PurchaseOrderLine,
  type PurchaseOrderStatus,
  type PurchaseOrderSummary,
} from '@salon/shared';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { IsLocalDate, IsMoney } from '../../../common/validation/operations.validators.js';
import { IsPositiveQuantity } from '../../../common/validation/quantity.validators.js';
import { trimToNull } from '../../../common/validation/transforms.js';
import { BatchNumber } from './inventory.dto.js';

// =============================================================================
// Purchase orders
// =============================================================================

export class PurchaseOrderLineDto {
  @IsUUID()
  productId: string;

  @ApiProperty({ example: '12' })
  @IsPositiveQuantity()
  quantity: string;

  /** Cost of one unit; defaults to the product's cost price (else 0). */
  @ApiPropertyOptional({ example: '1500.00' })
  @IsOptional()
  @IsMoney()
  unitCost?: string;
}

export class CreatePurchaseOrderDto {
  /** The branch the goods are delivered to. */
  @IsUUID()
  branchId: string;

  @IsUUID()
  supplierId: string;

  @ApiPropertyOptional({ nullable: true, example: '2027-01-15' })
  @IsOptional()
  @IsLocalDate()
  expectedOn?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(1000)
  notes?: string | null;

  @ApiProperty({ type: [PurchaseOrderLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => PurchaseOrderLineDto)
  lines: PurchaseOrderLineDto[];
}

/** A draft's supplier, dates, notes and lines (the lines replace the old ones). */
export class UpdatePurchaseOrderDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  supplierId?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsLocalDate()
  expectedOn?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(1000)
  notes?: string | null;

  @ApiPropertyOptional({ type: [PurchaseOrderLineDto] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => PurchaseOrderLineDto)
  lines?: PurchaseOrderLineDto[];
}

export class ListPurchaseOrdersQuery extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  supplierId?: string;

  @ApiPropertyOptional({ enum: PURCHASE_ORDER_STATUSES })
  @IsOptional()
  @IsIn(PURCHASE_ORDER_STATUSES)
  status?: PurchaseOrderStatus;
}

// =============================================================================
// Goods receipts
// =============================================================================

export class ReceiptLineDto {
  @IsUUID()
  productId: string;

  /** The purchase order line delivered (receipts against an order). */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  purchaseOrderLineId?: string;

  @ApiProperty({ example: '6' })
  @IsPositiveQuantity()
  quantity: string;

  /** Defaults to the order line's cost, else the product's cost price. */
  @ApiPropertyOptional({ example: '1500.00' })
  @IsOptional()
  @IsMoney()
  unitCost?: string;

  /** Batch-tracked products: the batch (lot) number printed on the goods. */
  @ApiPropertyOptional({ example: 'L2406-17' })
  @IsOptional()
  @BatchNumber()
  batchNumber?: string;

  @ApiPropertyOptional({ nullable: true, example: '2028-06-30' })
  @IsOptional()
  @IsLocalDate()
  expiresOn?: string | null;
}

export class CreateGoodsReceiptDto {
  @IsUUID()
  branchId: string;

  /** The order delivered (partial deliveries allowed). Absent: goods received without one. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  purchaseOrderId?: string;

  /** Without an order: who delivered (optional). */
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  supplierId?: string;

  /** The supplier's delivery note or invoice number. */
  @ApiPropertyOptional({ nullable: true, example: 'DN-55120' })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(100)
  supplierReference?: string | null;

  /** Defaults to today; never in the future. */
  @ApiPropertyOptional({ example: '2026-12-21' })
  @IsOptional()
  @IsLocalDate()
  receivedOn?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(1000)
  notes?: string | null;

  @ApiProperty({ type: [ReceiptLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ReceiptLineDto)
  lines: ReceiptLineDto[];
}

export class ListGoodsReceiptsQuery extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  purchaseOrderId?: string;
}

// =============================================================================
// Responses
// =============================================================================

export class PurchaseOrderSummaryResponseDto implements PurchaseOrderSummary {
  id: string;
  number: string;
  @ApiProperty({ enum: PURCHASE_ORDER_STATUSES })
  status: PurchaseOrderStatus;
  @ApiProperty({ type: Object })
  supplier: { id: string; name: string };
  @ApiProperty({ type: Object })
  branch: { id: string; name: string };
  expectedOn: string | null;
  total: string;
  orderedAt: string | null;
  createdAt: string;
}

export class PurchaseOrderResponseDto
  extends PurchaseOrderSummaryResponseDto
  implements PurchaseOrder
{
  notes: string | null;
  @ApiProperty({ type: [Object] })
  lines: PurchaseOrderLine[];
  @ApiProperty({ type: [Object] })
  receipts: { id: string; number: string; receivedOn: string; total: string }[];
  createdByName: string | null;
  closedAt: string | null;
  closeReason: string | null;
}

export class GoodsReceiptResponseDto implements GoodsReceipt {
  id: string;
  number: string;
  @ApiProperty({ type: Object })
  branch: { id: string; name: string };
  @ApiProperty({ type: Object, nullable: true })
  purchaseOrder: { id: string; number: string } | null;
  @ApiProperty({ type: Object, nullable: true })
  supplier: { id: string; name: string } | null;
  supplierReference: string | null;
  receivedOn: string;
  notes: string | null;
  total: string;
  @ApiProperty({ type: [Object] })
  lines: GoodsReceiptLine[];
  createdByName: string | null;
  createdAt: string;
}
