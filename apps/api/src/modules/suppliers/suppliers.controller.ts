import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiConflictResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { PaginatedResult } from '../../common/dto/pagination.dto.js';
import {
  RequireAnyPermission,
  RequirePermissions,
} from '../auth/decorators/require-permissions.decorator.js';
import {
  CreateSupplierDto,
  ListSuppliersQuery,
  type SupplierResponseDto,
  UpdateSupplierDto,
} from './dto/suppliers.dto.js';
import { SuppliersService } from './suppliers.service.js';

@ApiTags('Suppliers')
@ApiBearerAuth('access-token')
@Controller('suppliers')
export class SuppliersController {
  constructor(private readonly suppliers: SuppliersService) {}

  @Get()
  @RequireAnyPermission('suppliers.view', 'purchase-orders.manage', 'purchase-orders.receive')
  @ApiOperation({ summary: 'Suppliers (active=true: those that can be ordered from)' })
  list(@Query() query: ListSuppliersQuery): Promise<PaginatedResult<SupplierResponseDto>> {
    return this.suppliers.list(query);
  }

  @Get(':id')
  @RequireAnyPermission('suppliers.view', 'purchase-orders.manage', 'purchase-orders.receive')
  @ApiOperation({ summary: 'One supplier' })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<SupplierResponseDto> {
    return this.suppliers.get(id);
  }

  @Post()
  @RequirePermissions('suppliers.manage')
  @ApiOperation({ summary: 'Add a supplier' })
  @ApiConflictResponse({ description: 'SUPPLIER_NAME_TAKEN' })
  create(@Body() dto: CreateSupplierDto): Promise<SupplierResponseDto> {
    return this.suppliers.create(dto);
  }

  @Patch(':id')
  @RequirePermissions('suppliers.manage')
  @ApiOperation({ summary: 'Change or retire a supplier (orders already placed keep it)' })
  @ApiConflictResponse({ description: 'SUPPLIER_NAME_TAKEN' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSupplierDto,
  ): Promise<SupplierResponseDto> {
    return this.suppliers.update(id, dto);
  }
}
