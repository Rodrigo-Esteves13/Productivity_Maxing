import {
  AVATAR_MAX_SIZE_BYTES,
  AVATAR_UPLOADS_PER_MINUTE,
  singleFileUpload,
} from '../common/upload-limits';
import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Delete,
  Param,
  Req,
  Res,
  UseGuards,
  UseFilters,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import 'multer';
import type { Request, Response } from 'express';
import { Role, SessionRevokeReason } from '@prisma/client';
import { AuthService } from './auth.service';
import { UserSessionsService } from './services/user-sessions.service';
import { SessionCookieService } from './services/session-cookie.service';
import { ProfileService } from './services/profile.service';
import { isAllowedRefreshOrigin } from './refresh-origin.util';
import {
  REFRESH_IP_CEILING_PER_MINUTE,
  REFRESH_REQUESTS_PER_MINUTE,
  SESSION_REVOKE_OTHERS_REQUESTS_PER_MINUTE,
  SESSION_REVOKE_REQUESTS_PER_MINUTE,
} from './dto/auth-limits';
import {
  API_KEY_CREATE_REQUESTS_PER_MINUTE,
  FORGOT_PASSWORD_REQUESTS_PER_MINUTE,
  LOGIN_REQUESTS_PER_MINUTE,
  PASSWORD_LINK_REQUESTS_PER_MINUTE,
  REGISTER_REQUESTS_PER_MINUTE,
  RESEND_VERIFICATION_REQUESTS_PER_MINUTE,
  RESET_PASSWORD_REQUESTS_PER_MINUTE,
  SET_PASSWORD_REQUESTS_PER_MINUTE,
  TWO_FACTOR_LOGIN_REQUESTS_PER_MINUTE,
  TWO_FACTOR_MANAGE_REQUESTS_PER_MINUTE,
  VERIFY_EMAIL_REQUESTS_PER_MINUTE,
} from './auth.constants';
import { RegisterDto } from './dto/register.dto';
import { RenameApiKeyDto } from './dto/rename-api-key.dto';
import { LoginDto } from './dto/login.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResendVerificationDto, VerifyEmailDto } from './dto/verify-email.dto';
import {
  CompletePasswordLinkDto,
  CompletePasswordResetDto,
} from './dto/password-link.dto';
import { TwoFactorCodeDto, TwoFactorLoginDto } from './dto/two-factor.dto';
import { SkipCsrf } from '../common/decorators/skip-csrf.decorator';
import { SetPasswordDto } from './dto/set-password.dto';
import { CreateApiKeyDto } from './dto/create-api-key.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { GoogleAuthGuard } from './guards/google-auth.guard';
import { GoogleLinkGuard } from './guards/google-link.guard';
import { GoogleCalendarLinkGuard } from './guards/google-calendar-link.guard';
import { GithubAuthGuard } from './guards/github-auth.guard';
import { GithubLinkGuard } from './guards/github-link.guard';
import { DiscordAuthGuard } from './guards/discord-auth.guard';
import { DiscordLinkGuard } from './guards/discord-link.guard';
import { OAuthConflictRedirectFilter } from './filters/oauth-conflict-redirect.filter';
import { CurrentUser } from './decorators/current-user.decorator';
import type { AuthenticatedUser } from './interfaces/authenticated-user.interface';
import { getFrontendUrl } from '../config/app.config';
import {
  ThrottleIpCeiling,
  perMinute,
  perMinuteTrackedBy,
} from '../common/throttle.util';
import { refreshThrottleTracker } from './refresh-throttle.tracker';

// Frontend origin accepted on POST /auth/refresh (see refresh-origin.util).
const FRONTEND_URL = getFrontendUrl();

