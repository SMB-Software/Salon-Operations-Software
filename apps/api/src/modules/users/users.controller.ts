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
import {
  InviteMemberDto,
  ListMembersQuery,
  MemberResponseDto,
  UpdateMemberAccessDto,
} from './dto/member.dto.js';
import { InvitationsService } from './invitations.service.js';
import { MembersService } from './members.service.js';

/**
 * Team members of the active business. `:userId` is the person's user id;
 * membership is implied by the active tenant.
 */
@ApiTags('Team')
@ApiBearerAuth('access-token')
@Controller('users')
export class UsersController {
  constructor(
    private readonly members: MembersService,
    private readonly invitations: InvitationsService,
  ) {}

  @Get()
  @RequirePermissions('users.view')
  @ApiOperation({ summary: 'Members and pending invitations (search: name, email)' })
  list(@Query() query: ListMembersQuery) {
    return this.members.list(query);
  }

  @Get(':userId')
  @RequirePermissions('users.view')
  @ApiOperation({ summary: 'One member' })
  get(@Param('userId', ParseUUIDPipe) userId: string): Promise<MemberResponseDto> {
    return this.members.get(userId);
  }

  @Post('invitations')
  @RequirePermissions('users.manage')
  @ApiOperation({ summary: 'Invite someone by email with roles and branch access' })
  @ApiConflictResponse({ description: 'ALREADY_MEMBER, ALREADY_INVITED' })
  invite(@Body() dto: InviteMemberDto): Promise<MemberResponseDto> {
    return this.invitations.invite(dto);
  }

  @Post('invitations/:userId/resend')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('users.manage')
  @ApiOperation({ summary: 'Send a new invitation link (the old one stops working)' })
  resend(@Param('userId', ParseUUIDPipe) userId: string): Promise<MemberResponseDto> {
    return this.invitations.resend(userId);
  }

  @Delete('invitations/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('users.manage')
  @ApiOperation({ summary: 'Cancel a pending invitation' })
  revoke(@Param('userId', ParseUUIDPipe) userId: string): Promise<void> {
    return this.invitations.revoke(userId);
  }

  @Patch(':userId')
  @RequirePermissions('users.manage')
  @ApiOperation({ summary: "Change a member's roles and branch access" })
  @ApiUnprocessableEntityResponse({ description: 'LAST_OWNER, SELF_CHANGE, NO_BRANCHES' })
  update(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: UpdateMemberAccessDto,
  ): Promise<MemberResponseDto> {
    return this.members.updateAccess(userId, dto);
  }

  @Post(':userId/suspend')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('users.manage')
  @ApiOperation({ summary: 'Block a member from this business (their account stays)' })
  @ApiUnprocessableEntityResponse({ description: 'LAST_OWNER, SELF_CHANGE' })
  suspend(@Param('userId', ParseUUIDPipe) userId: string): Promise<MemberResponseDto> {
    return this.members.suspend(userId);
  }

  @Post(':userId/reactivate')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('users.manage')
  @ApiOperation({ summary: 'Restore a suspended member' })
  reactivate(@Param('userId', ParseUUIDPipe) userId: string): Promise<MemberResponseDto> {
    return this.members.reactivate(userId);
  }

  @Delete(':userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('users.manage')
  @ApiOperation({ summary: 'Remove a member from this business' })
  @ApiUnprocessableEntityResponse({ description: 'LAST_OWNER, SELF_CHANGE' })
  remove(@Param('userId', ParseUUIDPipe) userId: string): Promise<void> {
    return this.members.remove(userId);
  }
}
