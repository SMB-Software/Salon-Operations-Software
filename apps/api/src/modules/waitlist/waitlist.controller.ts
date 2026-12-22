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
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { WaitlistEntry } from '@salon/shared';
import type { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { Public } from '../auth/decorators/public.decorator.js';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator.js';
import { PublicWaitlistDto } from '../online-booking/dto/online-booking.dto.js';
import { CreateWaitlistEntryDto, ListWaitlistQuery } from './dto/waitlist.dto.js';
import { type WaitlistJoined, WaitlistService } from './waitlist.service.js';

@ApiTags('Waitlist')
@ApiBearerAuth('access-token')
@Controller('waitlist')
export class WaitlistController {
  constructor(private readonly waitlist: WaitlistService) {}

  @Get()
  @RequirePermissions('appointments.view')
  @ApiOperation({ summary: 'Waitlist entries (default: still waiting or told a time opened)' })
  list(@Query() query: ListWaitlistQuery): Promise<PaginatedResult<WaitlistEntry>> {
    return this.waitlist.list(query);
  }

  @Post()
  @RequirePermissions('appointments.create')
  @ApiOperation({ summary: 'Put a client on the waitlist (409 ALREADY_WAITLISTED)' })
  create(@Body() dto: CreateWaitlistEntryDto): Promise<WaitlistEntry> {
    return this.waitlist.create(dto);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('appointments.create')
  @ApiOperation({ summary: 'Take a client off the waitlist' })
  cancel(@Param('id', ParseUUIDPipe) id: string): Promise<WaitlistEntry> {
    return this.waitlist.cancel(id);
  }
}

@ApiTags('Online booking (public)')
@Controller('public/booking')
export class PublicWaitlistController {
  constructor(private readonly waitlist: WaitlistService) {}

  @Public()
  @Throttle({ default: { limit: 10, ttl: 10 * 60_000 } })
  @Post(':slug/waitlist')
  @ApiOperation({ summary: 'Join the waitlist for a full day (409 ALREADY_WAITLISTED)' })
  join(@Param('slug') slug: string, @Body() dto: PublicWaitlistDto): Promise<WaitlistJoined> {
    return this.waitlist.joinOnline(slug, dto);
  }
}
