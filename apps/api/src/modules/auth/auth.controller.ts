import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { AcceptedResponse, MeResponse } from '@salon/shared';
import type { Request, Response } from 'express';
import { RequestContext } from '../../common/context/request-context.js';
import { AppConfigService } from '../../config/app-config.service.js';
import { AccountService } from '../users/identity/account.service.js';
import { InvitationsService } from '../users/invitations.service.js';
import { type IssuedTokens, AuthService } from './auth.service.js';
import { Authenticated } from './decorators/authenticated.decorator.js';
import { Public } from './decorators/public.decorator.js';
import {
  AcceptInviteDto,
  AcceptInvitePreviewDto,
  AcceptInviteResponseDto,
  AcceptedResponseDto,
  AuthTokenResponseDto,
  ChangePasswordDto,
  CompleteSignUpDto,
  EmailDto,
  InviteTokenDto,
  MeResponseDto,
  ResetPasswordDto,
  SignInDto,
  SignOutDto,
  SwitchTenantDto,
  UpdateProfileDto,
  VerifyEmailDto,
} from './dto/auth.dto.js';
import { AllowedOriginGuard } from './guards/allowed-origin.guard.js';
import {
  clearRefreshCookie,
  readCookie,
  refreshCookieName,
  setRefreshCookie,
} from './refresh-cookie.js';
import { SessionsService } from './sessions/sessions.service.js';

/** Tight limits for endpoints attackers would hammer (per client IP). */
const STRICT = { default: { limit: 10, ttl: 60_000 } };
const EMAILS = { default: { limit: 5, ttl: 60_000 } };

