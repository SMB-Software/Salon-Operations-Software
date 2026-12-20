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
import type { PaginatedResult } from '../../common/dto/pagination.dto.js';
import {
  RequireAnyPermission,
  RequirePermissions,
} from '../auth/decorators/require-permissions.decorator.js';
import {
  CancelMembershipDto,
  CreateMembershipPlanDto,
  type CustomerMembershipResponseDto,
  ListCustomerMembershipsQuery,
  ListMembershipPlansQuery,
  type MembershipPlanResponseDto,
  UpdateMembershipPlanDto,
} from './dto/memberships.dto.js';
import { MembershipsService } from './memberships.service.js';

@ApiTags('Memberships')
@ApiBearerAuth('access-token')
@Controller('membership-plans')
export class MembershipPlansController {
  constructor(private readonly memberships: MembershipsService) {}

  @Get()
  @RequireAnyPermission('memberships.view', 'sales.create')
  @ApiOperation({ summary: 'Membership plans (the till lists active ones)' })
  list(@Query() query: ListMembershipPlansQuery): Promise<MembershipPlanResponseDto[]> {
    return this.memberships.listPlans(query);
  }

  @Post()
  @RequirePermissions('memberships.manage')
  @ApiOperation({ summary: 'Create a plan' })
  @ApiConflictResponse({ description: 'PLAN_NAME_TAKEN' })
  create(@Body() dto: CreateMembershipPlanDto): Promise<MembershipPlanResponseDto> {
    return this.memberships.createPlan(dto);
  }

  @Patch(':id')
  @RequirePermissions('memberships.manage')
  @ApiOperation({
    summary: 'Change or retire a plan (memberships already sold keep their price and discount)',
  })
  @ApiConflictResponse({ description: 'PLAN_NAME_TAKEN' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMembershipPlanDto,
  ): Promise<MembershipPlanResponseDto> {
    return this.memberships.updatePlan(id, dto);
  }
}

@ApiTags('Memberships')
@ApiBearerAuth('access-token')
@Controller('customer-memberships')
export class CustomerMembershipsController {
  constructor(private readonly memberships: MembershipsService) {}

  @Get()
  @RequireAnyPermission('memberships.view', 'sales.create')
  @ApiOperation({ summary: 'Memberships clients hold (current=true: discounts that apply today)' })
  list(
    @Query() query: ListCustomerMembershipsQuery,
  ): Promise<PaginatedResult<CustomerMembershipResponseDto>> {
    return this.memberships.list(query);
  }

  @Get(':id')
  @RequirePermissions('memberships.view')
  @ApiOperation({ summary: "A client's membership" })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<CustomerMembershipResponseDto> {
    return this.memberships.get(id);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('memberships.manage')
  @ApiOperation({ summary: 'End a membership now (refund the sale to pay money back)' })
  @ApiUnprocessableEntityResponse({ description: 'MEMBERSHIP_NOT_ACTIVE' })
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelMembershipDto,
  ): Promise<CustomerMembershipResponseDto> {
    return this.memberships.cancel(id, dto);
  }
}
