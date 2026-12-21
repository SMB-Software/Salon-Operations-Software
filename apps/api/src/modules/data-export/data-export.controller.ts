import { Controller, Get, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator.js';
import { DataExportService } from './data-export.service.js';

@ApiTags('Data export')
@ApiBearerAuth('access-token')
@Controller('data-export')
export class DataExportController {
  constructor(private readonly dataExport: DataExportService) {}

  /** Heavy: a few per hour is plenty. */
  @Get()
  @Throttle({ default: { limit: 3, ttl: 3_600_000 } })
  @RequirePermissions('data.export')
  @ApiProduces('application/zip')
  @ApiOperation({
    summary:
      'Everything the business has stored, as a ZIP of CSV files plus receipts (owner only, audited)',
  })
  export(): Promise<StreamableFile> {
    return this.dataExport.export();
  }
}
