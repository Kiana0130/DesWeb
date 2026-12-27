import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';

import type { AuthenticatedUser, TokenScope, UserRole } from './auth.types.js';

export const IS_PUBLIC_KEY = 'isPublic';
export const ROLES_KEY = 'roles';
export const TOKEN_SCOPES_KEY = 'tokenScopes';
export const REQUIRE_ACTIVE_DEVICE_KEY = 'requireActiveDevice';

export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

export const TokenScopes = (...scopes: TokenScope[]) => SetMetadata(TOKEN_SCOPES_KEY, scopes);

export const RequireActiveDevice = () => SetMetadata(REQUIRE_ACTIVE_DEVICE_KEY, true);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
    const request = ctx.switchToHttp().getRequest<{ user: AuthenticatedUser }>();
    return request.user;
  },
);
