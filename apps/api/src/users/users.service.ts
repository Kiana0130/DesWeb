import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';

import { insertAuditLog } from '../common/audit/audit-log.util.js';
import type { AuthenticatedUser } from '../common/auth/auth.types.js';
import { assertValidUsername, hashPassword } from '../common/security/password.util.js';
import { DRIZZLE_DB, PG_POOL } from '../database/database.constants.js';
import type { DrizzleDb } from '../database/database.provider.js';
import * as schema from '../database/schema/index.js';
import type { CreateCashierDto, UpdateUserDto } from './dto/users.dto.js';

function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: string; cause?: { code?: string } };
  return err.code === '23505' || err.cause?.code === '23505';
}

@Injectable()
export class UsersService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
  ) {}

  async listUsers() {
    return this.db
      .select({
        id: schema.users.id,
        username: schema.users.username,
        fullName: schema.users.fullName,
        role: schema.users.role,
        isActive: schema.users.isActive,
        lastLoginAt: schema.users.lastLoginAt,
        createdAt: schema.users.createdAt,
        updatedAt: schema.users.updatedAt,
      })
      .from(schema.users)
      .orderBy(asc(schema.users.createdAt));
  }

  async createCashier(actor: AuthenticatedUser, dto: CreateCashierDto) {
    const username = assertValidUsername(dto.username);
    const fullName = dto.fullName.trim();
    const passwordHash = await hashPassword(dto.password);

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const txDb = drizzle(client, { schema });

      const [created] = await txDb
        .insert(schema.users)
        .values({
          username,
          fullName,
          passwordHash,
          pinHash: null,
          role: 'CASHIER', // Tidak pernah membuat OWNER baru lewat endpoint ini
          isActive: true,
        })
        .returning({
          id: schema.users.id,
          username: schema.users.username,
          fullName: schema.users.fullName,
          role: schema.users.role,
          isActive: schema.users.isActive,
          createdAt: schema.users.createdAt,
          updatedAt: schema.users.updatedAt,
        });

      await insertAuditLog(txDb, {
        actorId: actor.userId,
        actorRole: actor.role,
        deviceId: actor.deviceId ?? null,
        action: 'USER_CREATED',
        entityType: 'user',
        entityId: created.id,
        afterData: {
          username: created.username,
          fullName: created.fullName,
          role: created.role,
          isActive: created.isActive,
        },
      });

      await client.query('COMMIT');
      return created;
    } catch (error: unknown) {
      await client.query('ROLLBACK');
      if (isPgUniqueViolation(error)) {
        throw new ConflictException({
          code: 'DUPLICATE_USERNAME',
          message: 'Username sudah terdaftar.',
        });
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async updateUser(actor: AuthenticatedUser, userId: string, dto: UpdateUserDto) {
    if (
      dto.fullName === undefined &&
      dto.isActive === undefined &&
      dto.password === undefined
    ) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Minimal satu field harus diubah.',
      });
    }

    const newPasswordHash = dto.password !== undefined ? await hashPassword(dto.password) : null;

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const txDb = drizzle(client, { schema });

      const [existing] = await txDb
        .select({
          id: schema.users.id,
          username: schema.users.username,
          fullName: schema.users.fullName,
          role: schema.users.role,
          isActive: schema.users.isActive,
        })
        .from(schema.users)
        .where(eq(schema.users.id, userId))
        .limit(1);

      if (!existing) {
        await client.query('ROLLBACK');
        throw new NotFoundException({
          code: 'RESOURCE_NOT_FOUND',
          message: 'Pengguna tidak ditemukan.',
        });
      }

      if (existing.id === actor.userId && dto.isActive === false) {
        await client.query('ROLLBACK');
        throw new BadRequestException({
          code: 'VALIDATION_ERROR',
          message: 'Owner tidak dapat menonaktifkan akunnya sendiri.',
        });
      }

      const updateValues: Partial<typeof schema.users.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (dto.fullName !== undefined) {
        updateValues.fullName = dto.fullName.trim();
      }
      if (dto.isActive !== undefined) {
        updateValues.isActive = dto.isActive;
      }
      if (newPasswordHash !== null) {
        updateValues.passwordHash = newPasswordHash;
      }

      const [updated] = await txDb
        .update(schema.users)
        .set(updateValues)
        .where(eq(schema.users.id, userId))
        .returning({
          id: schema.users.id,
          username: schema.users.username,
          fullName: schema.users.fullName,
          role: schema.users.role,
          isActive: schema.users.isActive,
          lastLoginAt: schema.users.lastLoginAt,
          createdAt: schema.users.createdAt,
          updatedAt: schema.users.updatedAt,
        });

      let revokedTokensCount = 0;
      if (dto.isActive === false || newPasswordHash !== null) {
        const revokeRes = await client.query(
          `UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
          [userId],
        );
        revokedTokensCount = revokeRes.rowCount ?? 0;
      }

      await insertAuditLog(txDb, {
        actorId: actor.userId,
        actorRole: actor.role,
        deviceId: actor.deviceId ?? null,
        action:
          dto.isActive === false
            ? 'USER_DEACTIVATED'
            : newPasswordHash !== null
              ? 'USER_PASSWORD_RESET'
              : 'USER_UPDATED',
        entityType: 'user',
        entityId: updated.id,
        beforeData: {
          fullName: existing.fullName,
          isActive: existing.isActive,
        },
        afterData: {
          fullName: updated.fullName,
          isActive: updated.isActive,
          passwordReset: newPasswordHash !== null,
        },
        metadata: {
          revokedTokensCount,
        },
      });

      await client.query('COMMIT');
      return updated;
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
}
