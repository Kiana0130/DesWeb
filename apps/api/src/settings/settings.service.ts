import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';

import { insertAuditLog } from '../common/audit/audit-log.util.js';
import type { AuthenticatedUser } from '../common/auth/auth.types.js';
import { formatScaled2, parseScaled2 } from '../common/utils/decimal.util.js';
import { DRIZZLE_DB, PG_POOL } from '../database/database.constants.js';
import type { DrizzleDb } from '../database/database.provider.js';
import * as schema from '../database/schema/index.js';
import type { UpdateStoreSettingsDto } from './dto/settings.dto.js';

@Injectable()
export class SettingsService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
  ) {}

  async getSettings() {
    const [settings] = await this.db
      .select()
      .from(schema.storeSettings)
      .where(sql`${schema.storeSettings.singletonGuard} = true`)
      .limit(1);

    if (!settings) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'Konfigurasi toko belum diinisialisasi.',
      });
    }

    return settings;
  }

  async getPublicStoreProfile() {
    const [settings] = await this.db
      .select({
        storeName: schema.storeSettings.storeName,
        address: schema.storeSettings.address,
        phone: schema.storeSettings.phone,
        whatsapp: schema.storeSettings.whatsapp,
        openingHours: schema.storeSettings.openingHours,
        mapUrl: schema.storeSettings.mapUrl,
        mapEmbedUrl: schema.storeSettings.mapEmbedUrl,
        timezone: schema.storeSettings.timezone,
      })
      .from(schema.storeSettings)
      .where(sql`${schema.storeSettings.singletonGuard} = true`)
      .limit(1);

    if (!settings) {
      return {
        storeName: 'Cahaya Maspul',
        address: null,
        phone: null,
        whatsapp: null,
        openingHours: null,
        mapUrl: null,
        mapEmbedUrl: null,
        timezone: 'Asia/Makassar',
      };
    }

    return settings;
  }

  async updateSettings(actor: AuthenticatedUser, dto: UpdateStoreSettingsDto) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const txDb = drizzle(client, { schema });

      const lockedRes = await client.query<{
        id: string;
        store_name: string;
        max_active_pos_devices: number;
        max_cashier_discount_pct: string | null;
        address: string | null;
        phone: string | null;
        whatsapp: string | null;
        opening_hours: string | null;
      }>(
        `SELECT id, store_name, max_active_pos_devices, max_cashier_discount_pct, address, phone, whatsapp, opening_hours
         FROM store_settings
         WHERE singleton_guard = true
         FOR UPDATE`,
      );

      const current = lockedRes.rows[0];
      if (!current) {
        await client.query('ROLLBACK');
        throw new NotFoundException({
          code: 'RESOURCE_NOT_FOUND',
          message: 'Konfigurasi toko belum diinisialisasi.',
        });
      }

      if (dto.maxActivePosDevices !== undefined) {
        const countRes = await client.query<{ active_count: string }>(
          `SELECT COUNT(*)::text AS active_count FROM devices WHERE status = 'ACTIVE'`,
        );
        const activeCount = Number(countRes.rows[0]?.active_count ?? '0');
        if (dto.maxActivePosDevices < activeCount) {
          await client.query('ROLLBACK');
          throw new ConflictException({
            code: 'DEVICE_LIMIT_REACHED',
            message: `Kuota baru (${dto.maxActivePosDevices}) tidak boleh lebih kecil dari jumlah perangkat aktif saat ini (${activeCount}). Cabut kelebihan perangkat terlebih dahulu.`,
          });
        }
      }

      const updateValues: Partial<typeof schema.storeSettings.$inferInsert> = {
        updatedBy: actor.userId,
        updatedAt: new Date(),
      };
      if (dto.storeName !== undefined) updateValues.storeName = dto.storeName.trim();
      if (dto.address !== undefined) updateValues.address = dto.address;
      if (dto.phone !== undefined) updateValues.phone = dto.phone;
      if (dto.whatsapp !== undefined) updateValues.whatsapp = dto.whatsapp;
      if (dto.openingHours !== undefined) updateValues.openingHours = dto.openingHours;
      if (dto.mapUrl !== undefined) updateValues.mapUrl = dto.mapUrl;
      if (dto.mapEmbedUrl !== undefined) updateValues.mapEmbedUrl = dto.mapEmbedUrl;
      if (dto.receiptHeader !== undefined) updateValues.receiptHeader = dto.receiptHeader;
      if (dto.receiptFooter !== undefined) updateValues.receiptFooter = dto.receiptFooter;
      if (dto.maxActivePosDevices !== undefined) {
        updateValues.maxActivePosDevices = dto.maxActivePosDevices;
      }
      if (dto.maxCashierDiscountPct !== undefined) {
        const pct2 = parseScaled2(dto.maxCashierDiscountPct);
        if (pct2 < 0n || pct2 > 10_000n) {
          await client.query('ROLLBACK');
          throw new BadRequestException({
            code: 'VALIDATION_ERROR',
            message: 'maxCashierDiscountPct harus berada di antara 0.00 dan 100.00.',
          });
        }
        updateValues.maxCashierDiscountPct = formatScaled2(pct2);
      }

      const [updated] = await txDb
        .update(schema.storeSettings)
        .set(updateValues)
        .where(eq(schema.storeSettings.id, current.id))
        .returning();

      await insertAuditLog(txDb, {
        actorId: actor.userId,
        actorRole: actor.role,
        deviceId: actor.deviceId ?? null,
        action: 'SETTINGS_UPDATED',
        entityType: 'store_settings',
        entityId: updated.id,
        beforeData: {
          storeName: current.store_name,
          maxActivePosDevices: current.max_active_pos_devices,
          maxCashierDiscountPct: current.max_cashier_discount_pct,
          address: current.address,
          phone: current.phone,
          whatsapp: current.whatsapp,
          openingHours: current.opening_hours,
        },
        afterData: {
          storeName: updated.storeName,
          maxActivePosDevices: updated.maxActivePosDevices,
          maxCashierDiscountPct: updated.maxCashierDiscountPct,
          address: updated.address,
          phone: updated.phone,
          whatsapp: updated.whatsapp,
          openingHours: updated.openingHours,
        },
      });

      await client.query('COMMIT');
      return updated;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore
      }
      throw error;
    } finally {
      client.release();
    }
  }
}
