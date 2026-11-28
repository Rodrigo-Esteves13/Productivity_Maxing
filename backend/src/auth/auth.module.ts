import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AccountGuardService } from './services/account-guard.service';
import { ApiKeyService } from './services/api-key.service';
import { AvatarService } from './services/avatar.service';
import { OAuthIdentityService } from './services/oauth-identity.service';
import { PasswordAuthService } from './services/password-auth.service';
import { EmailVerificationService } from './services/email-verification.service';
import { PasswordLinkService } from './services/password-link.service';
import { TwoFactorService } from './services/two-factor.service';
import { SessionTokenService } from './services/session-token.service';
import { SupabaseClientsService } from './services/supabase-clients.service';
import { PrismaModule } from '../prisma/prisma.module';
import { MailModule } from '../mail/mail.module';
import { GoogleStrategy } from './strategies/google.strategy';
import { GithubStrategy } from './strategies/github.strategy';
import { DiscordStrategy } from './strategies/discord.strategy';
import { JwtStrategy } from './strategies/jwt.strategy';
import { JwtBlockedAwareStrategy } from './strategies/jwt-blocked-aware.strategy';
import { ApiKeyStrategy } from './strategies/api-key.strategy';
import { GoogleCalendarLinkGuard } from './guards/google-calendar-link.guard';
import { AccountStatusModule } from '../account-status/account-status.module';
import { UserSessionsService } from './services/user-sessions.service';
import { SessionCookieService } from './services/session-cookie.service';
import { ProfileService } from './services/profile.service';
import { NewDeviceAlertService } from './services/new-device-alert.service';
import { SecurityActivityService } from './services/security-activity.service';
import { SecurityActivityController } from './security-activity.controller';
import { PushCoreModule } from '../push/push-core.module';
import { SecurityLogsCoreModule } from '../security-logs/security-logs-core.module';
import { ACCESS_TOKEN_TTL_SECONDS } from './session.constants';

@Module({
  imports: [
    PrismaModule,
    MailModule,
    AccountStatusModule,
    // PushService and SecurityLogsService come from the "core" modules (single
    // instance, shared with PushModule/SecurityLogsModule). Importing those two
    // modules from here created a cycle (both import AuthModule).
    PushCoreModule,
    SecurityLogsCoreModule,
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.register({
      secret: process.env.JWT_SECRET,
      signOptions: { expiresIn: ACCESS_TOKEN_TTL_SECONDS },
    }),
  ],
  controllers: [AuthController, SecurityActivityController],
  providers: [
    AuthService,
    UserSessionsService,
    SessionCookieService,
    ProfileService,
    NewDeviceAlertService,
    SecurityActivityService,
    SupabaseClientsService,
    AccountGuardService,
    OAuthIdentityService,
    PasswordAuthService,
    EmailVerificationService,
    PasswordLinkService,
    TwoFactorService,
    AvatarService,
    SessionTokenService,
    ApiKeyService,
    JwtStrategy,
    JwtBlockedAwareStrategy,
    GoogleStrategy,
    GithubStrategy,
    DiscordStrategy,
    ApiKeyStrategy,
    GoogleCalendarLinkGuard,
  ],
  exports: [AuthService],
})
export class AuthModule {}
