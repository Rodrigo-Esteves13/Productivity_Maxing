import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { HeaderAPIKeyStrategy } from 'passport-headerapikey';
import { AuthService } from '../auth.service';
import { AccountStatusService } from '../../account-status/account-status.service';
import { API_KEY_HEADER } from '../api-key-failure.tracker';

@Injectable()
export class ApiKeyStrategy extends PassportStrategy(
  HeaderAPIKeyStrategy,
  'api-key',
) {
  constructor(
    private authService: AuthService,
    private accountStatus: AccountStatusService,
  ) {
    // We pass ONLY the configuration options. The 'false' says we do not need 'req'.
    // NestJS automatically injects the validate() method below into Passport
    super({ header: API_KEY_HEADER, prefix: '' }, false);
  }
  async validate(apiKey: string) {
    // May come from the short ApiKeyService cache (up to API_KEY_CACHE_TTL_MS):
    // the ban below is still checked on every request.
    const result = await this.authService.validateApiKey(apiKey);

    if (!result) {
      throw new UnauthorizedException('Invalid or revoked API key.');
    }

    // Same immediate ban/suspend effect as JwtStrategy. An API Key
    // remains technically valid (it does not expire like the cookie), so
    // without this it would be a way to get around a ban.
    const { blocked, message } = this.accountStatus.isBlocked(result.user.id);
    if (blocked) {
      throw new UnauthorizedException(message);
    }

    // apiKeyScope only ever gets set here, on the API-key path - a normal
    // JWT session (see JwtStrategy) never sets it, which is exactly the
    // signal ApiKeyScopeGuard uses to tell "came in via API key" apart
    // from "real session, already fully trusted".
    return { ...result.user, apiKeyScope: result.scope };
  }
}
