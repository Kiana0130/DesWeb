import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool, PoolClient } from 'pg';

import { PG_POOL } from '../database/database.constants.js';
import type { DrizzleDb } from '../database/database.provider.js';
import * as schema from '../database/schema/index.js';

export const IDEMPOTENCY_KEY_HEADER = 'idempotency-key';
export const IDEMPOTENT_REPLAYED_HEADER = 'X-Idempotent-Replayed';

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type IdempotencyResourceType =
  | 'SALE'
  | 'SALE_RETURN'
  | 'WEB_ORDER'
  | 'STOCK_OPENING'
  | 'STOCK_ADJUSTMENT'
  | 'PACKAGE_BREAK'
  | 'PURCHASE'
  | 'PAYMENT';

export interface IdempotencyExecutionOutput<TBody = unknown> {
  statusCode: number;
  responseBody: TBody;
  resourceType: IdempotencyResourceType;
  resourceId: string;
}

export interface IdempotencyResult<TBody = unknown> {
  replayed: boolean;
  statusCode: number;
  body: TBody;
}

export interface IdempotencyExecuteOptions<TBody = unknown> {
  idempotencyKey: string | undefined;
  /** Stabil dari HTTP method + template rute operasi, mis. POST:/api/v1/pos/sales */
  scope: string;
  /** Ditetapkan server-side: user:<UUID> atau public:web-order (TIDAK PERNAH dari client/IP) */
  actorScope: string;
  /** Seluruh parameter path & body request yang harus identik pada retry */
  hashInput: unknown;
  /** Lease timeout detik untuk recovery crash worker (default 60s) */
  leaseSeconds?: number;
  /** Eksekusi bisnis di dalam Tx 2 yang sudah memegang klaim PROCESSING */
  run: (client: PoolClient, txDb: DrizzleDb) => Promise<IdempotencyExecutionOutput<TBody>>;
}

function canonicalize(value: unknown): unknown {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => canonicalize(item));
  }
  const obj = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(obj).sort()) {
    const val = obj[key];
    if (val !== undefined) {
      sorted[key] = canonicalize(val);
    }
  }
  return sorted;
}

export function computeRequestHash(hashInput: unknown): string {
  const canonicalJson = JSON.stringify(canonicalize(hashInput));
  return createHash('sha256').update(canonicalJson).digest('hex');
}

export function assertValidIdempotencyKey(rawKey: string | undefined): string {
  const trimmed = rawKey?.trim() ?? '';
  if (!trimmed) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'Header Idempotency-Key (UUID v4) wajib disertakan untuk operasi ini.',
    });
  }
  if (!UUID_V4_REGEX.test(trimmed)) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'Header Idempotency-Key harus berupa UUID v4 yang valid.',
    });
  }
  return trimmed.toLowerCase();
}

export class IdempotencyInProgressException extends ConflictException {
  constructor() {
    super({
      code: 'IDEMPOTENCY_IN_PROGRESS',
      message: 'Permintaan identik sedang diproses. Silakan coba ulang beberapa saat lagi.',
    });
  }
}

interface ExistingClaimRow {
  id: string;
  request_hash: string;
  status: 'PROCESSING' | 'COMPLETED';
  response_status_code: number | null;
  response_body: unknown;
  is_lease_expired: boolean;
}

