import { Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

// See the full comment in jwt-blocked-aware.strategy.ts. It must only protect
// GET /account-status/me and POST /appeals - never any other route, or that
// reopens the access a ban/suspension exists to close.
@Injectable()
export class JwtBlockedAwareGuard extends AuthGuard('jwt-blocked-aware') {}
