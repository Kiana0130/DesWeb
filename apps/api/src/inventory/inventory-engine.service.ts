import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';

import {
  computeMwaScaled4,
  formatScaled3,
  formatScaled4,
  parseScaled3,
  parseScaled4,
} from '../common/utils/decimal.util.js';
import type { DrizzleDb } from '../database/database.provider.js';
import * as schema from '../database/schema/index.js';

export type StockMovementType =
  | 'OPENING_BALANCE'
  | 'PURCHASE_IN'
  | 'SALE_OUT'
  | 'SALE_RETURN_IN'
  | 'PACKAGE_BREAK_OUT'
  | 'PACKAGE_BREAK_IN'
  | 'ADJUSTMENT_IN'
  | 'ADJUSTMENT_OUT'
  | 'WEB_ORDER_RESERVE'
  | 'WEB_ORDER_RELEASE'
  | 'WEB_ORDER_FULFILL';

export type StockReferenceType =
  | 'OPENING'
  | 'PURCHASE'
  | 'SALE'
  | 'SALE_RETURN'
  | 'PACKAGE_BREAK'
  | 'ADJUSTMENT'
  | 'WEB_ORDER';

export interface LockedStockPool {
  id: string;
  productId: string;
  name: string;
  baseUnit: string;
  onHandQty3: bigint;
  reservedQty3: bigint;
  minStockQty3: bigint;
  targetStockQty3: bigint;
  avgUnitCost4: bigint;
  lastMovementSeq: number;
  isActive: boolean;
}

export interface StockMutationInput {
  movementType: StockMovementType;
  /** Delta stok fisik (scale-3): positif untuk masuk, negatif untuk keluar, 0 untuk reserve/release */
  qtyDelta3: bigint;
  /** Delta reservasi (scale-3): positif untuk reserve, negatif untuk release/fulfill, 0 lainnya */
  reservedDelta3: bigint;
  /** Biaya per base unit (scale-4) untuk movement masuk yang menghitung ulang MWA */
  incomingUnitCost4?: bigint;
  referenceType: StockReferenceType;
  referenceId: string;
  reason?: string | null;
  actorId?: string | null;
  deviceId?: string | null;
  insufficientStockDetail?: Record<string, unknown>;
}

export interface StockMutationResult {
  movementId: string;
  poolSeq: number;
  onHandBefore: string;
  onHandAfter: string;
  reservedBefore: string;
  reservedAfter: string;
  unitCostSnapshot: string;
  avgCostBefore: string;
  avgCostAfter: string;
}

interface RawStockPoolRow {
  id: string;
  product_id: string;
  name: string;
  base_unit: string;
  on_hand_qty: string;
  reserved_qty: string;
  min_stock_qty: string;
  target_stock_qty: string;
  avg_unit_cost: string;
  last_movement_seq: string | number;
  is_active: boolean;
}

@Injectable()
export class InventoryEngineService {
  /**
   * Mengunci baris `stock_pools` secara deterministik (`ORDER BY id ASC FOR UPDATE`)
   * untuk mencegah deadlock pada transaksi multi-pool dan concurrency multi-kasir/web.
   */
  async lockStockPools(
    client: PoolClient,
    poolIds: string[],
  ): Promise<Map<string, LockedStockPool>> {
    const uniqueSortedIds = [...new Set(poolIds)].sort();
    if (uniqueSortedIds.length === 0) {
      return new Map();
    }

    const res = await client.query<RawStockPoolRow>(
      `SELECT id, product_id, name, base_unit, on_hand_qty, reserved_qty,
              min_stock_qty, target_stock_qty, avg_unit_cost, last_movement_seq, is_active
       FROM stock_pools
       WHERE id = ANY($1::uuid[])
       ORDER BY id ASC
       FOR UPDATE`,
      [uniqueSortedIds],
    );

    const lockedMap = new Map<string, LockedStockPool>();
    for (const row of res.rows) {
      lockedMap.set(row.id, {
        id: row.id,
        productId: row.product_id,
        name: row.name,
        baseUnit: row.base_unit,
        onHandQty3: parseScaled3(row.on_hand_qty),
        reservedQty3: parseScaled3(row.reserved_qty),
        minStockQty3: parseScaled3(row.min_stock_qty),
        targetStockQty3: parseScaled3(row.target_stock_qty),
        avgUnitCost4: parseScaled4(row.avg_unit_cost),
        lastMovementSeq: Number(row.last_movement_seq),
        isActive: row.is_active,
      });
    }

    for (const id of uniqueSortedIds) {
      if (!lockedMap.has(id)) {
        throw new NotFoundException({
          code: 'RESOURCE_NOT_FOUND',
          message: `Stock pool ${id} tidak ditemukan.`,
        });
      }
    }

    return lockedMap;
  }

