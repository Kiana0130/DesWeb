import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { IS_PUBLIC_KEY, TOKEN_SCOPES_KEY } from '../auth/auth.decorators.js';
import type { AuthenticatedUser, TokenScope } from '../auth/auth.types.js';

@Injectable()
export class TokenScopeGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<{ user?: AuthenticatedUser }>();
    const user = request.user;
    if (!user) {
      return false;
    }

    const allowedScopes = this.reflector.getAllAndOverride<TokenScope[] | undefined>(
      TOKEN_SCOPES_KEY,
      [context.getHandler(), context.getClass()],
    );

    // Token POS_PENDING dilarang keras mengakses endpoint selain yang secara eksplisit mengizinkan POS_PENDING.
    if (user.tokenScope === 'POS_PENDING') {
      if (!allowedScopes || !allowedScopes.includes('POS_PENDING')) {
        throw new ForbiddenException({
          code: 'DEVICE_NOT_ACTIVE',
          message: 'Perangkat POS belum disetujui oleh Owner.',
        });
      }
      return true;
    }

    if (allowedScopes && allowedScopes.length > 0 && !allowedScopes.includes(user.tokenScope)) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_ROLE',
        message: 'Cakupan token sesi tidak diizinkan untuk endpoint ini.',
      });
    }

    return true;
  }
}
