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
import {
  RequireAnyPermission,
  RequirePermissions,
} from '../auth/decorators/require-permissions.decorator.js';
import { AppointmentsService } from './appointments.service.js';
import { AvailabilityService } from './availability.service.js';
import {
  type AppointmentResponseDto,
  AvailabilityQueryDto,
  type AvailabilitySlotDto,
  CalendarQuery,
  type CalendarResponseDto,
  CancelAppointmentDto,
  CreateAppointmentDto,
  ListAppointmentsQuery,
  RescheduleAppointmentDto,
  type StatusChangeResponseDto,
  UpdateAppointmentDto,
  type VisitStatsResponseDto,
} from './dto/appointment.dto.js';

const SLOT_CONFLICT = 'SLOT_TAKEN, RESOURCE_TAKEN, STALE_APPOINTMENT, APPOINTMENT_LOCKED';
const AVAILABILITY_RULES =
  'BRANCH_CLOSED, OUTSIDE_BUSINESS_HOURS, EMPLOYEE_NOT_WORKING, EMPLOYEE_NOT_QUALIFIED, ' +
  'UNKNOWN_SERVICE, UNKNOWN_EMPLOYEE, UNKNOWN_CUSTOMER, CUSTOMER_REQUIRED';

@ApiTags('Appointments')
@ApiBearerAuth('access-token')
@Controller('appointments')
export class AppointmentsController {
  constructor(
    private readonly appointments: AppointmentsService,
    private readonly availability: AvailabilityService,
  ) {}

  @Get()
  @RequireAnyPermission('appointments.view', 'appointments.view-own')
  @ApiOperation({
    summary: 'Appointments (filters: branch, client, staff, status, local date range)',
  })
  list(@Query() query: ListAppointmentsQuery) {
    return this.appointments.list(query);
  }

  @Get('calendar')
  @RequireAnyPermission('appointments.view', 'appointments.view-own')
  @ApiOperation({
    summary: 'Calendar data for a branch: staff, working time, opening hours, appointments',
  })
  calendar(@Query() query: CalendarQuery): Promise<CalendarResponseDto> {
    return this.appointments.calendar(query);
  }

  @Post('availability')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('appointments.create')
  @ApiOperation({
    summary: 'Start times when these services can be done back to back (15-minute steps)',
  })
  searchAvailability(@Body() dto: AvailabilityQueryDto): Promise<AvailabilitySlotDto[]> {
    return this.availability.search(dto);
  }

  @Get(':id')
  @RequireAnyPermission('appointments.view', 'appointments.view-own')
  @ApiOperation({ summary: 'One appointment' })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<AppointmentResponseDto> {
    return this.appointments.get(id);
  }

  @Get(':id/history')
  @RequireAnyPermission('appointments.view', 'appointments.view-own')
  @ApiOperation({ summary: 'Status changes, oldest first' })
  history(@Param('id', ParseUUIDPipe) id: string): Promise<StatusChangeResponseDto[]> {
    return this.appointments.history(id);
  }

  @Post()
  @RequirePermissions('appointments.create')
  @ApiOperation({ summary: 'Book an appointment or a walk-in (source WALK_IN checks in at once)' })
  @ApiConflictResponse({ description: SLOT_CONFLICT })
  @ApiUnprocessableEntityResponse({ description: AVAILABILITY_RULES })
  create(@Body() dto: CreateAppointmentDto): Promise<AppointmentResponseDto> {
    return this.appointments.create(dto);
  }

  @Patch(':id')
  @RequirePermissions('appointments.update')
  @ApiOperation({ summary: 'Change client, notes or services (needs expectedUpdatedAt)' })
  @ApiConflictResponse({ description: SLOT_CONFLICT })
  @ApiUnprocessableEntityResponse({ description: AVAILABILITY_RULES })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAppointmentDto,
  ): Promise<AppointmentResponseDto> {
    return this.appointments.update(id, dto);
  }

  @Post(':id/reschedule')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('appointments.update')
  @ApiOperation({ summary: 'Move the appointment (calendar drag), optionally to another person' })
  @ApiConflictResponse({ description: SLOT_CONFLICT })
  @ApiUnprocessableEntityResponse({ description: AVAILABILITY_RULES })
  reschedule(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RescheduleAppointmentDto,
  ): Promise<AppointmentResponseDto> {
    return this.appointments.reschedule(id, dto);
  }

  @Post(':id/confirm')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('appointments.update')
  @ApiOperation({ summary: 'Mark as confirmed by the client' })
  @ApiConflictResponse({ description: 'INVALID_TRANSITION' })
  confirm(@Param('id', ParseUUIDPipe) id: string): Promise<AppointmentResponseDto> {
    return this.appointments.transition(id, 'CONFIRMED');
  }

  @Post(':id/check-in')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('appointments.update')
  @ApiOperation({ summary: 'The client has arrived' })
  @ApiConflictResponse({ description: 'INVALID_TRANSITION' })
  checkIn(@Param('id', ParseUUIDPipe) id: string): Promise<AppointmentResponseDto> {
    return this.appointments.transition(id, 'CHECKED_IN');
  }

  @Post(':id/start')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('appointments.update')
  @ApiOperation({ summary: 'Service has started' })
  @ApiConflictResponse({ description: 'INVALID_TRANSITION' })
  start(@Param('id', ParseUUIDPipe) id: string): Promise<AppointmentResponseDto> {
    return this.appointments.transition(id, 'IN_SERVICE');
  }

  @Post(':id/complete')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('appointments.update')
  @ApiOperation({ summary: 'Service is finished (ready for checkout in Phase 3)' })
  @ApiConflictResponse({ description: 'INVALID_TRANSITION' })
  complete(@Param('id', ParseUUIDPipe) id: string): Promise<AppointmentResponseDto> {
    return this.appointments.transition(id, 'COMPLETED');
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('appointments.cancel')
  @ApiOperation({ summary: 'Cancel; the time becomes free again' })
  @ApiConflictResponse({ description: 'INVALID_TRANSITION' })
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelAppointmentDto,
  ): Promise<AppointmentResponseDto> {
    return this.appointments.transition(id, 'CANCELLED', dto.reason);
  }

  @Post(':id/no-show')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('appointments.cancel')
  @ApiOperation({ summary: 'The client did not come; the time becomes free again' })
  @ApiConflictResponse({ description: 'INVALID_TRANSITION' })
  @ApiUnprocessableEntityResponse({ description: 'NOT_STARTED_YET' })
  noShow(@Param('id', ParseUUIDPipe) id: string): Promise<AppointmentResponseDto> {
    return this.appointments.transition(id, 'NO_SHOW');
  }
}

/** Appointment figures on a client's profile (owned here: they are appointment data). */
@ApiTags('Clients')
@ApiBearerAuth('access-token')
@Controller('customers')
export class CustomerVisitsController {
  constructor(private readonly appointments: AppointmentsService) {}

  @Get(':id/visit-stats')
  @RequirePermissions('customers.view')
  @ApiOperation({ summary: 'Visits, no-shows, cancellations, last and next appointment' })
  visitStats(@Param('id', ParseUUIDPipe) id: string): Promise<VisitStatsResponseDto> {
    return this.appointments.visitStats(id);
  }
}