  /**
   * Satu-satunya jalur resmi untuk memutasi saldo `stock_pools` dan menulis ledger `stock_movements`
   * secara atomik dalam transaksi database yang sama.
   */
  async applyMutation(
    client: PoolClient,
    txDb: DrizzleDb,
    pool: LockedStockPool,
    input: StockMutationInput,
  ): Promise<StockMutationResult> {
    const onHandBefore3 = pool.onHandQty3;
    const reservedBefore3 = pool.reservedQty3;
    const avgCostBefore4 = pool.avgUnitCost4;

    const onHandAfter3 = onHandBefore3 + input.qtyDelta3;
    const reservedAfter3 = reservedBefore3 + input.reservedDelta3;

    // Validasi anti stok negatif & invarian reserved <= on_hand
    if (onHandAfter3 < 0n || reservedAfter3 < 0n || reservedAfter3 > onHandAfter3) {
      const availableBefore3 = onHandBefore3 - reservedBefore3;
      throw new ConflictException({
        code: 'INSUFFICIENT_STOCK',
        message: `Stok tersedia pada pool "${pool.name}" tidak mencukupi (tersedia: ${formatScaled3(availableBefore3)} ${pool.baseUnit}).`,
        details: [
          {
            stockPoolId: pool.id,
            poolName: pool.name,
            availableBaseQty: formatScaled3(availableBefore3),
            ...input.insufficientStockDetail,
          },
        ],
      });
    }

    let unitCostSnapshot4 = avgCostBefore4;
    let avgCostAfter4 = avgCostBefore4;

    switch (input.movementType) {
      case 'OPENING_BALANCE':
      case 'PURCHASE_IN':
      case 'PACKAGE_BREAK_IN':
      case 'SALE_RETURN_IN': {
        const incomingCost4 = input.incomingUnitCost4 ?? avgCostBefore4;
        unitCostSnapshot4 = incomingCost4;
        avgCostAfter4 = computeMwaScaled4(
          onHandBefore3,
          avgCostBefore4,
          input.qtyDelta3,
          incomingCost4,
        );
        break;
      }
      case 'ADJUSTMENT_IN': {
        const incomingCost4 = input.incomingUnitCost4 ?? avgCostBefore4;
        unitCostSnapshot4 = incomingCost4;
        avgCostAfter4 = computeMwaScaled4(
          onHandBefore3,
          avgCostBefore4,
          input.qtyDelta3,
          incomingCost4,
        );
        break;
      }
      case 'SALE_OUT':
      case 'PACKAGE_BREAK_OUT':
      case 'ADJUSTMENT_OUT':
      case 'WEB_ORDER_RESERVE':
      case 'WEB_ORDER_RELEASE':
      case 'WEB_ORDER_FULFILL': {
        // Pengeluaran dan reservasi/pelepasan TIDAK mengubah avg_unit_cost pool.
        unitCostSnapshot4 = avgCostBefore4;
        avgCostAfter4 = avgCostBefore4;
        break;
      }
    }

    const nextSeq = pool.lastMovementSeq + 1;
    const onHandBeforeStr = formatScaled3(onHandBefore3);
    const onHandAfterStr = formatScaled3(onHandAfter3);
    const reservedBeforeStr = formatScaled3(reservedBefore3);
    const reservedAfterStr = formatScaled3(reservedAfter3);
    const qtyDeltaStr = formatScaled3(input.qtyDelta3);
    const reservedDeltaStr = formatScaled3(input.reservedDelta3);
    const unitCostSnapshotStr = formatScaled4(unitCostSnapshot4);
    const avgCostBeforeStr = formatScaled4(avgCostBefore4);
    const avgCostAfterStr = formatScaled4(avgCostAfter4);

    await client.query(
      `UPDATE stock_pools
       SET on_hand_qty = $2,
           reserved_qty = $3,
           avg_unit_cost = $4,
           last_movement_seq = $5,
           updated_at = NOW()
       WHERE id = $1`,
      [pool.id, onHandAfterStr, reservedAfterStr, avgCostAfterStr, nextSeq],
    );

    const [movement] = await txDb
      .insert(schema.stockMovements)
      .values({
        stockPoolId: pool.id,
        poolSeq: nextSeq,
        movementType: input.movementType,
        qtyDelta: qtyDeltaStr,
        reservedDelta: reservedDeltaStr,
        onHandBefore: onHandBeforeStr,
        onHandAfter: onHandAfterStr,
        reservedBefore: reservedBeforeStr,
        reservedAfter: reservedAfterStr,
        unitCostSnapshot: unitCostSnapshotStr,
        avgCostBefore: avgCostBeforeStr,
        avgCostAfter: avgCostAfterStr,
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        reason: input.reason?.trim() || null,
        actorId: input.actorId ?? null,
        deviceId: input.deviceId ?? null,
      })
      .returning({ id: schema.stockMovements.id });

    // Sinkronkan state in-memory agar mutasi berikutnya di transaksi yang sama tetap berurutan.
    pool.onHandQty3 = onHandAfter3;
    pool.reservedQty3 = reservedAfter3;
    pool.avgUnitCost4 = avgCostAfter4;
    pool.lastMovementSeq = nextSeq;

    return {
      movementId: movement.id,
      poolSeq: nextSeq,
      onHandBefore: onHandBeforeStr,
      onHandAfter: onHandAfterStr,
      reservedBefore: reservedBeforeStr,
      reservedAfter: reservedAfterStr,
      unitCostSnapshot: unitCostSnapshotStr,
      avgCostBefore: avgCostBeforeStr,
      avgCostAfter: avgCostAfterStr,
    };
  }
}
