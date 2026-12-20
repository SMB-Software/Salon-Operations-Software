import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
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
import {
  AddPayrollItemDto,
  type AdvanceResponseDto,
  type ContributionRuleResponseDto,
  CreateAdvanceDto,
  CreateContributionRuleDto,
  CreatePayrollRunDto,
  CreateSalaryStructureDto,
  ListAdvancesQuery,
  ListPayrollRunsQuery,
  type PayrollEmployeeResponseDto,
  type PayrollRunResponseDto,
  type PayslipResponseDto,
  SalaryStructuresQuery,
  type SalaryStructureResponseDto,
  UpdateContributionRuleDto,
  UpdateSalaryStructureDto,
} from './dto/payroll.dto.js';
import { PayrollRunsService } from './payroll-runs.service.js';
import { PayrollSetupService } from './payroll-setup.service.js';

@ApiTags('Payroll')
@ApiBearerAuth('access-token')
@Controller('payroll')
export class PayrollSetupController {
  constructor(private readonly setup: PayrollSetupService) {}

  @Get('employees')
  @RequirePermissions('payroll.view')
  @ApiOperation({ summary: 'Staff with their current salary structure and advances owed' })
  employees(): Promise<PayrollEmployeeResponseDto[]> {
    return this.setup.employeesWithPay();
  }

  @Get('salary-structures')
  @RequirePermissions('payroll.view')
  @ApiOperation({ summary: "A person's salary structures, latest first" })
  structures(@Query() query: SalaryStructuresQuery): Promise<SalaryStructureResponseDto[]> {
    return this.setup.structures(query.employeeId);
  }

  @Post('salary-structures')
  @RequirePermissions('payroll.manage')
  @ApiOperation({ summary: 'Set a salary from a date (basic, allowances, deductions)' })
  @ApiConflictResponse({ description: 'STRUCTURE_EXISTS' })
  @ApiUnprocessableEntityResponse({ description: 'UNKNOWN_EMPLOYEE, STATUTORY_DEDUCTION' })
  createStructure(@Body() dto: CreateSalaryStructureDto): Promise<SalaryStructureResponseDto> {
    return this.setup.createStructure(dto);
  }

  @Put('salary-structures/:id')
  @RequirePermissions('payroll.manage')
  @ApiOperation({ summary: 'Change a salary structure (locked payrolls keep their figures)' })
  @ApiConflictResponse({ description: 'STRUCTURE_EXISTS' })
  updateStructure(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSalaryStructureDto,
  ): Promise<SalaryStructureResponseDto> {
    return this.setup.updateStructure(id, dto);
  }

