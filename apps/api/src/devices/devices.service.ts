import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { desc, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';

import { insertAuditLog } from '../common/audit/audit-log.util.js';
import type { AuthenticatedUser } from '../common/auth/auth.types.js';
import { DRIZZLE_DB, PG_POOL } from '../database/database.constants.js';
import type { DrizzleDb } from '../database/database.provider.js';
import * as schema from '../database/schema/index.js';

@Injectable()
export class DevicesService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
  ) {}

  async listDevices() {
    const [settings] = await this.db
      .select({ maxActivePosDevices: schema.storeSettings.maxActivePosDevices })
      .from(schema.storeSettings)
      .where(sql`${schema.storeSettings.singletonGuard} = true`)
      .limit(1);

    const items = await this.db
      .select({
        id: schema.devices.id,
        deviceIdentifier: schema.devices.deviceIdentifier,
        name: schema.devices.name,
        platform: schema.devices.platform,
        osVersion: schema.devices.osVersion,
        appVersion: schema.devices.appVersion,
        status: schema.devices.status,
        registeredBy: schema.devices.registeredBy,
        approvedBy: schema.devices.approvedBy,
        approvedAt: schema.devices.approvedAt,
        revokedAt: schema.devices.revokedAt,
        lastSeenAt: schema.devices.lastSeenAt,
        createdAt: schema.devices.createdAt,
        updatedAt: schema.devices.updatedAt,
      })
      .from(schema.devices)
      .orderBy(desc(schema.devices.createdAt));

    const activeCount = items.filter((d) => d.status === 'ACTIVE').length;

    return {
      quota: {
        activeCount,
        maxActivePosDevices: settings?.maxActivePosDevices ?? 5,
      },
      devices: items,
    };
  }

  async activateDevice(actor: AuthenticatedUser, deviceId: string) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const txDb = drizzle(client, { schema });

      // Kunci baris singleton store_settings FOR UPDATE untuk serialisasi kuota perangkat aktif.
      const settingsRes = await client.query<{ max_active_pos_devices: number }>(
        `SELECT max_active_pos_devices FROM store_settings WHERE singleton_guard = true FOR UPDATE`,
      );

      const maxActive = settingsRes.rows[0]?.max_active_pos_devices;
      if (maxActive === undefined) {
        await client.query('ROLLBACK');
        throw new NotFoundException({
          code: 'RESOURCE_NOT_FOUND',
          message: 'Konfigurasi store_settings belum diinisialisasi.',
        });
      }

      const deviceRes = await client.query<{
        id: string;
        device_identifier: string;
        name: string;
        status: string;
      }>(`SELECT id, device_identifier, name, status FROM devices WHERE id = $1 FOR UPDATE`, [
        deviceId,
      ]);

      const device = deviceRes.rows[0];
      if (!device) {
        await client.query('ROLLBACK');
        throw new NotFoundException({
          code: 'RESOURCE_NOT_FOUND',
          message: 'Perangkat POS tidak ditemukan.',
        });
      }

      if (device.status !== 'PENDING') {
        await client.query('ROLLBACK');
        throw new ConflictException({
          code: 'INVALID_STATUS_TRANSITION',
          message: `Perangkat berstatus ${device.status} tidak dapat diaktifkan dari status tersebut.`,
        });
      }

      const countRes = await client.query<{ active_count: string }>(
        `SELECT COUNT(*)::text AS active_count FROM devices WHERE status = 'ACTIVE'`,
      );
      const activeCount = Number(countRes.rows[0]?.active_count ?? '0');

      if (activeCount >= maxActive) {
        await client.query('ROLLBACK');
        throw new ConflictException({
          code: 'DEVICE_LIMIT_REACHED',
          message: `Batas maksimal perangkat POS aktif (${maxActive}) telah tercapai.`,
        });
      }

      const now = new Date();
      const [updated] = await txDb
        .update(schema.devices)
        .set({
          status: 'ACTIVE',
          approvedBy: actor.userId,
          approvedAt: now,
          updatedAt: now,
        })
        .where(eq(schema.devices.id, deviceId))
        .returning();

      await insertAuditLog(txDb, {
        actorId: actor.userId,
        actorRole: actor.role,
        deviceId: actor.deviceId ?? null,
        action: 'DEVICE_ACTIVATED',
        entityType: 'device',
        entityId: updated.id,
        beforeData: { status: device.status },
        afterData: {
          status: updated.status,
          approvedBy: updated.approvedBy,
          approvedAt: updated.approvedAt,
        },
        metadata: {
          activeCountAfter: activeCount + 1,
          maxActivePosDevices: maxActive,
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

  async revokeDevice(actor: AuthenticatedUser, deviceId: string) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const txDb = drizzle(client, { schema });

      const deviceRes = await client.query<{ id: string; status: string }>(
        `SELECT id, status FROM devices WHERE id = $1 FOR UPDATE`,
        [deviceId],
      );

      const device = deviceRes.rows[0];
      if (!device) {
        await client.query('ROLLBACK');
        throw new NotFoundException({
          code: 'RESOURCE_NOT_FOUND',
          message: 'Perangkat POS tidak ditemukan.',
        });
      }

      if (device.status === 'REVOKED') {
        await client.query('ROLLBACK');
        throw new ConflictException({
          code: 'INVALID_STATUS_TRANSITION',
          message: 'Perangkat sudah berstatus REVOKED.',
        });
      }

      const now = new Date();
      const [updated] = await txDb
        .update(schema.devices)
        .set({
          status: 'REVOKED',
          revokedAt: now,
          updatedAt: now,
        })
        .where(eq(schema.devices.id, deviceId))
        .returning();

      const revokeRes = await client.query(
        `UPDATE refresh_tokens SET revoked_at = NOW() WHERE device_id = $1 AND revoked_at IS NULL`,
        [deviceId],
      );

      await insertAuditLog(txDb, {
        actorId: actor.userId,
        actorRole: actor.role,
        deviceId: actor.deviceId ?? null,
        action: 'DEVICE_REVOKED',
        entityType: 'device',
        entityId: updated.id,
        beforeData: { status: device.status },
        afterData: { status: 'REVOKED', revokedAt: updated.revokedAt },
        metadata: { revokedTokensCount: revokeRes.rowCount ?? 0 },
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
