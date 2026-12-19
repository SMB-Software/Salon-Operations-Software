import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator.js';
import {
  ListPlatformTenantsQuery,
  PlatformTenantResponseDto,
  SuspendTenantDto,
} from './dto/platform-tenant.dto.js';
import { PlatformTenantsService } from './platform-tenants.service.js';

@ApiTags('Platform')
@ApiBearerAuth('access-token')
@Controller('platform/tenants')
export class PlatformController {
  constructor(private readonly tenants: PlatformTenantsService) {}

  @Get()
  @RequirePermissions('platform.tenants.view')
  @ApiOperation({ summary: 'All businesses (platform staff; search: name, slug)' })
  list(@Query() query: ListPlatformTenantsQuery) {
    return this.tenants.list(query);
  }

  @Get(':id')
  @RequirePermissions('platform.tenants.view')
  @ApiOperation({ summary: 'One business' })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<PlatformTenantResponseDto> {
    return this.tenants.get(id);
  }

  @Post(':id/suspend')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('platform.tenants.manage')
  @ApiOperation({ summary: 'Suspend a business: its members lose access immediately' })
  @ApiUnprocessableEntityResponse({ description: 'TENANT_CLOSED' })
  suspend(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SuspendTenantDto,
  ): Promise<PlatformTenantResponseDto> {
    return this.tenants.suspend(id, dto.reason);
  }

  @Post(':id/reactivate')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('platform.tenants.manage')
  @ApiOperation({ summary: 'Lift a suspension' })
  @ApiUnprocessableEntityResponse({ description: 'TENANT_CLOSED' })
  reactivate(@Param('id', ParseUUIDPipe) id: string): Promise<PlatformTenantResponseDto> {
    return this.tenants.reactivate(id);
  }
}
