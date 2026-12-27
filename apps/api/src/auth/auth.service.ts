import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool, PoolClient } from 'pg';

import { insertAuditLog } from '../common/audit/audit-log.util.js';
import type {
  AuthenticatedUser,
  JwtAccessPayload,
  TokenScope,
  UserRole,
} from '../common/auth/auth.types.js';
import { verifyPassword } from '../common/security/password.util.js';
import type { EnvConfig } from '../config/env.schema.js';
import { DRIZZLE_DB, PG_POOL } from '../database/database.constants.js';
import type { DrizzleDb } from '../database/database.provider.js';
import * as schema from '../database/schema/index.js';
import type { LoginDto } from './dto/auth.dto.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function hashRefreshToken(plainToken: string): string {
  return createHash('sha256').update(plainToken).digest('hex');
}

export function generateOpaqueRefreshToken(): string {
  // 256-bit entropy -> base64url string
  return randomBytes(32).toString('base64url');
}

export interface AuthSessionResult {
  accessToken: string;
  expiresInSeconds: number;
  tokenScope: TokenScope;
  refreshToken?: string;
  setRefreshCookie: boolean;
  user: {
    id: string;
    username: string;
    fullName: string;
    role: UserRole;
  };
  device?: {
    id: string;
    deviceIdentifier: string;
    name: string;
    status: 'PENDING' | 'ACTIVE' | 'REVOKED';
  };
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService<EnvConfig, true>,
  ) {}

  private get accessTtlSeconds(): number {
    return this.configService.get('JWT_ACCESS_TTL_SECONDS', { infer: true });
  }

  private get refreshTtlDays(): number {
    return this.configService.get('REFRESH_TOKEN_TTL_DAYS', { infer: true });
  }

  private async signAccessToken(params: {
    userId: string;
    role: UserRole;
    tokenScope: TokenScope;
    deviceId?: string;
  }): Promise<string> {
    const payload: JwtAccessPayload = {
      sub: params.userId,
      role: params.role,
      tokenScope: params.tokenScope,
      ...(params.deviceId ? { deviceId: params.deviceId } : {}),
      jti: randomUUID(),
    };

    return this.jwtService.signAsync(payload, {
      expiresIn: this.accessTtlSeconds,
    });
  }

  private async createRefreshTokenRow(
    txDb: DrizzleDb,
    userId: string,
    deviceId: string | null,
  ): Promise<{ id: string; plainToken: string }> {
    const plainToken = generateOpaqueRefreshToken();
    const tokenHash = hashRefreshToken(plainToken);
    const expiresAt = new Date(Date.now() + this.refreshTtlDays * 24 * 60 * 60 * 1000);

    const [created] = await txDb
      .insert(schema.refreshTokens)
      .values({
        userId,
        deviceId,
        tokenHash,
        expiresAt,
      })
      .returning({ id: schema.refreshTokens.id });

    return { id: created.id, plainToken };
  }

  async login(dto: LoginDto): Promise<AuthSessionResult> {
    const normalizedUsername = dto.username.trim().toLowerCase();

    const [user] = await this.db
      .select()
      .from(schema.users)
      .where(eq(schema.users.username, normalizedUsername))
      .limit(1);

    if (!user || !user.isActive) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Username atau password salah.',
      });
    }

    const passwordValid = await verifyPassword(user.passwordHash, dto.password);
    if (!passwordValid) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Username atau password salah.',
      });
    }

    const role = user.role as UserRole;

    if (dto.clientType === 'WEB_ADMIN') {
      if (role !== 'OWNER') {
        throw new ForbiddenException({
          code: 'FORBIDDEN_ROLE',
          message: 'Hanya akun OWNER yang dapat masuk melalui Website Admin.',
        });
      }

      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        const txDb = drizzle(client, { schema });

        await txDb
          .update(schema.users)
          .set({ lastLoginAt: new Date(), updatedAt: new Date() })
          .where(eq(schema.users.id, user.id));

        const { plainToken } = await this.createRefreshTokenRow(txDb, user.id, null);

        await insertAuditLog(txDb, {
          actorId: user.id,
          actorRole: role,
          action: 'AUTH_LOGIN_WEB_ADMIN',
          entityType: 'user',
          entityId: user.id,
        });

        await client.query('COMMIT');

        const accessToken = await this.signAccessToken({
          userId: user.id,
          role,
          tokenScope: 'WEB_ADMIN',
        });

        return {
          accessToken,
          expiresInSeconds: this.accessTtlSeconds,
          tokenScope: 'WEB_ADMIN',
          refreshToken: plainToken,
          setRefreshCookie: true,
          user: {
            id: user.id,
            username: user.username,
            fullName: user.fullName,
            role,
          },
        };
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    }

    // POS Login Flow
    const deviceIdentifier = dto.deviceIdentifier?.trim().toLowerCase();
    const deviceName = dto.deviceName?.trim();
    if (!deviceIdentifier || !deviceName) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Identitas perangkat POS tidak lengkap.',
      });
    }

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const txDb = drizzle(client, { schema });

      const existingRows = await client.query<{
        id: string;
        device_identifier: string;
        name: string;
        status: 'PENDING' | 'ACTIVE' | 'REVOKED';
      }>(
        `SELECT id, device_identifier, name, status FROM devices WHERE device_identifier = $1 FOR UPDATE`,
        [deviceIdentifier],
      );

      let device = existingRows.rows[0];

      if (!device) {
        const [inserted] = await txDb
          .insert(schema.devices)
          .values({
            deviceIdentifier,
            name: deviceName,
            platform: 'ANDROID',
            osVersion: dto.osVersion?.trim() || null,
            appVersion: dto.appVersion?.trim() || null,
            status: 'PENDING',
            registeredBy: user.id,
            lastSeenAt: new Date(),
          })
          .returning({
            id: schema.devices.id,
            deviceIdentifier: schema.devices.deviceIdentifier,
            name: schema.devices.name,
            status: schema.devices.status,
          });

        device = {
          id: inserted.id,
          device_identifier: inserted.deviceIdentifier,
          name: inserted.name,
          status: inserted.status as 'PENDING' | 'ACTIVE' | 'REVOKED',
        };

        await insertAuditLog(txDb, {
          actorId: user.id,
          actorRole: role,
          deviceId: device.id,
          action: 'DEVICE_ENROLLED_PENDING',
          entityType: 'device',
          entityId: device.id,
          afterData: {
            deviceIdentifier: device.device_identifier,
            name: device.name,
            status: 'PENDING',
          },
        });
      } else if (device.status === 'REVOKED') {
        await client.query('ROLLBACK');
        throw new ForbiddenException({
          code: 'DEVICE_REVOKED',
          message: 'Perangkat POS ini telah dicabut oleh Owner.',
        });
      } else {
        await txDb
          .update(schema.devices)
          .set({
            osVersion: dto.osVersion?.trim() || undefined,
            appVersion: dto.appVersion?.trim() || undefined,
            lastSeenAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(schema.devices.id, device.id));
      }

      await txDb
        .update(schema.users)
        .set({ lastLoginAt: new Date(), updatedAt: new Date() })
        .where(eq(schema.users.id, user.id));

      if (device.status === 'PENDING') {
        await client.query('COMMIT');

        const accessToken = await this.signAccessToken({
          userId: user.id,
          role,
          tokenScope: 'POS_PENDING',
          deviceId: device.id,
        });

        return {
          accessToken,
          expiresInSeconds: this.accessTtlSeconds,
          tokenScope: 'POS_PENDING',
          setRefreshCookie: false,
          user: {
            id: user.id,
            username: user.username,
            fullName: user.fullName,
            role,
          },
          device: {
            id: device.id,
            deviceIdentifier: device.device_identifier,
            name: device.name,
            status: 'PENDING',
          },
        };
      }

      // Device is ACTIVE -> issue full POS_ACTIVE JWT + bound refresh token
      const { plainToken } = await this.createRefreshTokenRow(txDb, user.id, device.id);

      await insertAuditLog(txDb, {
        actorId: user.id,
        actorRole: role,
        deviceId: device.id,
        action: 'AUTH_LOGIN_POS',
        entityType: 'device',
        entityId: device.id,
      });

      await client.query('COMMIT');

      const accessToken = await this.signAccessToken({
        userId: user.id,
        role,
        tokenScope: 'POS_ACTIVE',
        deviceId: device.id,
      });

      return {
        accessToken,
        expiresInSeconds: this.accessTtlSeconds,
        tokenScope: 'POS_ACTIVE',
        refreshToken: plainToken,
        setRefreshCookie: false,
        user: {
          id: user.id,
          username: user.username,
          fullName: user.fullName,
          role,
        },
        device: {
          id: device.id,
          deviceIdentifier: device.device_identifier,
          name: device.name,
          status: 'ACTIVE',
        },
      };
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore if already rolled back
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async getMe(currentUser: AuthenticatedUser) {
    let deviceInfo: {
      id: string;
      deviceIdentifier: string;
      name: string;
      status: string;
    } | null = null;

    if (currentUser.deviceId) {
      const [device] = await this.db
        .select({
          id: schema.devices.id,
          deviceIdentifier: schema.devices.deviceIdentifier,
          name: schema.devices.name,
          status: schema.devices.status,
        })
        .from(schema.devices)
        .where(eq(schema.devices.id, currentUser.deviceId))
        .limit(1);

      if (device) {
        deviceInfo = device;
      }
    }

    return {
      user: {
        id: currentUser.userId,
        username: currentUser.username,
        fullName: currentUser.fullName,
        role: currentUser.role,
      },
      tokenScope: currentUser.tokenScope,
      ...(deviceInfo ? { device: deviceInfo } : {}),
    };
  }

  async upgradePendingSession(
    currentUser: AuthenticatedUser,
    headerDeviceIdentifier: string | undefined,
  ): Promise<AuthSessionResult> {
    if (currentUser.tokenScope !== 'POS_PENDING' || !currentUser.deviceId) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_ROLE',
        message: 'Upgrade sesi hanya berlaku untuk sesi POS_PENDING.',
      });
    }

    if (!headerDeviceIdentifier || !UUID_REGEX.test(headerDeviceIdentifier.trim())) {
      throw new ForbiddenException({
        code: 'DEVICE_NOT_ACTIVE',
        message: 'Header X-Device-Id wajib berisi UUID perangkat yang valid.',
      });
    }

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const txDb = drizzle(client, { schema });

      const [device] = await txDb
        .select()
        .from(schema.devices)
        .where(eq(schema.devices.id, currentUser.deviceId))
        .limit(1);

      if (!device || device.status === 'REVOKED') {
        await client.query('ROLLBACK');
        throw new ForbiddenException({
          code: 'DEVICE_REVOKED',
          message: 'Perangkat POS ini telah dicabut oleh Owner.',
        });
      }

      if (device.deviceIdentifier.toLowerCase() !== headerDeviceIdentifier.trim().toLowerCase()) {
        await client.query('ROLLBACK');
        throw new ForbiddenException({
          code: 'DEVICE_NOT_ACTIVE',
          message: 'Header X-Device-Id tidak cocok dengan perangkat sesi.',
        });
      }

      if (device.status !== 'ACTIVE') {
        await client.query('ROLLBACK');
        throw new ForbiddenException({
          code: 'DEVICE_NOT_ACTIVE',
          message: 'Perangkat POS masih menunggu persetujuan Owner.',
        });
      }

      const { plainToken } = await this.createRefreshTokenRow(txDb, currentUser.userId, device.id);

      await txDb
        .update(schema.devices)
        .set({ lastSeenAt: new Date(), updatedAt: new Date() })
        .where(eq(schema.devices.id, device.id));

      await insertAuditLog(txDb, {
        actorId: currentUser.userId,
        actorRole: currentUser.role,
        deviceId: device.id,
        action: 'POS_SESSION_UPGRADED',
        entityType: 'device',
        entityId: device.id,
      });

      await client.query('COMMIT');

      const accessToken = await this.signAccessToken({
        userId: currentUser.userId,
        role: currentUser.role,
        tokenScope: 'POS_ACTIVE',
        deviceId: device.id,
      });

      return {
        accessToken,
        expiresInSeconds: this.accessTtlSeconds,
        tokenScope: 'POS_ACTIVE',
        refreshToken: plainToken,
        setRefreshCookie: false,
        user: {
          id: currentUser.userId,
          username: currentUser.username,
          fullName: currentUser.fullName,
          role: currentUser.role,
        },
        device: {
          id: device.id,
          deviceIdentifier: device.deviceIdentifier,
          name: device.name,
          status: 'ACTIVE',
        },
      };
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore if already rolled back
      }
      throw error;
    } finally {
      client.release();
    }
  }

  private async revokeDescendantTokenChain(client: PoolClient, rootTokenId: string): Promise<number> {
    const result = await client.query(
      `
      WITH RECURSIVE token_chain AS (
        SELECT id, replaced_by_token_id
        FROM refresh_tokens
        WHERE id = $1
        UNION ALL
        SELECT rt.id, rt.replaced_by_token_id
        FROM refresh_tokens rt
        INNER JOIN token_chain tc ON rt.id = tc.replaced_by_token_id
      )
      UPDATE refresh_tokens
      SET revoked_at = COALESCE(revoked_at, NOW())
      WHERE id IN (SELECT id FROM token_chain)
      `,
      [rootTokenId],
    );
    return result.rowCount ?? 0;
  }

  async refresh(
    plainRefreshToken: string | undefined,
    headerDeviceIdentifier: string | undefined,
  ): Promise<AuthSessionResult> {
    if (!plainRefreshToken || plainRefreshToken.trim().length === 0) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Refresh token tidak ditemukan.',
      });
    }

    const tokenHash = hashRefreshToken(plainRefreshToken.trim());
    const client = await this.pool.connect();

    try {
      await client.query('BEGIN');
      const txDb = drizzle(client, { schema });

      // Lock baris refresh token agar rotasi paralel terserialisasi secara atomik.
      const tokenRes = await client.query<{
        id: string;
        user_id: string;
        device_id: string | null;
        expires_at: Date;
        revoked_at: Date | null;
        replaced_by_token_id: string | null;
      }>(
        `
        SELECT id, user_id, device_id, expires_at, revoked_at, replaced_by_token_id
        FROM refresh_tokens
        WHERE token_hash = $1
        FOR UPDATE
        `,
        [tokenHash],
      );

      const tokenRow = tokenRes.rows[0];
      if (!tokenRow) {
        await client.query('ROLLBACK');
        throw new UnauthorizedException({
          code: 'UNAUTHORIZED',
          message: 'Refresh token tidak valid.',
        });
      }

      // Deteksi reuse: token sudah pernah dirotasi -> cabut seluruh rantai keturunan + audit!
      if (tokenRow.replaced_by_token_id !== null) {
        const revokedCount = await this.revokeDescendantTokenChain(client, tokenRow.id);

        await insertAuditLog(txDb, {
          actorId: tokenRow.user_id,
          deviceId: tokenRow.device_id,
          action: 'REFRESH_TOKEN_REUSE_DETECTED',
          entityType: 'refresh_token',
          entityId: tokenRow.id,
          metadata: {
            revokedChainCount: revokedCount,
          },
        });

        await client.query('COMMIT');
        this.logger.warn({
          event: 'refresh_token_reuse_detected',
          userId: tokenRow.user_id,
          deviceId: tokenRow.device_id,
          revokedChainCount: revokedCount,
        });

        throw new UnauthorizedException({
          code: 'UNAUTHORIZED',
          message: 'Refresh token telah digunakan sebelumnya; seluruh sesi terkait dicabut.',
        });
      }

      if (tokenRow.revoked_at !== null) {
        await client.query('ROLLBACK');
        throw new UnauthorizedException({
          code: 'UNAUTHORIZED',
          message: 'Refresh token telah dicabut.',
        });
      }

      if (new Date(tokenRow.expires_at).getTime() <= Date.now()) {
        await client.query('ROLLBACK');
        throw new UnauthorizedException({
          code: 'TOKEN_EXPIRED',
          message: 'Refresh token telah kedaluwarsa.',
        });
      }

      const [user] = await txDb
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, tokenRow.user_id))
        .limit(1);

      if (!user || !user.isActive) {
        await client.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1`, [
          tokenRow.id,
        ]);
        await client.query('COMMIT');
        throw new UnauthorizedException({
          code: 'UNAUTHORIZED',
          message: 'Akun pengguna tidak aktif.',
        });
      }

      const role = user.role as UserRole;
      let tokenScope: TokenScope = 'WEB_ADMIN';
      let devicePayload: AuthSessionResult['device'] | undefined;

      if (tokenRow.device_id !== null) {
        tokenScope = 'POS_ACTIVE';
        if (!headerDeviceIdentifier || !UUID_REGEX.test(headerDeviceIdentifier.trim())) {
          await client.query('ROLLBACK');
          throw new ForbiddenException({
            code: 'DEVICE_NOT_ACTIVE',
            message: 'Header X-Device-Id wajib disertakan untuk refresh sesi POS.',
          });
        }

        const [device] = await txDb
          .select()
          .from(schema.devices)
          .where(eq(schema.devices.id, tokenRow.device_id))
          .limit(1);

        if (!device || device.status === 'REVOKED') {
          await client.query('ROLLBACK');
          throw new ForbiddenException({
            code: 'DEVICE_REVOKED',
            message: 'Perangkat POS telah dicabut oleh Owner.',
          });
        }

        if (device.deviceIdentifier.toLowerCase() !== headerDeviceIdentifier.trim().toLowerCase()) {
          await client.query('ROLLBACK');
          throw new ForbiddenException({
            code: 'DEVICE_NOT_ACTIVE',
            message: 'Header X-Device-Id tidak cocok dengan perangkat token.',
          });
        }

        if (device.status !== 'ACTIVE') {
          await client.query('ROLLBACK');
          throw new ForbiddenException({
            code: 'DEVICE_NOT_ACTIVE',
            message: 'Perangkat POS tidak aktif.',
          });
        }

        devicePayload = {
          id: device.id,
          deviceIdentifier: device.deviceIdentifier,
          name: device.name,
          status: 'ACTIVE',
        };
      } else if (role !== 'OWNER') {
        await client.query('ROLLBACK');
        throw new ForbiddenException({
          code: 'FORBIDDEN_ROLE',
          message: 'Sesi WEB_ADMIN hanya untuk OWNER.',
        });
      }

      const { id: newTokenId, plainToken: newPlainToken } = await this.createRefreshTokenRow(
        txDb,
        user.id,
        tokenRow.device_id,
      );

      await client.query(
        `UPDATE refresh_tokens SET revoked_at = NOW(), replaced_by_token_id = $1 WHERE id = $2`,
        [newTokenId, tokenRow.id],
      );

      await client.query('COMMIT');

      const accessToken = await this.signAccessToken({
        userId: user.id,
        role,
        tokenScope,
        ...(tokenRow.device_id ? { deviceId: tokenRow.device_id } : {}),
      });

      return {
        accessToken,
        expiresInSeconds: this.accessTtlSeconds,
        tokenScope,
        refreshToken: newPlainToken,
        setRefreshCookie: tokenRow.device_id === null,
        user: {
          id: user.id,
          username: user.username,
          fullName: user.fullName,
          role,
        },
        ...(devicePayload ? { device: devicePayload } : {}),
      };
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore if already committed/rolled back
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async logout(
    currentUser: AuthenticatedUser,
    plainRefreshToken: string | undefined,
  ): Promise<void> {
    if (!plainRefreshToken || plainRefreshToken.trim().length === 0) {
      return;
    }

    const tokenHash = hashRefreshToken(plainRefreshToken.trim());
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, NOW()) WHERE token_hash = $1 AND user_id = $2`,
        [tokenHash, currentUser.userId],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
