import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator.js';
import { AuditService } from './audit.service.js';
import { ListAuditLogsQuery } from './dto/list-audit-logs.query.js';

@ApiTags('Audit log')
@ApiBearerAuth('access-token')
@Controller('audit-logs')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @RequirePermissions('audit-logs.view')
  @ApiOperation({
    summary: 'Audit log of the active business, newest first (cursor-paginated)',
  })
  list(@Query() query: ListAuditLogsQuery) {
    return this.audit.list(query);
  }
}