  @Delete('salary-structures/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('payroll.manage')
  @ApiOperation({ summary: 'Delete a salary structure' })
  removeStructure(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.setup.removeStructure(id);
  }

  @Get('contribution-rules')
  @RequirePermissions('payroll.view')
  @ApiOperation({ summary: 'Statutory contributions (EPF, ETF...): tenant rules' })
  contributionRules(): Promise<ContributionRuleResponseDto[]> {
    return this.setup.contributionRules();
  }

  @Post('contribution-rules')
  @RequirePermissions('payroll.manage')
  @ApiOperation({ summary: 'Add a statutory contribution rule' })
  createContributionRule(
    @Body() dto: CreateContributionRuleDto,
  ): Promise<ContributionRuleResponseDto> {
    return this.setup.createContributionRule(dto);
  }

  @Patch('contribution-rules/:id')
  @RequirePermissions('payroll.manage')
  @ApiOperation({ summary: 'Change or switch off a statutory contribution rule' })
  updateContributionRule(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateContributionRuleDto,
  ): Promise<ContributionRuleResponseDto> {
    return this.setup.updateContributionRule(id, dto);
  }

  @Get('advances')
  @RequirePermissions('payroll.view')
  @ApiOperation({ summary: 'Salary advances (filters: person, status)' })
  advances(@Query() query: ListAdvancesQuery): Promise<AdvanceResponseDto[]> {
    return this.setup.advances(query);
  }

  @Post('advances')
  @RequirePermissions('payroll.manage')
  @ApiOperation({ summary: 'Record a salary advance, recovered from later payrolls' })
  @ApiUnprocessableEntityResponse({ description: 'UNKNOWN_EMPLOYEE, INSTALLMENT_TOO_LARGE' })
  createAdvance(@Body() dto: CreateAdvanceDto): Promise<AdvanceResponseDto> {
    return this.setup.createAdvance(dto);
  }

  @Post('advances/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('payroll.manage')
  @ApiOperation({ summary: 'Cancel an advance nothing was recovered from' })
  @ApiUnprocessableEntityResponse({ description: 'ADVANCE_NOT_CANCELLABLE' })
  cancelAdvance(@Param('id', ParseUUIDPipe) id: string): Promise<AdvanceResponseDto> {
    return this.setup.cancelAdvance(id);
  }
}

@ApiTags('Payroll')
@ApiBearerAuth('access-token')
@Controller('payroll')
export class PayrollRunsController {
  constructor(private readonly runs: PayrollRunsService) {}

  @Get('runs')
  @RequirePermissions('payroll.view')
  @ApiOperation({ summary: 'Payroll runs, latest first' })
  list(@Query() query: ListPayrollRunsQuery) {
    return this.runs.list(query);
  }

  @Post('runs')
  @RequirePermissions('payroll.manage')
  @ApiOperation({ summary: 'Start a payroll for a month and calculate it (draft)' })
  @ApiConflictResponse({ description: 'PAYROLL_OPEN, PERIOD_EXISTS' })
  @ApiUnprocessableEntityResponse({ description: 'PERIOD_NOT_AFTER_LAST' })
  create(@Body() dto: CreatePayrollRunDto): Promise<PayrollRunResponseDto> {
    return this.runs.create(dto);
  }

  @Get('runs/:id')
  @RequirePermissions('payroll.view')
  @ApiOperation({ summary: 'A payroll run with every payroll and its lines' })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<PayrollRunResponseDto> {
    return this.runs.get(id);
  }

  @Delete('runs/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('payroll.manage')
  @ApiOperation({ summary: 'Delete a draft run' })
  @ApiConflictResponse({ description: 'PAYROLL_NOT_DRAFT' })
  remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.runs.remove(id);
  }

  @Post('runs/:id/recalculate')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('payroll.manage')
  @ApiOperation({ summary: 'Recalculate a draft run from the current data' })
  @ApiConflictResponse({ description: 'PAYROLL_NOT_DRAFT' })
  recalculate(@Param('id', ParseUUIDPipe) id: string): Promise<PayrollRunResponseDto> {
    return this.runs.recalculate(id);
  }

  @Post('runs/:id/payrolls/:payrollId/items')
  @RequirePermissions('payroll.manage')
  @ApiOperation({ summary: 'Add a one-off earning or deduction to a payroll (draft)' })
  @ApiConflictResponse({ description: 'PAYROLL_NOT_DRAFT' })
  addItem(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('payrollId', ParseUUIDPipe) payrollId: string,
    @Body() dto: AddPayrollItemDto,
  ): Promise<PayrollRunResponseDto> {
    return this.runs.addItem(id, payrollId, dto);
  }

  @Delete('runs/:id/payrolls/:payrollId/items/:itemId')
  @RequirePermissions('payroll.manage')
  @ApiOperation({ summary: 'Remove a line added by hand (draft)' })
  @ApiConflictResponse({ description: 'PAYROLL_NOT_DRAFT' })
  @ApiUnprocessableEntityResponse({ description: 'NOT_MANUAL' })
  removeItem(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('payrollId', ParseUUIDPipe) payrollId: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
  ): Promise<PayrollRunResponseDto> {
    return this.runs.removeItem(id, payrollId, itemId);
  }

  @Post('runs/:id/approve')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('payroll.approve')
  @ApiOperation({ summary: 'Approve a draft run: its figures are frozen' })
  @ApiConflictResponse({ description: 'PAYROLL_NOT_DRAFT, PAYROLL_CHANGED' })
  @ApiUnprocessableEntityResponse({ description: 'EMPTY_PAYROLL, NEGATIVE_NET_PAY' })
  approve(@Param('id', ParseUUIDPipe) id: string): Promise<PayrollRunResponseDto> {
    return this.runs.approve(id);
  }

  @Post('runs/:id/reopen')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('payroll.approve')
  @ApiOperation({ summary: 'Send an approved run back to draft' })
  @ApiConflictResponse({ description: 'PAYROLL_NOT_APPROVED' })
  reopen(@Param('id', ParseUUIDPipe) id: string): Promise<PayrollRunResponseDto> {
    return this.runs.reopen(id);
  }

  @Post('runs/:id/lock')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('payroll.approve')
  @ApiOperation({
    summary: 'Lock an approved run (final): pays out commissions and tips, recovers advances',
  })
  @ApiConflictResponse({ description: 'PAYROLL_NOT_APPROVED, PAYROLL_CHANGED' })
  lock(@Param('id', ParseUUIDPipe) id: string): Promise<PayrollRunResponseDto> {
    return this.runs.lock(id);
  }

  @Get('payslips/mine')
  @RequirePermissions('payroll.view-own')
  @ApiOperation({ summary: 'Your own payslips (locked runs)' })
  @ApiUnprocessableEntityResponse({ description: 'NO_STAFF_PROFILE' })
  mine() {
    return this.runs.myPayslips();
  }

  @Get('payslips/:payrollId')
  @RequireAnyPermission('payroll.view', 'payroll.view-own')
  @ApiOperation({ summary: 'A payslip to print (yours once locked, or any with payroll.view)' })
  payslip(@Param('payrollId', ParseUUIDPipe) payrollId: string): Promise<PayslipResponseDto> {
    return this.runs.payslip(payrollId);
  }
}
