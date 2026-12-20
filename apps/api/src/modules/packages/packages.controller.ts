import {
  Body,
  Controller,
  Get,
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
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { PaginatedResult } from '../../common/dto/pagination.dto.js';
import {
  RequireAnyPermission,
  RequirePermissions,
} from '../auth/decorators/require-permissions.decorator.js';
import { CustomerPackagesService } from './customer-packages.service.js';
import {
  CancelHoldingDto,
  type CustomerPackageDetailResponseDto,
  type CustomerPackageResponseDto,
  CreatePackageDto,
  ExtendPackageDto,
  ListCustomerPackagesQuery,
  ListPackagesQuery,
  type ServicePackageResponseDto,
  UpdatePackageDto,
} from './dto/packages.dto.js';
import { PackagesService } from './packages.service.js';

@ApiTags('Packages')
@ApiBearerAuth('access-token')
@Controller('packages')
export class PackagesController {
  constructor(private readonly packages: PackagesService) {}

  @Get()
  @RequireAnyPermission('packages.view', 'sales.create')
  @ApiOperation({ summary: 'The package catalogue (the till lists active ones)' })
  list(@Query() query: ListPackagesQuery): Promise<ServicePackageResponseDto[]> {
    return this.packages.list(query);
  }

  @Get(':id')
  @RequireAnyPermission('packages.view', 'sales.create')
  @ApiOperation({ summary: 'One package with its services and sessions' })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<ServicePackageResponseDto> {
    return this.packages.get(id);
  }

  @Post()
  @RequirePermissions('packages.manage')
  @ApiOperation({ summary: 'Create a package' })
  @ApiConflictResponse({ description: 'PACKAGE_NAME_TAKEN' })
  @ApiUnprocessableEntityResponse({ description: 'DUPLICATE_SERVICE, UNKNOWN_SERVICE' })
  create(@Body() dto: CreatePackageDto): Promise<ServicePackageResponseDto> {
    return this.packages.create(dto);
  }

  @Patch(':id')
  @RequirePermissions('packages.manage')
  @ApiOperation({
    summary: 'Change or retire a package (packages already sold keep what they were sold with)',
  })
  @ApiConflictResponse({ description: 'PACKAGE_NAME_TAKEN' })
  @ApiUnprocessableEntityResponse({ description: 'DUPLICATE_SERVICE, UNKNOWN_SERVICE' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePackageDto,
  ): Promise<ServicePackageResponseDto> {
    return this.packages.update(id, dto);
  }
}

@ApiTags('Packages')
@ApiBearerAuth('access-token')
@Controller('customer-packages')
export class CustomerPackagesController {
  constructor(private readonly holdings: CustomerPackagesService) {}

  @Get()
  @RequireAnyPermission('packages.view', 'sales.create')
  @ApiOperation({
    summary:
      "Packages clients hold, with sessions left (usable=true: the till's list for a client)",
  })
  list(
    @Query() query: ListCustomerPackagesQuery,
  ): Promise<PaginatedResult<CustomerPackageResponseDto>> {
    return this.holdings.list(query);
  }

  @Get(':id')
  @RequirePermissions('packages.view')
  @ApiOperation({ summary: "A client's package with every session used and given back" })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<CustomerPackageDetailResponseDto> {
    return this.holdings.get(id);
  }

  @Patch(':id/expiry')
  @RequirePermissions('packages.manage')
  @ApiOperation({ summary: 'Change the last day a package can be used (with a reason)' })
  @ApiUnprocessableEntityResponse({ description: 'PACKAGE_NOT_ACTIVE, INVALID_EXPIRY' })
  extend(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ExtendPackageDto,
  ): Promise<CustomerPackageDetailResponseDto> {
    return this.holdings.extend(id, dto);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('packages.manage')
  @ApiOperation({
    summary: 'Cancel a package: its remaining sessions are forfeited (refund the sale to pay back)',
  })
  @ApiUnprocessableEntityResponse({ description: 'PACKAGE_NOT_ACTIVE' })
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelHoldingDto,
  ): Promise<CustomerPackageDetailResponseDto> {
    return this.holdings.cancel(id, dto);
  }
}
