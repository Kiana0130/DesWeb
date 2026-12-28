import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool, PoolClient } from 'pg';

import { insertAuditLog } from '../common/audit/audit-log.util.js';
import type { AuthenticatedUser } from '../common/auth/auth.types.js';
import { hashPin, verifyPassword, verifyPin } from '../common/security/password.util.js';
import {
  computeCostIdr,
  exceedsDiscountThreshold,
  parseScaled3,
  parseScaled4,
} from '../common/utils/decimal.util.js';
import { DRIZZLE_DB, PG_POOL } from '../database/database.constants.js';
import type { DrizzleDb } from '../database/database.provider.js';
import * as schema from '../database/schema/index.js';
import type { OwnerApprovalDto, SetOwnerPinDto } from './dto/auth.dto.js';

const APPROVAL_TOKEN_TTL_SECONDS = 300; // 5 menit
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface OwnerApprovalTokenPayload {
  type: 'OWNER_OVERRIDE_APPROVAL';
  jti: string;
  approverId: string;
  cashierId: string;
  deviceId: string;
  productUnitId: string;
  finalUnitPrice: number;
}

export interface VerifiedApprovalContext {
  approverId: string;
  approvalJti: string;
  approvalMethod: 'OWNER_PIN';
}

export interface OverridePolicyEvaluation {
  isPriceOverridden: boolean;
  defaultUnitPrice: number;
  finalUnitPrice: number;
  unitCostEstimate: number;
  maxCashierDiscountPct: string;
  exceedsDiscountLimit: boolean;
  atOrBelowCost: boolean;
  requiresOwnerApproval: boolean;
}