const CHECK_EMAIL: AcceptedResponse = {
  message: 'If the address can receive email from us, a message is on its way.',
};

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  private readonly secureCookie: boolean;

  constructor(
    private readonly auth: AuthService,
    private readonly accounts: AccountService,
    private readonly invitations: InvitationsService,
    private readonly sessions: SessionsService,
    config: AppConfigService,
  ) {
    this.secureCookie = config.get('AUTH_COOKIE_SECURE');
  }

  // --- Sessions ---------------------------------------------------------------

  @Post('sign-in')
  @Public()
  @Throttle(STRICT)
  @UseGuards(AllowedOriginGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Sign in with email and password',
    description:
      'Returns an access token and sets the refresh cookie. With exactly one business it is ' +
      'selected; with several, the last one used (or none: call switch-tenant).',
  })
  @ApiUnauthorizedResponse({ description: 'Invalid email or password (always the same message)' })
  @ApiTooManyRequestsResponse()
  async signIn(
    @Body() dto: SignInDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthTokenResponseDto> {
    return this.respond(res, await this.auth.signIn(dto.email, dto.password));
  }

  @Post('refresh')
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @UseGuards(AllowedOriginGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'New access token from the refresh cookie (rotates it; reuse revokes the session)',
  })
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthTokenResponseDto> {
    try {
      return this.respond(res, await this.auth.refresh(this.cookie(req)));
    } catch (error) {
      clearRefreshCookie(res, this.secureCookie);
      throw error;
    }
  }

  @Post('sign-out')
  @Public()
  @UseGuards(AllowedOriginGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'End this session (or every session) and clear the cookie' })
  @ApiNoContentResponse()
  async signOut(
    @Req() req: Request,
    @Body() dto: SignOutDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.signOut(this.cookie(req), dto.everywhere ?? false);
    clearRefreshCookie(res, this.secureCookie);
  }

  @Post('switch-tenant')
  @Authenticated()
  @ApiBearerAuth('access-token')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Make another of your businesses the active one' })
  switchTenant(@Body() dto: SwitchTenantDto): Promise<AuthTokenResponseDto> {
    return this.auth.switchTenant(dto.tenantId);
  }

  @Get('me')
  @Authenticated()
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'You: profile, businesses, permissions and branches' })
  me(): Promise<MeResponseDto> {
    return this.auth.me();
  }

  @Patch('me')
  @Authenticated()
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Update your name, phone or language' })
  updateMe(@Body() dto: UpdateProfileDto): Promise<MeResponse> {
    return this.auth.updateProfile(dto);
  }

  @Post('change-password')
  @Authenticated()
  @ApiBearerAuth('access-token')
  @Throttle(STRICT)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Change your password (signs out your other sessions)' })
  async changePassword(@Body() dto: ChangePasswordDto): Promise<void> {
    const principal = RequestContext.requirePrincipal();
    await this.accounts.changePassword(principal.userId, dto.currentPassword, dto.newPassword);
    await this.sessions.revokeAllForUser(principal.userId, 'PASSWORD_CHANGED', principal.sessionId);
  }

  // --- Sign-up ----------------------------------------------------------------

  @Post('sign-up')
  @Public()
  @Throttle(EMAILS)
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: 'Start sign-up: emails a link to finish creating the account',
    description: 'Always 202, whether or not the address already has an account.',
  })
  @ApiAcceptedResponse({ type: AcceptedResponseDto })
  async signUp(@Body() dto: EmailDto): Promise<AcceptedResponse> {
    await this.accounts.requestSignUp(dto.email);
    return CHECK_EMAIL;
  }

  @Post('sign-up/complete')
  @Public()
  @Throttle(STRICT)
  @UseGuards(AllowedOriginGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Finish sign-up from the emailed link; signs you in' })
  async completeSignUp(
    @Body() dto: CompleteSignUpDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthTokenResponseDto> {
    const user = await this.accounts.completeSignUp(dto.token, dto.fullName, dto.password);
    return this.respond(res, await this.auth.startSession(user.id, null));
  }

  // --- Invitations ------------------------------------------------------------

  @Post('accept-invite/preview')
  @Public()
  @Throttle(STRICT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Who invited you where, and whether you need to set a password' })
  previewInvite(@Body() dto: InviteTokenDto): Promise<AcceptInvitePreviewDto> {
    return this.invitations.preview(dto.token);
  }

  @Post('accept-invite')
  @Public()
  @Throttle(STRICT)
  @UseGuards(AllowedOriginGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Accept an invitation',
    description:
      'New people set their password and are signed in. People who already have an account ' +
      'join the business and then sign in as usual.',
  })
  async acceptInvite(
    @Body() dto: AcceptInviteDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AcceptInviteResponseDto> {
    const accepted = await this.invitations.accept(dto.token, dto);
    if (!accepted.newAccount) return { tenantName: accepted.tenantName, auth: null };
    const issued = await this.auth.startSession(accepted.user.id, accepted.tenantId);
    return { tenantName: accepted.tenantName, auth: this.respond(res, issued) };
  }

  // --- Email verification and password reset ------------------------------------

  @Post('verify-email')
  @Public()
  @Throttle(STRICT)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Confirm your email address from the emailed link' })
  verifyEmail(@Body() dto: VerifyEmailDto): Promise<void> {
    return this.accounts.verifyEmail(dto.token);
  }

  @Post('verify-email/resend')
  @Authenticated()
  @ApiBearerAuth('access-token')
  @Throttle(EMAILS)
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Send the email confirmation link again' })
  async resendVerification(): Promise<AcceptedResponse> {
    await this.accounts.sendEmailVerification(RequestContext.requirePrincipal().userId);
    return CHECK_EMAIL;
  }

  @Post('forgot-password')
  @Public()
  @Throttle(EMAILS)
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Email a password reset link. Always 202 (no account enumeration)' })
  @ApiAcceptedResponse({ type: AcceptedResponseDto })
  async forgotPassword(@Body() dto: EmailDto): Promise<AcceptedResponse> {
    await this.accounts.requestPasswordReset(dto.email);
    return CHECK_EMAIL;
  }

  @Post('reset-password')
  @Public()
  @Throttle(STRICT)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Set a new password from the emailed link (signs out everywhere)' })
  async resetPassword(@Body() dto: ResetPasswordDto): Promise<void> {
    const user = await this.accounts.resetPassword(dto.token, dto.password);
    await this.sessions.revokeAllForUser(user.id, 'PASSWORD_RESET');
  }

  // ------------------------------------------------------------------------------

  private cookie(req: Request): string | undefined {
    return readCookie(req, refreshCookieName(this.secureCookie));
  }

  private respond(res: Response, issued: IssuedTokens): AuthTokenResponseDto {
    if (issued.refreshToken) {
      setRefreshCookie(res, issued.refreshToken, this.secureCookie, this.sessions.refreshTtlMs);
    }
    // Token responses must never be cached by browsers or proxies.
    res.setHeader('Cache-Control', 'no-store');
    return issued.body;
  }
}
