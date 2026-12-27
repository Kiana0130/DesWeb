import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { eq } from 'drizzle-orm';
import type { Request } from 'express';

import { DRIZZLE_DB } from '../../database/database.constants.js';
import type { DrizzleDb } from '../../database/database.provider.js';
import * as schema from '../../database/schema/index.js';
import { IS_PUBLIC_KEY } from '../auth/auth.decorators.js';
import type {
  AuthenticatedUser,
  JwtAccessPayload,
  TokenScope,
  UserRole,
} from '../auth/auth.types.js';

const VALID_ROLES = new Set<UserRole>(['OWNER', 'CASHIER']);
const VALID_SCOPES = new Set<TokenScope>(['WEB_ADMIN', 'POS_PENDING', 'POS_ACTIVE']);

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader !== 'string') {
    return null;
  }
  const [scheme, token] = authHeader.split(' ');
  if (!scheme || scheme.toLowerCase() !== 'bearer' || !token) {
    return null;
  }
  return token.trim() || null;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwtService: JwtService,
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request & { user?: AuthenticatedUser }>();
    const token = extractBearerToken(request);
    if (!token) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Token autentikasi tidak ditemukan.',
      });
    }

    let payload: JwtAccessPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtAccessPayload>(token);
    } catch (error: unknown) {
      const name = error instanceof Error ? error.name : '';
      if (name === 'TokenExpiredError') {
        throw new UnauthorizedException({
          code: 'TOKEN_EXPIRED',
          message: 'Sesi token telah kedaluwarsa.',
        });
      }
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Token autentikasi tidak valid.',
      });
    }

    if (
      !payload.sub ||
      !payload.jti ||
      !VALID_ROLES.has(payload.role) ||
      !VALID_SCOPES.has(payload.tokenScope)
    ) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Klaim token autentikasi tidak valid.',
      });
    }

    if (
      (payload.tokenScope === 'POS_PENDING' || payload.tokenScope === 'POS_ACTIVE') &&
      !payload.deviceId
    ) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Token POS tidak memiliki identitas perangkat.',
      });
    }

    // Verifikasi status user aktual dari database (server-side authority).
    const [dbUser] = await this.db
      .select({
        id: schema.users.id,
        username: schema.users.username,
        fullName: schema.users.fullName,
        role: schema.users.role,
        isActive: schema.users.isActive,
      })
      .from(schema.users)
      .where(eq(schema.users.id, payload.sub))
      .limit(1);

    if (!dbUser || !dbUser.isActive) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Akun tidak aktif atau tidak ditemukan.',
      });
    }

    if (dbUser.role !== payload.role) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Role token tidak sesuai dengan akun.',
      });
    }

    request.user = {
      userId: dbUser.id,
      username: dbUser.username,
      fullName: dbUser.fullName,
      role: dbUser.role,
      tokenScope: payload.tokenScope,
      deviceId: payload.deviceId,
      jti: payload.jti,
    };

    return true;
  }
}