@Injectable()
export class OwnerApprovalService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
    private readonly jwtService: JwtService,
  ) {}

  /**
   * Mengatur atau mengubah PIN persetujuan 6 digit khusus akun OWNER (OPEN-02).
   * Wajib memverifikasi ulang password Owner aktif; tidak pernah mengembalikan atau mencatat PIN/hash.
   */
  async setOwnerPin(actor: AuthenticatedUser, dto: SetOwnerPinDto): Promise<{ pinConfigured: true }> {
    if (actor.role !== 'OWNER') {
      throw new ForbiddenException({
        code: 'FORBIDDEN_ROLE',
        message: 'Hanya akun OWNER yang dapat mengatur PIN persetujuan.',
      });
    }

    if (dto.pin !== dto.confirmPin) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'PIN dan konfirmasi PIN tidak cocok.',
      });
    }

    const [owner] = await this.db
      .select({
        id: schema.users.id,
        passwordHash: schema.users.passwordHash,
        pinHash: schema.users.pinHash,
        isActive: schema.users.isActive,
      })
      .from(schema.users)
      .where(and(eq(schema.users.id, actor.userId), eq(schema.users.role, 'OWNER')))
      .limit(1);

    if (!owner || !owner.isActive) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Akun OWNER tidak aktif.',
      });
    }

    const passwordOk = await verifyPassword(owner.passwordHash, dto.currentPassword);
    if (!passwordOk) {
      await insertAuditLog(this.db, {
        actorId: actor.userId,
        actorRole: actor.role,
        deviceId: actor.deviceId ?? null,
        action: 'OWNER_PIN_CHANGE_DENIED',
        entityType: 'user',
        entityId: actor.userId,
        metadata: { reason: 'INVALID_CURRENT_PASSWORD' },
      });
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Password Owner saat ini tidak valid.',
      });
    }

    const hadPinBefore = Boolean(owner.pinHash);
    const newPinHash = await hashPin(dto.pin);

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const txDb = drizzle(client, { schema });

      await txDb
        .update(schema.users)
        .set({
          pinHash: newPinHash,
          updatedAt: new Date(),
        })
        .where(eq(schema.users.id, owner.id));

      await insertAuditLog(txDb, {
        actorId: actor.userId,
        actorRole: actor.role,
        deviceId: actor.deviceId ?? null,
        action: hadPinBefore ? 'OWNER_PIN_UPDATED' : 'OWNER_PIN_SET',
        entityType: 'user',
        entityId: owner.id,
        metadata: { hadPinBefore },
      });

      await client.query('COMMIT');
      return { pinConfigured: true };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Memverifikasi PIN 6 digit Owner yang dimasukkan pada perangkat POS aktif (OPEN-02).
   * Menerbitkan approvalToken berumur pendek terikat ke (cashierId, deviceId, productUnitId, finalUnitPrice)
   * TANPA membuat sesi login Owner atau meningkatkan hak akses kasir.
   */
  async issueOwnerApprovalToken(actor: AuthenticatedUser, dto: OwnerApprovalDto) {
    if (!actor.deviceId) {
      throw new ForbiddenException({
        code: 'DEVICE_NOT_ACTIVE',
        message: 'Persetujuan Owner hanya dapat diminta dari perangkat POS yang aktif.',
      });
    }

    const [unit] = await this.db
      .select({ id: schema.productUnits.id, isActive: schema.productUnits.isActive })
      .from(schema.productUnits)
      .where(eq(schema.productUnits.id, dto.productUnitId))
      .limit(1);

    if (!unit || !unit.isActive) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'Satuan produk tidak ditemukan atau tidak aktif.',
      });
    }

    const [owner] = await this.db
      .select({
        id: schema.users.id,
        fullName: schema.users.fullName,
        pinHash: schema.users.pinHash,
        isActive: schema.users.isActive,
      })
      .from(schema.users)
      .where(and(eq(schema.users.role, 'OWNER'), eq(schema.users.isActive, true)))
      .limit(1);

    if (!owner || !owner.pinHash) {
      await insertAuditLog(this.db, {
        actorId: actor.userId,
        actorRole: actor.role,
        deviceId: actor.deviceId,
        action: 'OWNER_APPROVAL_DENIED',
        entityType: 'product_unit',
        entityId: dto.productUnitId,
        metadata: {
          reason: 'OWNER_PIN_NOT_SET',
          finalUnitPrice: dto.finalUnitPrice,
        },
      });
      throw new ConflictException({
        code: 'OWNER_PIN_NOT_SET',
        message:
          'PIN persetujuan Owner belum diatur. Owner harus mengatur PIN 6 digit terlebih dahulu.',
      });
    }

    const pinValid = await verifyPin(owner.pinHash, dto.ownerPin);
    if (!pinValid) {
      await insertAuditLog(this.db, {
        actorId: actor.userId,
        actorRole: actor.role,
        deviceId: actor.deviceId,
        action: 'OWNER_APPROVAL_DENIED',
        entityType: 'product_unit',
        entityId: dto.productUnitId,
        metadata: {
          reason: 'INVALID_OWNER_PIN',
          finalUnitPrice: dto.finalUnitPrice,
        },
      });
      throw new UnauthorizedException({
        code: 'INVALID_OWNER_PIN',
        message: 'PIN Owner tidak valid.',
      });
    }

    const jti = randomUUID();
    const payload: OwnerApprovalTokenPayload = {
      type: 'OWNER_OVERRIDE_APPROVAL',
      jti,
      approverId: owner.id,
      cashierId: actor.userId,
      deviceId: actor.deviceId,
      productUnitId: dto.productUnitId,
      finalUnitPrice: dto.finalUnitPrice,
    };

    const approvalToken = await this.jwtService.signAsync(payload, {
      expiresIn: APPROVAL_TOKEN_TTL_SECONDS,
    });

    await insertAuditLog(this.db, {
      actorId: actor.userId,
      actorRole: actor.role,
      deviceId: actor.deviceId,
      action: 'OWNER_APPROVAL_GRANTED',
      entityType: 'product_unit',
      entityId: dto.productUnitId,
      metadata: {
        approverId: owner.id,
        approvalMethod: 'OWNER_PIN',
        approvalJti: jti,
        finalUnitPrice: dto.finalUnitPrice,
        reason: dto.reason?.trim() || null,
      },
    });

    return {
      approvalToken,
      expiresInSeconds: APPROVAL_TOKEN_TTL_SECONDS,
      approvalMethod: 'OWNER_PIN' as const,
      approvedBy: {
        id: owner.id,
        fullName: owner.fullName,
      },
      productUnitId: dto.productUnitId,
      finalUnitPrice: dto.finalUnitPrice,
    };
  }

  /**
   * Mengevaluasi kebijakan diskon & harga modal (OPEN-03) secara murni di backend:
   * - Tanpa approval: discountPct <= maxCashierDiscountPct (bawaan 5.00%) DAN finalUnitPrice > unitCostEstimate.
   * - Wajib approval: discountPct > maxCashierDiscountPct ATAU finalUnitPrice <= unitCostEstimate
   *   (harga sama dengan atau di bawah modal selalu wajib persetujuan Owner).
   */
  evaluateOverridePolicy(params: {
    defaultUnitPrice: number;
    overridePrice: number | null | undefined;
    poolAvgUnitCost: string;
    deductionQty: string;
    maxCashierDiscountPct: string;
  }): OverridePolicyEvaluation {
    const unitCostEstimate = computeCostIdr(
      parseScaled4(params.poolAvgUnitCost),
      parseScaled3(params.deductionQty),
    );

    const finalUnitPrice = params.overridePrice ?? params.defaultUnitPrice;
    const isPriceOverridden =
      params.overridePrice !== null &&
      params.overridePrice !== undefined &&
      params.overridePrice !== params.defaultUnitPrice;

    if (!isPriceOverridden) {
      return {
        isPriceOverridden: false,
        defaultUnitPrice: params.defaultUnitPrice,
        finalUnitPrice,
        unitCostEstimate,
        maxCashierDiscountPct: params.maxCashierDiscountPct,
        exceedsDiscountLimit: false,
        atOrBelowCost: false,
        requiresOwnerApproval: false,
      };
    }

    const exceedsDiscountLimit = exceedsDiscountThreshold(
      params.defaultUnitPrice,
      finalUnitPrice,
      params.maxCashierDiscountPct,
    );
    const atOrBelowCost = finalUnitPrice <= unitCostEstimate;
    const requiresOwnerApproval = exceedsDiscountLimit || atOrBelowCost;

    return {
      isPriceOverridden: true,
      defaultUnitPrice: params.defaultUnitPrice,
      finalUnitPrice,
      unitCostEstimate,
      maxCashierDiscountPct: params.maxCashierDiscountPct,
      exceedsDiscountLimit,
      atOrBelowCost,
      requiresOwnerApproval,
    };
  }

  /**
   * Memverifikasi approvalToken terhadap konteks item/harga/perangkat/kasir dan status konsumsi
   * persisten di PostgreSQL (`owner_approval_token_consumptions`, PRIMARY KEY `jti`):
   * - Jika `txClient` diberikan (saat checkout POS): melakukan `INSERT ... ON CONFLICT (jti) DO NOTHING`
   *   secara atomik di dalam transaksi checkout sehingga dua checkout paralel tidak dapat
   *   memakai token yang sama, dan rollback transaksi otomatis membatalkan konsumsi bila checkout gagal.
   * - Jika `txClient` tidak diberikan (validasi keranjang read-only): memeriksa tabel persisten tanpa mengonsumsi.
   */
  async verifyApprovalToken(
    token: string | null | undefined,
    context: {
      cashierId: string;
      deviceId: string;
      productUnitId: string;
      finalUnitPrice: number;
    },
    txClient?: PoolClient,
  ): Promise<VerifiedApprovalContext> {
    if (!token || !token.trim()) {
      throw new ForbiddenException({
        code: 'OVERRIDE_APPROVAL_REQUIRED',
        message:
          'Harga khusus melampaui batas diskon kasir atau sama dengan/di bawah modal. Persetujuan PIN Owner wajib diberikan.',
      });
    }

    let decoded: OwnerApprovalTokenPayload & { exp?: number };
    try {
      decoded = await this.jwtService.verifyAsync<OwnerApprovalTokenPayload & { exp?: number }>(
        token.trim(),
      );
    } catch {
      throw new ForbiddenException({
        code: 'OVERRIDE_APPROVAL_REQUIRED',
        message: 'Token persetujuan Owner tidak valid atau telah kedaluwarsa.',
      });
    }

    if (
      decoded.type !== 'OWNER_OVERRIDE_APPROVAL' ||
      !decoded.jti ||
      !UUID_REGEX.test(decoded.jti) ||
      !decoded.approverId ||
      decoded.cashierId !== context.cashierId ||
      decoded.deviceId !== context.deviceId ||
      decoded.productUnitId !== context.productUnitId ||
      decoded.finalUnitPrice !== context.finalUnitPrice
    ) {
      throw new ForbiddenException({
        code: 'OVERRIDE_APPROVAL_REQUIRED',
        message:
          'Token persetujuan Owner tidak sesuai dengan konteks kasir, perangkat, item, atau harga target.',
      });
    }

    const queryRunner = txClient ?? this.pool;
    const approverRes = await queryRunner.query<{ id: string; role: string; is_active: boolean }>(
      `SELECT id, role, is_active FROM users WHERE id = $1 LIMIT 1`,
      [decoded.approverId],
    );
    const approver = approverRes.rows[0];
    if (!approver || !approver.is_active || approver.role !== 'OWNER') {
      throw new ForbiddenException({
        code: 'OVERRIDE_APPROVAL_REQUIRED',
        message: 'Pemberi persetujuan bukan akun OWNER yang aktif.',
      });
    }

    if (txClient) {
      const expiresAt = decoded.exp
        ? new Date(decoded.exp * 1000)
        : new Date(Date.now() + APPROVAL_TOKEN_TTL_SECONDS * 1000);

      // Atomik di dalam transaksi checkout: PRIMARY KEY (jti) memblokir race condition paralel
      // dan otomatis ter-rollback apabila checkout gagal sebelum COMMIT.
      const consumed = await txClient.query<{ jti: string }>(
        `INSERT INTO owner_approval_token_consumptions (
           jti, approver_id, cashier_id, device_id, product_unit_id, final_unit_price, expires_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (jti) DO NOTHING
         RETURNING jti`,
        [
          decoded.jti,
          approver.id,
          context.cashierId,
          context.deviceId,
          context.productUnitId,
          context.finalUnitPrice,
          expiresAt,
        ],
      );

      if (consumed.rows.length !== 1) {
        throw new ForbiddenException({
          code: 'OVERRIDE_APPROVAL_REQUIRED',
          message: 'Token persetujuan Owner sudah pernah digunakan dan tidak dapat dipakai ulang.',
        });
      }
    } else {
      const existing = await this.pool.query<{ jti: string }>(
        `SELECT jti FROM owner_approval_token_consumptions WHERE jti = $1 LIMIT 1`,
        [decoded.jti],
      );
      if (existing.rows.length > 0) {
        throw new ForbiddenException({
          code: 'OVERRIDE_APPROVAL_REQUIRED',
          message: 'Token persetujuan Owner sudah pernah digunakan dan tidak dapat dipakai ulang.',
        });
      }
    }

    return {
      approverId: approver.id,
      approvalJti: decoded.jti,
      approvalMethod: 'OWNER_PIN',
    };
  }

  /**
   * Mengaitkan `sale_id` ke baris konsumsi token di dalam transaksi checkout yang sama
   * setelah record `sales` berhasil dibuat.
   */
  async attachSaleToConsumedTokens(
    txClient: PoolClient,
    jtis: string[],
    saleId: string,
  ): Promise<void> {
    if (jtis.length === 0) {
      return;
    }
    await txClient.query(
      `UPDATE owner_approval_token_consumptions
       SET sale_id = $2
       WHERE jti = ANY($1::uuid[])`,
      [jtis, saleId],
    );
  }

  /**
   * Membersihkan record konsumsi token yang telah melewati masa berlaku JWT (`expires_at`)
   * plus grace buffer (default 1 jam) sehingga tidak mengganggu transaksi aktif mana pun.
   */
  async cleanupExpiredConsumedTokens(graceSeconds = 3600): Promise<number> {
    const safeGrace = Math.max(0, Math.floor(graceSeconds));
    const res = await this.pool.query(
      `DELETE FROM owner_approval_token_consumptions
       WHERE expires_at < NOW() - ($1::int * INTERVAL '1 second')`,
      [safeGrace],
    );
    return res.rowCount ?? 0;
  }
}
