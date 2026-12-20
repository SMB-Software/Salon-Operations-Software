import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import {
  RequireAnyPermission,
  RequirePermissions,
} from '../auth/decorators/require-permissions.decorator.js';
import {
  AdjustPointsDto,
  LoyaltyAccountQuery,
  type LoyaltyAccountResponseDto,
  type LoyaltyProgramResponseDto,
  UpdateLoyaltyProgramDto,
} from './dto/loyalty.dto.js';
import { LoyaltyService } from './loyalty.service.js';

@ApiTags('Loyalty')
@ApiBearerAuth('access-token')
@Controller('loyalty')
export class LoyaltyController {
  constructor(private readonly loyalty: LoyaltyService) {}

  @Get('program')
  @RequireAnyPermission('loyalty.view', 'sales.create')
  @ApiOperation({ summary: 'The loyalty programme (defaults, switched off, until set up)' })
  program(): Promise<LoyaltyProgramResponseDto> {
    return this.loyalty.getProgram();
  }

  @Put('program')
  @RequirePermissions('loyalty.manage')
  @ApiOperation({
    summary:
      'Set up the programme. Switching it on adds a "Loyalty points" payment method; off hides it',
  })
  updateProgram(@Body() dto: UpdateLoyaltyProgramDto): Promise<LoyaltyProgramResponseDto> {
    return this.loyalty.updateProgram(dto);
  }

  @Get('customers/:customerId')
  @RequireAnyPermission('loyalty.view', 'sales.create')
  @ApiOperation({ summary: "A client's points: the balance (Σ of the ledger) and latest entries" })
  account(
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @Query() query: LoyaltyAccountQuery,
  ): Promise<LoyaltyAccountResponseDto> {
    return this.loyalty.account(customerId, query);
  }

  @Post('customers/:customerId/adjustments')
  @RequirePermissions('loyalty.manage')
  @ApiOperation({ summary: 'Add or take away points by hand, with a reason' })
  @ApiUnprocessableEntityResponse({ description: 'NOT_ENOUGH_POINTS, UNKNOWN_CUSTOMER' })
  adjust(
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @Body() dto: AdjustPointsDto,
  ): Promise<LoyaltyAccountResponseDto> {
    return this.loyalty.adjust(customerId, dto);
  }
}
