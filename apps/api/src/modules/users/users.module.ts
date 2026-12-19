import { Module } from '@nestjs/common';
import { AccessControlModule } from '../access-control/access-control.module.js';
import { BranchesModule } from '../branches/branches.module.js';
import { AccountService } from './identity/account.service.js';
import { IdentityService } from './identity/identity.service.js';
import { PasswordService } from './identity/password.service.js';
import { VerificationTokensService } from './identity/verification-tokens.service.js';
import { InvitationsService } from './invitations.service.js';
import { MembersService } from './members.service.js';
import { UsersController } from './users.controller.js';

/**
 * People: global identities (users, verification_tokens — system connection)
 * and tenant memberships (tenant_memberships, membership_branches — RLS).
 * Depends on access-control, branches, audit and mail. The auth module builds
 * sign-in and the emailed-link flows on top of the services exported here.
 */
@Module({
  imports: [AccessControlModule, BranchesModule],
  controllers: [UsersController],
  providers: [
    IdentityService,
    AccountService,
    PasswordService,
    VerificationTokensService,
    MembersService,
    InvitationsService,
  ],
  exports: [IdentityService, AccountService, PasswordService, InvitationsService, MembersService],
})
export class UsersModule {}
