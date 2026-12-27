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
import { extractPgError } from '../common/database/pg-error.util.js';
import { DRIZZLE_DB, PG_POOL } from '../database/database.constants.js';
import type { DrizzleDb } from '../database/database.provider.js';
import * as schema from '../database/schema/index.js';
import type { CreateCategoryDto, UpdateCategoryDto } from './dto/categories.dto.js';

@Injectable()
export class CategoriesService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
  ) {}

  async listAll() {
    return this.db
      .select()
      .from(schema.categories)
      .orderBy(asc(schema.categories.sortOrder), asc(schema.categories.name));
  }

  async listPublicActive() {
    return this.db
      .select({
        id: schema.categories.id,
        name: schema.categories.name,
        slug: schema.categories.slug,
        description: schema.categories.description,
        icon: schema.categories.icon,
        sortOrder: schema.categories.sortOrder,
      })
      .from(schema.categories)
      .where(eq(schema.categories.isActive, true))
      .orderBy(asc(schema.categories.sortOrder), asc(schema.categories.name));
  }

  async create(actor: AuthenticatedUser, dto: CreateCategoryDto) {
    const name = dto.name.trim();
    const slug = dto.slug.trim().toLowerCase();
    if (!name) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Nama kategori tidak boleh kosong.',
      });
    }

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const txDb = drizzle(client, { schema });

      const [created] = await txDb
        .insert(schema.categories)
        .values({
          name,
          slug,
          description: dto.description?.trim() || null,
          icon: dto.icon?.trim() || null,
          sortOrder: dto.sortOrder ?? 0,
          isActive: dto.isActive ?? true,
        })
        .returning();

      await insertAuditLog(txDb, {
        actorId: actor.userId,
        actorRole: actor.role,
        deviceId: actor.deviceId ?? null,
        action: 'CATEGORY_CREATED',
        entityType: 'category',
        entityId: created.id,
        afterData: {
          name: created.name,
          slug: created.slug,
          sortOrder: created.sortOrder,
          isActive: created.isActive,
        },
      });

      await client.query('COMMIT');
      return created;
    } catch (error: unknown) {
      await client.query('ROLLBACK');
      const pgErr = extractPgError(error);
      if (pgErr.code === '23505') {
        throw new ConflictException({
          code: 'DUPLICATE_SLUG',
          message: `Slug kategori "${slug}" sudah digunakan.`,
        });
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async update(actor: AuthenticatedUser, id: string, dto: UpdateCategoryDto) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const txDb = drizzle(client, { schema });

      const [existing] = await txDb
        .select()
        .from(schema.categories)
        .where(eq(schema.categories.id, id))
        .limit(1);

      if (!existing) {
        throw new NotFoundException({
          code: 'RESOURCE_NOT_FOUND',
          message: 'Kategori tidak ditemukan.',
        });
      }

      const patch: Partial<typeof schema.categories.$inferInsert> = {
        updatedAt: new Date(),
      };

      if (dto.name !== undefined) {
        const trimmed = dto.name.trim();
        if (!trimmed) {
          throw new BadRequestException({
            code: 'VALIDATION_ERROR',
            message: 'Nama kategori tidak boleh kosong.',
          });
        }
        patch.name = trimmed;
      }
      if (dto.slug !== undefined) {
        patch.slug = dto.slug.trim().toLowerCase();
      }
      if (dto.description !== undefined) {
        patch.description = dto.description === null ? null : dto.description.trim() || null;
      }
      if (dto.icon !== undefined) {
        patch.icon = dto.icon === null ? null : dto.icon.trim() || null;
      }
      if (dto.sortOrder !== undefined) {
        patch.sortOrder = dto.sortOrder;
      }
      if (dto.isActive !== undefined) {
        patch.isActive = dto.isActive;
      }

      const [updated] = await txDb
        .update(schema.categories)
        .set(patch)
        .where(eq(schema.categories.id, id))
        .returning();

      await insertAuditLog(txDb, {
        actorId: actor.userId,
        actorRole: actor.role,
        deviceId: actor.deviceId ?? null,
        action: 'CATEGORY_UPDATED',
        entityType: 'category',
        entityId: updated.id,
        beforeData: {
          name: existing.name,
          slug: existing.slug,
          sortOrder: existing.sortOrder,
          isActive: existing.isActive,
        },
        afterData: {
          name: updated.name,
          slug: updated.slug,
          sortOrder: updated.sortOrder,
          isActive: updated.isActive,
        },
      });

      await client.query('COMMIT');
      return updated;
    } catch (error: unknown) {
      await client.query('ROLLBACK');
      const pgErr = extractPgError(error);
      if (pgErr.code === '23505') {
        throw new ConflictException({
          code: 'DUPLICATE_SLUG',
          message: 'Slug kategori sudah digunakan.',
        });
      }
      throw error;
    } finally {
      client.release();
    }
  }
}
