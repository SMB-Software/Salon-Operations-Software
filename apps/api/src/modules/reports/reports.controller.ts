import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator.js';
import { DailySalesQuery, type DailySalesReportDto } from './dto/reports.dto.js';
import { ReportsService } from './reports.service.js';

@ApiTags('Reports')
@ApiBearerAuth('access-token')
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('daily-sales')
  @RequirePermissions('reports.view')
  @ApiOperation({
    summary: 'Sales by business date (≤ 31 days): figures per day, payment mix, services, staff',
  })
  @ApiUnprocessableEntityResponse({ description: 'INVALID_RANGE, RANGE_TOO_LONG' })
  dailySales(@Query() query: DailySalesQuery): Promise<DailySalesReportDto> {
    return this.reports.dailySales(query);
  }
}
