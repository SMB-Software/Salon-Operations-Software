import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeEndpoint, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type {
  AppointmentOnlineBooking,
  BookingDeposit,
  OnlineBookingCreated,
  OnlineBookingSettings,
  OnlineBookingView,
  PublicBusiness,
  PublicCatalogue,
  PublicSlot,
} from '@salon/shared';
import type { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { Public } from '../auth/decorators/public.decorator.js';
import {
  RequireAnyPermission,
  RequirePermissions,
} from '../auth/decorators/require-permissions.decorator.js';
import { BookingDepositsService } from './booking-deposits.service.js';
import { BookingPaymentsService, type NoticeResult } from './booking-payments.service.js';
import {
  BookingTokenDto,
  ListDepositsQuery,
  PublicAvailabilityQuery,
  PublicBookingDto,
  PublicCatalogueQuery,
  RefundDepositDto,
  UpdateOnlineBookingSettingsDto,
} from './dto/online-booking.dto.js';
import { OnlineBookingSettingsService } from './online-booking-settings.service.js';
import { PublicBookingService } from './public-booking.service.js';

/** Reads of the public page: generous, a client clicks around. */
const BROWSE = { default: { limit: 120, ttl: 60_000 } };
/** Bookings and cancellations: a person makes a few, a bot many. */
const SUBMIT = { default: { limit: 10, ttl: 10 * 60_000 } };

@ApiTags('Online booking')
@ApiBearerAuth('access-token')
@Controller('online-booking')
export class OnlineBookingController {
  constructor(
    private readonly settings: OnlineBookingSettingsService,
    private readonly deposits: BookingDepositsService,
  ) {}

  @Get('settings')
  @RequireAnyPermission('settings.view', 'online-booking.manage')
  @ApiOperation({ summary: 'Online booking rules, the services offered and the booking link' })
  getSettings(): Promise<OnlineBookingSettings> {
    return this.settings.get();
  }

  @Put('settings')
  @RequirePermissions('online-booking.manage')
  @ApiOperation({
    summary: 'Change online booking rules (422 PAYMENTS_NOT_CONFIGURED, INVALID_DEPOSIT)',
  })
  updateSettings(@Body() dto: UpdateOnlineBookingSettingsDto): Promise<OnlineBookingSettings> {
    return this.settings.update(dto);
  }

  @Get('appointments/:appointmentId')
  @RequireAnyPermission('appointments.view', 'appointments.view-own')
  @ApiOperation({ summary: 'The online booking and deposit behind an appointment (null if none)' })
  forAppointment(
    @Param('appointmentId', ParseUUIDPipe) appointmentId: string,
  ): Promise<AppointmentOnlineBooking | null> {
    return this.deposits.forAppointment(appointmentId);
  }

  @Get('deposits')
  @RequirePermissions('sales.view')
  @ApiOperation({ summary: 'Deposits paid online (usable=true: what the till can still use)' })
  listDeposits(@Query() query: ListDepositsQuery): Promise<PaginatedResult<BookingDeposit>> {
    return this.deposits.list(query);
  }

  @Post('deposits/:id/refund')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('sales.refund')
  @ApiOperation({
    summary: 'Record that the unused part of a deposit was refunded through the provider',
  })
  refund(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RefundDepositDto,
  ): Promise<BookingDeposit> {
    return this.deposits.refund(id, dto);
  }
}

/**
 * The public booking page (no sign-in): rate-limited per address, and a
 * business that does not take bookings online answers 404 like an unknown one.
 */
@ApiTags('Online booking (public)')
@Controller('public/booking')
export class PublicBookingController {
  constructor(private readonly booking: PublicBookingService) {}

  @Public()
  @Throttle(BROWSE)
  @Get(':slug')
  @ApiOperation({ summary: "A business's booking page: branches, rules, deposit" })
  profile(@Param('slug') slug: string): Promise<PublicBusiness> {
    return this.booking.profile(slug);
  }

  @Public()
  @Throttle(BROWSE)
  @Get(':slug/services')
  @ApiOperation({ summary: 'Services offered online at a branch, with prices and staff' })
  services(
    @Param('slug') slug: string,
    @Query() query: PublicCatalogueQuery,
  ): Promise<PublicCatalogue> {
    return this.booking.catalogue(slug, query.branchId);
  }

  @Public()
  @Throttle(BROWSE)
  @Get(':slug/availability')
  @ApiOperation({ summary: 'Free start times on a date for the chosen services' })
  availability(
    @Param('slug') slug: string,
    @Query() query: PublicAvailabilityQuery,
  ): Promise<PublicSlot[]> {
    return this.booking.availability(slug, query);
  }

  @Public()
  @Throttle(SUBMIT)
  @Post(':slug/bookings')
  @ApiOperation({
    summary:
      'Book (409 SLOT_TAKEN; 422 OUTSIDE_BOOKING_WINDOW, NOT_OFFERED_ONLINE, TOO_MANY_BOOKINGS, INVALID_PHONE)',
  })
  book(@Param('slug') slug: string, @Body() dto: PublicBookingDto): Promise<OnlineBookingCreated> {
    return this.booking.book(slug, dto);
  }

  @Public()
  @Throttle(BROWSE)
  @Post('manage')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "A client's booking, from their private link (token in the body)" })
  open(@Body() dto: BookingTokenDto): Promise<OnlineBookingView> {
    return this.booking.open(dto.token);
  }

  @Public()
  @Throttle(SUBMIT)
  @Post('manage/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cancel from the private link (422 CANCELLATION_TOO_LATE)' })
  cancel(@Body() dto: BookingTokenDto): Promise<OnlineBookingView> {
    return this.booking.cancel(dto.token);
  }
}

/** Payment providers' server-to-server notices (signed; the only proof of payment). */
@ApiTags('Online booking (public)')
@Controller('webhooks/payments')
export class PaymentWebhooksController {
  constructor(private readonly payments: BookingPaymentsService) {}

  @Public()
  @Throttle({ default: { limit: 300, ttl: 60_000 } })
  @Post(':driver')
  @HttpCode(HttpStatus.OK)
  @ApiExcludeEndpoint()
  notice(
    @Param('driver') driver: string,
    @Body() body: Record<string, unknown>,
  ): Promise<NoticeResult> {
    return this.payments.notice(driver, body ?? {});
  }
}
