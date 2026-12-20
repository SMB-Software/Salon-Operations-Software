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
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator.js';
import { AttendanceService } from './attendance.service.js';
import {
  type AttendanceResponseDto,
  ClockInDto,
  ClockOutDto,
  CreateEmployeeDto,
  CreateLeaveDto,
  type EmployeeResponseDto,
  type LeaveResponseDto,
  ListAttendanceQuery,
  ListEmployeesQuery,
  ListLeaveQuery,
  type RosterEntryDto,
  RosterQuery,
  SetDatedScheduleDto,
  SetWeeklyScheduleDto,
  type ShiftRuleResponseDto,
  UpdateEmployeeDto,
} from './dto/employee.dto.js';
import { EmployeesService } from './employees.service.js';
import { ScheduleService } from './schedule.service.js';

@ApiTags('Staff')
@ApiBearerAuth('access-token')
@Controller('employees')
export class EmployeesController {
  constructor(
    private readonly employees: EmployeesService,
    private readonly schedule: ScheduleService,
  ) {}

  @Get()
  @RequirePermissions('employees.view')
  @ApiOperation({ summary: 'Staff at branches you can access (search: name, job title)' })
  list(@Query() query: ListEmployeesQuery) {
    return this.employees.list(query);
  }

  @Get(':id')
  @RequirePermissions('employees.view')
  @ApiOperation({ summary: 'One staff member, with their skills' })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<EmployeeResponseDto> {
    return this.employees.get(id);
  }

  @Post()
  @RequirePermissions('employees.manage')
  @ApiOperation({ summary: 'Add a staff member (optionally linked to a member’s login)' })
  @ApiConflictResponse({ description: 'LOGIN_ALREADY_LINKED' })
  @ApiUnprocessableEntityResponse({ description: 'UNKNOWN_MEMBER, UNKNOWN_SERVICE' })
  create(@Body() dto: CreateEmployeeDto): Promise<EmployeeResponseDto> {
    return this.employees.create(dto);
  }

  @Patch(':id')
  @RequirePermissions('employees.manage')
  @ApiOperation({ summary: 'Update a staff member; serviceIds replaces their skills' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEmployeeDto,
  ): Promise<EmployeeResponseDto> {
    return this.employees.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('employees.manage')
  @ApiOperation({ summary: 'Delete a staff member (soft delete)' })
  @ApiUnprocessableEntityResponse({ description: 'HAS_UPCOMING_APPOINTMENTS' })
  remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.employees.remove(id);
  }

  @Get(':id/schedule')
  @RequirePermissions('employees.view')
  @ApiOperation({ summary: 'Weekly roster rules and upcoming dated rules' })
  rules(@Param('id', ParseUUIDPipe) id: string): Promise<ShiftRuleResponseDto[]> {
    return this.schedule.rules(id);
  }

  @Put(':id/schedule')
  @RequirePermissions('employees.manage')
  @ApiOperation({ summary: 'Replace the weekly roster (weekdays left out are days off)' })
  @ApiUnprocessableEntityResponse({ description: 'OVERLAPPING_SHIFTS, INVALID_SHIFT' })
  setWeekly(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetWeeklyScheduleDto,
  ): Promise<ShiftRuleResponseDto[]> {
    return this.schedule.setWeekly(id, dto);
  }

  @Put(':id/schedule/:date')
  @RequirePermissions('employees.manage')
  @ApiOperation({
    summary: 'Set different hours on one date (replaces the weekly roster that day)',
  })
  setDated(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('date') date: string,
    @Body() dto: SetDatedScheduleDto,
  ): Promise<ShiftRuleResponseDto[]> {
    return this.schedule.setDated(id, date, dto);
  }

  @Delete(':id/schedule/:date')
  @RequirePermissions('employees.manage')
  @ApiOperation({ summary: 'Go back to the weekly roster on one date' })
  clearDated(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('date') date: string,
  ): Promise<ShiftRuleResponseDto[]> {
    return this.schedule.clearDated(id, date);
  }

  @Get(':id/leaves')
  @RequirePermissions('employees.view')
  @ApiOperation({ summary: 'Leave of a staff member, newest first' })
  leaves(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ListLeaveQuery,
  ): Promise<LeaveResponseDto[]> {
    return this.schedule.leaves(id, query);
  }

  @Post(':id/leaves')
  @RequirePermissions('employees.manage')
  @ApiOperation({ summary: 'Record leave' })
  addLeave(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateLeaveDto,
  ): Promise<LeaveResponseDto> {
    return this.schedule.addLeave(id, dto);
  }

  @Post(':id/leaves/:leaveId/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('employees.manage')
  @ApiOperation({ summary: 'Cancel leave (kept for history)' })
  cancelLeave(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('leaveId', ParseUUIDPipe) leaveId: string,
  ): Promise<LeaveResponseDto> {
    return this.schedule.cancelLeave(id, leaveId);
  }
}

@ApiTags('Staff')
@ApiBearerAuth('access-token')
@Controller()
export class RostersController {
  constructor(
    private readonly schedule: ScheduleService,
    private readonly attendance: AttendanceService,
  ) {}

  @Get('rosters')
  @RequirePermissions('employees.view')
  @ApiOperation({ summary: 'Working time per person per day at a branch (up to 31 days)' })
  roster(@Query() query: RosterQuery): Promise<RosterEntryDto[]> {
    return this.schedule.roster(query);
  }

  @Get('attendance')
  @RequirePermissions('employees.view')
  @ApiOperation({ summary: 'Clock-ins at a branch on a local date' })
  listAttendance(@Query() query: ListAttendanceQuery): Promise<AttendanceResponseDto[]> {
    return this.attendance.list(query);
  }

  @Post('attendance/clock-in')
  @RequirePermissions('attendance.record')
  @ApiOperation({ summary: 'Clock a staff member in (server time)' })
  @ApiConflictResponse({ description: 'ALREADY_CLOCKED_IN' })
  clockIn(@Body() dto: ClockInDto): Promise<AttendanceResponseDto> {
    return this.attendance.clockIn(dto);
  }

  @Post('attendance/clock-out')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('attendance.record')
  @ApiOperation({ summary: 'Clock a staff member out (server time)' })
  @ApiConflictResponse({ description: 'NOT_CLOCKED_IN' })
  clockOut(@Body() dto: ClockOutDto): Promise<AttendanceResponseDto> {
    return this.attendance.clockOut(dto);
  }
}
