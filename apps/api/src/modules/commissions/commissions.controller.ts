import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import {
  RequireAnyPermission,
  RequirePermissions,
} from '../auth/decorators/require-permissions.decorator.js';
import { CommissionRulesService } from './commission-rules.service.js';
import { CommissionsService } from './commissions.service.js';
import {
  type CommissionEntryResponseDto,
  CommissionRangeQuery,
  type CommissionRuleResponseDto,
  CommissionStatementQuery,
  type CommissionStatementResponseDto,
  type CommissionSummaryResponseDto,
  CreateCommissionAdjustmentDto,
  CreateCommissionRuleDto,
  UpdateCommissionRuleDto,
} from './dto/commissions.dto.js';

const RULE_RULES =
  'ONE_TARGET, TARGET_NOT_FOR_CUSTOM, RATE_REQUIRED, AMOUNT_REQUIRED, CALC_MISMATCH, ' +
  'INVALID_TIERS, UNKNOWN_EMPLOYEE, UNKNOWN_SERVICE, UNKNOWN_CATEGORY';

@ApiTags('Commissions')
@ApiBearerAuth('access-token')
@Controller('commissions/rules')
export class CommissionRulesController {
  constructor(private readonly rules: CommissionRulesService) {}

  @Get()
  @RequireAnyPermission('commissions.view', 'commissions.manage')
  @ApiOperation({ summary: 'Commission rules, active first' })
  list(): Promise<CommissionRuleResponseDto[]> {
    return this.rules.list();
  }

  @Post()
  @RequirePermissions('commissions.manage')
  @ApiOperation({ summary: 'Create a rule (applies to sales paid from now on)' })
  @ApiConflictResponse({ description: 'RULE_EXISTS' })
  @ApiUnprocessableEntityResponse({ description: RULE_RULES })
  create(@Body() dto: CreateCommissionRuleDto): Promise<CommissionRuleResponseDto> {
    return this.rules.create(dto);
  }

  @Patch(':id')
  @RequirePermissions('commissions.manage')
  @ApiOperation({
    summary: 'Change or deactivate a rule (commissions already earned keep their figures)',
  })
  @ApiConflictResponse({ description: 'RULE_EXISTS' })
  @ApiUnprocessableEntityResponse({ description: RULE_RULES })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCommissionRuleDto,
  ): Promise<CommissionRuleResponseDto> {
    return this.rules.update(id, dto);
  }
}

@ApiTags('Commissions')
@ApiBearerAuth('access-token')
@Controller('commissions')
export class CommissionsController {
  constructor(private readonly commissions: CommissionsService) {}

  @Get('summary')
  @RequirePermissions('commissions.view')
  @ApiOperation({ summary: 'Commission, tips and adjustments per person over at most 31 days' })
  @ApiUnprocessableEntityResponse({ description: 'INVALID_RANGE, RANGE_TOO_LONG' })
  summary(@Query() query: CommissionRangeQuery): Promise<CommissionSummaryResponseDto> {
    return this.commissions.summary(query);
  }

  @Get('statement')
  @RequireAnyPermission('commissions.view', 'commissions.view-own')
  @ApiOperation({
    summary:
      "A person's ledger over at most 31 days. Without employeeId: your own (commissions.view-own)",
  })
  @ApiUnprocessableEntityResponse({
    description: 'INVALID_RANGE, RANGE_TOO_LONG, NO_STAFF_PROFILE',
  })
  statement(@Query() query: CommissionStatementQuery): Promise<CommissionStatementResponseDto> {
    return this.commissions.statement(query);
  }

  @Post('adjustments')
  @RequirePermissions('commissions.manage')
  @ApiOperation({ summary: 'Record a manual adjustment (positive or negative) with a reason' })
  @ApiUnprocessableEntityResponse({ description: 'UNKNOWN_EMPLOYEE' })
  adjust(@Body() dto: CreateCommissionAdjustmentDto): Promise<CommissionEntryResponseDto> {
    return this.commissions.adjust(dto);
  }
}
