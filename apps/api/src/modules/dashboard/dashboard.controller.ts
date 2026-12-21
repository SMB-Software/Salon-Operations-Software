import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator.js';
import { DashboardService } from './dashboard.service.js';
import { DashboardQuery, type DashboardSummaryDto } from './dto/dashboard.dto.js';

@ApiTags('Dashboard')
@ApiBearerAuth('access-token')
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  @RequirePermissions('dashboard.view')
  @ApiOperation({
    summary:
      'Key figures: sales (reports.view), month-to-date profit (reports.financial.view), stock (inventory.view)',
  })
  summary(@Query() query: DashboardQuery): Promise<DashboardSummaryDto> {
    return this.dashboard.summary(query);
  }
}