// Thin controller: session and cookie rules live in SessionCookieService and
// the profile shape in ProfileService.
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly userSessions: UserSessionsService,
    private readonly sessionCookies: SessionCookieService,
    private readonly profiles: ProfileService,
  ) {}

  // EMAIL + PASSWORD
  // Coexists with OAuth: creates/authenticates a User with a local password and
  // establishes the session via an HttpOnly cookie (Design B) instead of returning
  // the token in the response body.

  // The global ThrottlerGuard (100 requests/min per IP) is not enough to protect
  // against credential brute force - it leaves plenty of room to test small
  // wordlists. These tighter limits apply specifically to these routes, on top of
  // the global guard.
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @Throttle(perMinute(REGISTER_REQUESTS_PER_MINUTE))
  async register(
    @Body() dto: RegisterDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const outcome = await this.authService.registerWithPassword(dto);
    // Email of an account that does not have a password yet: the link to add one
    // went to the owner's inbox, there is no session here.
    if (outcome.kind === 'password-link-sent') {
      return { passwordLinkSent: true as const, email: outcome.email };
    }
    const { user } = outcome;
    // With REQUIRE_EMAIL_VERIFICATION on there is no session until the email is
    // verified: the link has already been sent (see PasswordAuthService). With the
    // flag off this is never true and the flow is the usual one.
    if (this.authService.needsEmailVerification(user)) {
      return { requiresEmailVerification: true as const, email: user.email };
    }
    return this.sessionCookies.establishSession(user, req, res);
  }

  // Link of the verification email. Public and WITHOUT CSRF on purpose: the signed
  // token in the body is the only credential (it does not depend on any cookie
  // session, and whoever clicks the email may not even have a session in this
  // browser). Only marks the email of the token itself as verified - never opens a
  // session.
  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  @SkipCsrf()
  @Throttle(perMinute(VERIFY_EMAIL_REQUESTS_PER_MINUTE))
  async verifyEmail(@Body() dto: VerifyEmailDto) {
    const { email } = await this.authService.verifyEmail(dto.token);
    return { verified: true, email };
  }

  // Link of the "add password" email (see PasswordLinkService). Public and WITHOUT
  // CSRF for the same reason as verify-email: the signed token in the body is the
  // only credential. Creates the password but does not open a session (the login
  // that follows goes through 2FA as always).
  @Post('password-link')
  @HttpCode(HttpStatus.OK)
  @SkipCsrf()
  @Throttle(perMinute(PASSWORD_LINK_REQUESTS_PER_MINUTE))
  async completePasswordLink(@Body() dto: CompletePasswordLinkDto) {
    const { email } = await this.authService.completePasswordLink(
      dto.token,
      dto.password,
    );
    return { linked: true as const, email };
  }

  // Link resend. Always a generic response, whether the account exists or not.
  @Post('resend-verification')
  @HttpCode(HttpStatus.OK)
  @SkipCsrf()
  @Throttle(perMinute(RESEND_VERIFICATION_REQUESTS_PER_MINUTE))
  async resendVerification(@Body() dto: ResendVerificationDto) {
    await this.authService.resendVerificationEmail(dto.email);
    return {
      message:
        'If an account with that email is waiting for verification, a new link has been sent.',
    };
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle(perMinute(LOGIN_REQUESTS_PER_MINUTE))
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const user = await this.authService.loginWithPassword(
      dto.email,
      dto.password,
    );
    // 2FA (only with TWO_FACTOR_ENABLED=true AND the account having enabled it):
    // instead of a session it returns a short token; the code goes to
    // POST /auth/2fa/login.
    if (this.authService.requiresTwoFactor(user)) {
      return {
        requiresTwoFactor: true as const,
        twoFactorToken: this.authService.createTwoFactorChallenge(user),
      };
    }
    return this.sessionCookies.establishSession(user, req, res);
  }

  // Second login step with 2FA (email+password and OAuth). Public and without CSRF
  // like login: the credential is the challenge token + the code.
  @Post('2fa/login')
  @HttpCode(HttpStatus.OK)
  @SkipCsrf()
  @Throttle(perMinute(TWO_FACTOR_LOGIN_REQUESTS_PER_MINUTE))
  async twoFactorLogin(
    @Body() dto: TwoFactorLoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const user = await this.authService.completeTwoFactorLogin(
      dto.token,
      dto.code,
      { ip: req.ip, userAgent: req.headers['user-agent'] },
    );
    return this.sessionCookies.establishSession(user, req, res);
  }

  @Get('2fa/status')
  @UseGuards(JwtAuthGuard)
  twoFactorStatus(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.twoFactorStatus(user.id);
  }

  @Post('2fa/setup')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @Throttle(perMinute(TWO_FACTOR_MANAGE_REQUESTS_PER_MINUTE))
  beginTwoFactorSetup(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.beginTwoFactorSetup(user.id);
  }

  @Post('2fa/confirm')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @Throttle(perMinute(TWO_FACTOR_MANAGE_REQUESTS_PER_MINUTE))
  confirmTwoFactorSetup(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: TwoFactorCodeDto,
  ) {
    return this.authService.confirmTwoFactorSetup(user.id, dto.code);
  }

  @Post('2fa/disable')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @Throttle(perMinute(TWO_FACTOR_MANAGE_REQUESTS_PER_MINUTE))
  async disableTwoFactor(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: TwoFactorCodeDto,
  ) {
    await this.authService.disableTwoFactor(user.id, dto.code);
    return { enabled: false };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    // Signing out revokes the session of THIS device on the server (it does not just
    // delete the browser cookies): a cookie copied earlier stops working, and the
    // other devices keep their session (to end those there is "Sign out all other
    // devices" on the Devices page).
    await this.sessionCookies.endCurrentDevice(req, res);
    return { message: 'Logged out.' };
  }

  // Renews the session: swaps the refresh token (cookie restricted to this route)
  // for a new one and issues a new access JWT. The token rotates on every use and
  // reuse of an old token revokes the session (see UserSessionsService.rotate).
  // CSRF: see refresh-origin.util.ts (double-submit does not work here, the
  // frontend may not have the CSRF token).
  // Rate limit per device session (cookie with a valid HMAC; otherwise per IP),
  // with a wide per-IP ceiling: see refresh-throttle.tracker.ts.
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @SkipCsrf()
  @Throttle(
    perMinuteTrackedBy(REFRESH_REQUESTS_PER_MINUTE, refreshThrottleTracker),
  )
  @ThrottleIpCeiling(REFRESH_IP_CEILING_PER_MINUTE)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!isAllowedRefreshOrigin(req.headers.origin, FRONTEND_URL)) {
      throw new ForbiddenException('Invalid request origin.');
    }
    return await this.sessionCookies.refreshSession(req, res);
  }

  // PER-DEVICE SESSIONS (Devices page)
  // Literal routes before /sessions/:id.

  @Get('sessions')
  @UseGuards(JwtAuthGuard)
  listSessions(@CurrentUser() user: AuthenticatedUser) {
    return this.userSessions.list(user.id, user.sessionId);
  }

  // Ends all other sessions: bumps tokenVersion (the global switch, which also
  // catches old JWTs without `sid`) and this device continues with a new token.
  @Post('sessions/revoke-others')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @Throttle(perMinute(SESSION_REVOKE_OTHERS_REQUESTS_PER_MINUTE))
  async revokeOtherSessions(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.sessionCookies.keepOnlyCurrentDevice(
      user,
      req,
      res,
      SessionRevokeReason.SIGNED_OUT_OTHERS,
    );
    return { message: 'Signed out of all other devices.' };
  }

  // Revokes a session of the user themselves. The userId goes in the where (see
  // UserSessionsService.revoke): another person's id gives 404, the same as an id
  // that does not exist, so as not to confirm that it exists.
  @Delete('sessions/:id')
  @UseGuards(JwtAuthGuard)
  @Throttle(perMinute(SESSION_REVOKE_REQUESTS_PER_MINUTE))
  async revokeSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) sessionId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const revoked = await this.userSessions.revoke(
      user.id,
      sessionId,
      SessionRevokeReason.REVOKED_BY_USER,
    );
    if (!revoked) {
      throw new NotFoundException('Session not found.');
    }
    // Revoking your own session is equivalent to signing out here.
    if (sessionId === user.sessionId) {
      this.sessionCookies.clearSessionCookies(res);
    }
    return { message: 'Session revoked.' };
  }

  // Public (no session required) - asks Supabase to send the recovery email. The
  // response is always the same generic message, whether the email exists or not,
  // so as not to give hints to anyone trying to enumerate accounts.
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @Throttle(perMinute(FORGOT_PASSWORD_REQUESTS_PER_MINUTE))
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    await this.authService.forgotPassword(dto.email);
    return {
      message:
        'If an account with that email exists, a password reset link has been sent.',
    };
  }

  // Public: called by the /reset-password page with the access token of the Supabase
  // recovery session (validated on the server). Changes the password and ends all
  // sessions of the account, like PATCH /auth/me/password (E-02).
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @Throttle(perMinute(RESET_PASSWORD_REQUESTS_PER_MINUTE))
  async completePasswordReset(@Body() dto: CompletePasswordResetDto) {
    await this.authService.completePasswordReset(dto.accessToken, dto.password);
    return { message: 'Password updated successfully.' };
  }

  // Called by the frontend right after an OAuth redirect (the cookie was already set
  // by the backend on that redirect, but the body of a redirect cannot carry the
  // csrfToken - so the frontend asks for it here, already authenticated by the
  // cookie that just arrived).
  // Called by the frontend right after an OAuth redirect, and also on app startup to
  // check whether the session is still valid. Always returns 200 (never 401) - "you
  // are not authenticated" is a normal state here, not an error, and a 401 made
  // DevTools show a red line every time the app started without a session.
  @Get('csrf')
  refreshCsrf(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.sessionCookies.resumeSession(req, res);
  }

  // GOOGLE

  // Normal login: redirects to the Google consent screen.
  @Get('google')
  @UseGuards(GoogleAuthGuard)
  googleLogin() {
    // never runs - the Guard intercepts and redirects before getting here
  }

  // Google callback. GoogleStrategy already decides on its own, based on the
  // presence (or not) of ?state=, whether this is a normal login or an account
  // link, and returns the right User in req.user.
  @Get('google/callback')
  @UseGuards(GoogleAuthGuard)
  @UseFilters(OAuthConflictRedirectFilter)
  googleCallback(@Req() req: Request, @Res() res: Response) {
    return this.sessionCookies.issueSessionAndRedirect(req, res);
  }

  // Link a Google account to an already authenticated user (needs a valid cookie
  // session). GoogleLinkGuard generates the signed state and injects it into the
  // authorization request to Google.
  @Get('google/link')
  @UseGuards(JwtAuthGuard, GoogleLinkGuard)
  googleLink() {
    // same, never runs
  }

  // Link (or re-authorize with an extra scope) Google Calendar access. Distinct
  // from /auth/google/link: this one also requests the calendar.app.created scope.
  // See GoogleCalendarLinkGuard. (Issue #34)
  @Get('google/link-calendar')
  @UseGuards(JwtAuthGuard, GoogleCalendarLinkGuard)
  googleLinkCalendar() {
    // never runs - the Guard intercepts and redirects before getting here
  }

  // Issue #38: revokes Calendar access (keeps Google login intact, only removes the
  // refreshToken/scope from the Identity).
  @Delete('google/calendar')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async disconnectGoogleCalendar(@CurrentUser() user: AuthenticatedUser) {
    await this.authService.disconnectGoogleCalendar(user.id);
    return { message: 'Google Calendar disconnected.' };
  }

  // GITHUB

  @Get('github')
  @UseGuards(GithubAuthGuard)
  githubLogin() {}

  @Get('github/callback')
  @UseGuards(GithubAuthGuard)
  @UseFilters(OAuthConflictRedirectFilter)
  githubCallback(@Req() req: Request, @Res() res: Response) {
    return this.sessionCookies.issueSessionAndRedirect(req, res);
  }

  @Get('github/link')
  @UseGuards(JwtAuthGuard, GithubLinkGuard)
  githubLink() {}

  // DISCORD

  @Get('discord')
  @UseGuards(DiscordAuthGuard)
  discordLogin() {}

  @Get('discord/callback')
  @UseGuards(DiscordAuthGuard)
  @UseFilters(OAuthConflictRedirectFilter)
  discordCallback(@Req() req: Request, @Res() res: Response) {
    return this.sessionCookies.issueSessionAndRedirect(req, res);
  }

  @Get('discord/link')
  @UseGuards(JwtAuthGuard, DiscordLinkGuard)
  discordLink() {}

  // CURRENT SESSION

  // Returns the profile of the current user. Also lets the frontend confirm, on app
  // startup, whether the session cookie is still valid (the cookie is HttpOnly, so
  // JS cannot check it on its own).
  @Get('me')
  @UseGuards(JwtAuthGuard)
  async me(@CurrentUser() user: AuthenticatedUser) {
    return this.profiles.build(user.id);
  }

  // Updates profile text fields (for now only the name). The avatar has its own
  // endpoints right below, because it is a file upload and it makes no sense to
  // accept an arbitrary avatarUrl coming from the client.
  @Patch('me')
  @UseGuards(JwtAuthGuard)
  async updateMe(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProfileDto,
  ) {
    await this.authService.updateProfile(user.id, {
      name: dto.name,
      commuteMinutes: dto.commuteMinutes,
      commuteMode: dto.commuteMode,
      homeAddress: dto.homeAddress,
      campusAddress: dto.campusAddress,
      quietHoursStart: dto.quietHoursStart,
      quietHoursEnd: dto.quietHoursEnd,
      deadlineEmailReminders: dto.deadlineEmailReminders,
      deadlinePushReminders: dto.deadlinePushReminders,
      mutedPushKinds: dto.mutedPushKinds,
      spacedReviewsEnabled: dto.spacedReviewsEnabled,
      notesPrivateByDefault: dto.notesPrivateByDefault,
    });
    return this.profiles.build(user.id);
  }

  // Sets or changes the password of the authenticated account. If the account
  // already has a password, it asks for the current one (a stolen session is not
  // enough to take over the account); OAuth-only accounts add the first one without
  // it.
  @Patch('me/password')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @Throttle(perMinute(SET_PASSWORD_REQUESTS_PER_MINUTE))
  async setPassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SetPasswordDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.authService.setPassword(
      user.id,
      dto.password,
      dto.currentPassword,
    );
    // Changing the password ends all other sessions (whoever had the old cookie is
    // left out); this one continues, with a new token.
    await this.sessionCookies.keepOnlyCurrentDevice(
      user,
      req,
      res,
      SessionRevokeReason.GLOBAL_SIGNOUT,
    );
    return { message: 'Password updated successfully.' };
  }

  // Profile photo upload: receives multipart/form-data with an "avatar" field,
  // stores it in the Supabase Storage bucket, and saves the resulting public URL on
  // the User. 5MB limit so that storage is not abused.
  @Post('me/avatar')
  @Throttle(perMinute(AVATAR_UPLOADS_PER_MINUTE))
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    // 1 file, 0 extra fields and limited nesting depth (GHSA-72gw-mp4g-v24j
    // mitigation, see singleFileUpload): this route only expects the "avatar" field.
    singleFileUpload('avatar', AVATAR_MAX_SIZE_BYTES),
  )
  async uploadAvatar(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException(
        'No file was sent (field name must be "avatar").',
      );
    }
    if (!file.mimetype.startsWith('image/')) {
      throw new BadRequestException('File must be an image.');
    }
    await this.authService.uploadAvatar(user.id, file);
    return this.profiles.build(user.id);
  }

  // Removes the current profile photo (the frontend shows the initials again).
  @Delete('me/avatar')
  @UseGuards(JwtAuthGuard)
  async deleteAvatar(@CurrentUser() user: AuthenticatedUser) {
    await this.authService.removeAvatar(user.id);
    return this.profiles.build(user.id);
  }

  // Permanently deletes the account (irreversible): removes the avatar from Storage,
  // the User and everything that depended on it (tasks, identities, api keys, via
  // cascade in schema.prisma), and clears the current session.
  @Delete('me')
  @UseGuards(JwtAuthGuard)
  async deleteAccount(
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    // Device sessions go away with the User (onDelete: Cascade).
    await this.authService.deleteAccount(user.id);

    this.sessionCookies.clearSessionCookies(res);

    return { message: 'Account deleted.' };
  }

  // API KEYS

  @Get('api-keys')
  @UseGuards(JwtAuthGuard)
  async listApiKeys(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.listApiKeys(user.id);
  }

  // Without this, an authenticated user (or a compromised account) could generate
  // API keys in a loop without any limit, which is neither an IDOR nor a leak, but
  // pollutes the ApiKey table and allows storage/DB abuse.
  @Post('api-keys')
  @UseGuards(JwtAuthGuard)
  @Throttle(perMinute(API_KEY_CREATE_REQUESTS_PER_MINUTE))
  async createApiKey(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateApiKeyDto,
  ) {
    return this.authService.generateApiKey(
      user.id,
      dto.name || 'Generic API Key',
      dto.scope ?? 'TASKS',
      user.role as Role,
    );
  }

  @Patch('api-keys/:id')
  @UseGuards(JwtAuthGuard)
  @Throttle(perMinute(API_KEY_CREATE_REQUESTS_PER_MINUTE))
  async renameApiKey(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) keyId: string,
    @Body() dto: RenameApiKeyDto,
  ) {
    return this.authService.renameApiKey(user.id, keyId, dto.name);
  }

  @Delete('api-keys/:id')
  @UseGuards(JwtAuthGuard)
  async revokeApiKey(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) keyId: string,
  ) {
    await this.authService.revokeApiKey(user.id, keyId);
    return { message: 'API Key revoked successfully.' };
  }
}
