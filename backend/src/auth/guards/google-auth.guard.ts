import { ExecutionContext, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Request, Response } from 'express';
import { buildLoginAuthenticateOptions } from './oauth-guard.helpers';

// Used both for /auth/google (login start) and for /auth/google/callback,
// GoogleStrategy handles the distinction internally.
// See oauth-guard.helpers.ts for the explanation of the login CSRF protection.
@Injectable()
export class GoogleAuthGuard extends AuthGuard('google') {
  getAuthenticateOptions(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();

    return buildLoginAuthenticateOptions(request, response, {
      accessType: 'offline',
      prompt: 'consent',
    });
  }
}