@Injectable()
export class IdempotencyService {
  private readonly logger = new Logger(IdempotencyService.name);

  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  /**
   * Menjalankan operasi bisnis dengan pola Two-Phase Claim berbasis `idempotency_records`:
   * - Tx 1 (singkat, langsung COMMIT): mengklaim status PROCESSING + locked_until sehingga
   *   langsung terlihat oleh request paralel lainnya pada isolasi READ COMMITTED PostgreSQL.
   * - Tx 2 (atomik): mengunci klaim FOR UPDATE, menjalankan logika bisnis, dan menyimpan
   *   status COMPLETED + response_body dalam satu transaksi ACID.
   * - Cleanup Tx 3 (jika Tx 2 gagal): menghapus klaim PROCESSING agar retry setelah error
   *   tidak terkunci permanen.
   */
  async execute<TBody = unknown>(
    options: IdempotencyExecuteOptions<TBody>,
  ): Promise<IdempotencyResult<TBody>> {
    const idempotencyKey = assertValidIdempotencyKey(options.idempotencyKey);
    const requestHash = computeRequestHash(options.hashInput);
    const leaseSeconds = options.leaseSeconds ?? 60;

    // ── PHASE 1: Claim (Tx 1 singkat, langsung COMMIT) ────────────────────────
    let claimId: string;
    const claimClient = await this.pool.connect();
    try {
      await claimClient.query('BEGIN');

      const inserted = await claimClient.query<{ id: string }>(
        `INSERT INTO idempotency_records (
           scope, actor_scope, idempotency_key, request_hash, status, locked_until, expires_at
         )
         VALUES (
           $1, $2, $3, $4, 'PROCESSING',
           NOW() + ($5::int * INTERVAL '1 second'),
           NOW() + INTERVAL '30 days'
         )
         ON CONFLICT (scope, actor_scope, idempotency_key) DO NOTHING
         RETURNING id`,
        [options.scope, options.actorScope, idempotencyKey, requestHash, leaseSeconds],
      );

      if (inserted.rows.length === 1) {
        claimId = inserted.rows[0].id;
        await claimClient.query('COMMIT');
      } else {
        const existingRes = await claimClient.query<ExistingClaimRow>(
          `SELECT id, request_hash, status, response_status_code, response_body,
                  (locked_until <= NOW()) AS is_lease_expired
           FROM idempotency_records
           WHERE scope = $1 AND actor_scope = $2 AND idempotency_key = $3`,
          [options.scope, options.actorScope, idempotencyKey],
        );

        const existing = existingRes.rows[0];
        if (!existing) {
          // Concurrent cleanup deleted the failed claim right between INSERT and SELECT -> retry safely
          await claimClient.query('ROLLBACK');
          throw new IdempotencyInProgressException();
        }

        if (existing.request_hash !== requestHash) {
          await claimClient.query('COMMIT');
          throw new ConflictException({
            code: 'IDEMPOTENCY_KEY_CONFLICT',
            message:
              'Idempotency-Key yang sama tidak boleh digunakan kembali dengan payload atau target berbeda.',
          });
        }

        if (existing.status === 'COMPLETED') {
          await claimClient.query('COMMIT');
          return {
            replayed: true,
            statusCode: existing.response_status_code ?? 200,
            body: existing.response_body as TBody,
          };
        }

        // status === 'PROCESSING'
        if (!existing.is_lease_expired) {
          await claimClient.query('COMMIT');
          throw new IdempotencyInProgressException();
        }

        // Stale lease takeover (atomic recovery after worker crash)
        const takeover = await claimClient.query<{ id: string }>(
          `UPDATE idempotency_records
           SET locked_until = NOW() + ($2::int * INTERVAL '1 second'),
               updated_at = NOW()
           WHERE id = $1
             AND status = 'PROCESSING'
             AND locked_until <= NOW()
           RETURNING id`,
          [existing.id, leaseSeconds],
        );

        await claimClient.query('COMMIT');

        if (takeover.rows.length !== 1) {
          throw new IdempotencyInProgressException();
        }
        claimId = takeover.rows[0].id;
      }
    } catch (error) {
      try {
        await claimClient.query('ROLLBACK');
      } catch {
        // Already committed or rolled back
      }
      throw error;
    } finally {
      claimClient.release();
    }

    // ── PHASE 2: Execute business tx + mark COMPLETED atomically (Tx 2) ───────
    const execClient = await this.pool.connect();
    try {
      await execClient.query('BEGIN');

      const lockClaim = await execClient.query<{ id: string; status: string }>(
        `SELECT id, status FROM idempotency_records WHERE id = $1 FOR UPDATE`,
        [claimId],
      );
      if (lockClaim.rows.length !== 1 || lockClaim.rows[0].status !== 'PROCESSING') {
        await execClient.query('ROLLBACK');
        throw new IdempotencyInProgressException();
      }

      const txDb = drizzle(execClient, { schema });
      const output = await options.run(execClient, txDb);

      await execClient.query(
        `UPDATE idempotency_records
         SET status = 'COMPLETED',
             response_status_code = $2,
             response_body = $3::jsonb,
             resource_type = $4,
             resource_id = $5,
             updated_at = NOW()
         WHERE id = $1`,
        [
          claimId,
          output.statusCode,
          JSON.stringify(output.responseBody),
          output.resourceType,
          output.resourceId,
        ],
      );

      await execClient.query('COMMIT');
      return {
        replayed: false,
        statusCode: output.statusCode,
        body: output.responseBody,
      };
    } catch (error) {
      try {
        await execClient.query('ROLLBACK');
      } catch {
        // Ignore rollback errors
      }

      // Cleanup Tx 3: release PROCESSING claim so failed requests never lock out retries
      await this.releaseProcessingClaim(claimId);
      throw error;
    } finally {
      execClient.release();
    }
  }

  private async releaseProcessingClaim(claimId: string): Promise<void> {
    const cleanupClient = await this.pool.connect();
    try {
      await cleanupClient.query(
        `DELETE FROM idempotency_records WHERE id = $1 AND status = 'PROCESSING'`,
        [claimId],
      );
    } catch (cleanupErr: unknown) {
      this.logger.warn(`Gagal membersihkan klaim idempotency ${claimId}: ${String(cleanupErr)}`);
    } finally {
      cleanupClient.release();
    }
  }
}
