import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Pool } from 'pg';

import { insertAuditLog } from '../common/audit/audit-log.util.js';
import type { AuthenticatedUser } from '../common/auth/auth.types.js';
import { formatScaled3, formatScaled4, parseScaled3, parseScaled4 } from '../common/utils/decimal.util.js';
import { DRIZZLE_DB, PG_POOL } from '../database/database.constants.js';
import type { DrizzleDb } from '../database/database.provider.js';

export type ReconciliationAnomalyCode =
  | 'NEW_POOL_NON_ZERO_STATE'
  | 'NEW_POOL_UNEXPECTED_MOVEMENTS'
  | 'NEW_POOL_UNEXPECTED_WEB_RESERVATION'
  | 'BALANCE_AGGREGATE_MISMATCH'
  | 'SEQUENCE_GAP_OR_COUNT_MISMATCH'
  | 'FIRST_MOVEMENT_NOT_ZERO_BASED'
  | 'BALANCE_CONTINUITY_BROKEN'
  | 'MWA_COST_CHAIN_BROKEN'
  | 'LAST_MOVEMENT_POOL_MISMATCH'
  | 'WEB_RESERVATION_MISMATCH';

export interface PoolReconciliationAnomaly {
  code: ReconciliationAnomalyCode;
  message: string;
  details?: Record<string, unknown>;
}

export interface PoolReconciliationResult {
  stockPoolId: string;
  productId: string;
  poolName: string;
  classification: 'NEW_EMPTY' | 'HEALTHY' | 'ANOMALY';
  lastMovementSeq: number;
  movementCount: number;
  onHandQty: string;
  reservedQty: string;
  avgUnitCost: string;
  activeWebReservedQty: string;
  anomalies: PoolReconciliationAnomaly[];
}

export interface ReconciliationReport {
  checkedAt: string;
  overallStatus: 'PASSED' | 'MISMATCH';
  totalPoolsChecked: number;
  healthyPools: number;
  newEmptyPools: number;
  anomalousPools: number;
  pools: PoolReconciliationResult[];
}

interface PoolRow {
  id: string;
  product_id: string;
  name: string;
  on_hand_qty: string;
  reserved_qty: string;
  avg_unit_cost: string;
  last_movement_seq: string | number;
}

interface SeqAggRow {
  movement_count: string;
  min_seq: string | null;
  max_seq: string | null;
  sum_qty_delta: string | null;
  sum_reserved_delta: string | null;
}

interface ChainAnomalyRow {
  pool_seq: string;
  prev_pool_seq: string | null;
  on_hand_before: string;
  prev_on_hand_after: string | null;
  reserved_before: string;
  prev_reserved_after: string | null;
  avg_cost_before: string;
  prev_avg_cost_after: string | null;
}

interface LastMovementRow {
  pool_seq: string;
  on_hand_after: string;
  reserved_after: string;
  avg_cost_after: string;
}

@Injectable()
export class ReconciliationService {
  private readonly logger = new Logger(ReconciliationService.name);

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
  ) {}

  /**
   * Menjalankan pemeriksaan rekonsiliasi READ-ONLY terhadap saldo `stock_pools`,
   * ledger `stock_movements` (COUNT/MIN/MAX/LAG sequence gap, kontinuitas saldo, rantai MWA),
   * serta reservasi aktif `web_orders`.
   * Tidak pernah memodifikasi saldo stok atau ledger.
   */
  async reconcile(
    actor?: Pick<AuthenticatedUser, 'userId' | 'role' | 'deviceId'>,
    stockPoolId?: string,
  ): Promise<ReconciliationReport> {
    const poolsRes = stockPoolId
      ? await this.pool.query<PoolRow>(
          `SELECT id, product_id, name, on_hand_qty, reserved_qty, avg_unit_cost, last_movement_seq
           FROM stock_pools
           WHERE id = $1
           ORDER BY id ASC`,
          [stockPoolId],
        )
      : await this.pool.query<PoolRow>(
          `SELECT id, product_id, name, on_hand_qty, reserved_qty, avg_unit_cost, last_movement_seq
           FROM stock_pools
           ORDER BY id ASC`,
        );

    if (stockPoolId && poolsRes.rows.length === 0) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'Stock pool tidak ditemukan.',
      });
    }

    const activeResRows = await this.pool.query<{
      stock_pool_id: string;
      reserved_sum: string;
    }>(
      `SELECT woi.stock_pool_id, COALESCE(SUM(woi.base_qty_required), 0)::text AS reserved_sum
       FROM web_order_items woi
       INNER JOIN web_orders wo ON wo.id = woi.web_order_id
       WHERE wo.stock_reserved = true
         AND wo.order_status IN ('diproses', 'siap_diambil')
       GROUP BY woi.stock_pool_id`,
    );
    const activeWebResMap = new Map<string, bigint>();
    for (const r of activeResRows.rows) {
      activeWebResMap.set(r.stock_pool_id, parseScaled3(r.reserved_sum));
    }

    const poolResults: PoolReconciliationResult[] = [];

    for (const poolRow of poolsRes.rows) {
      const anomalies: PoolReconciliationAnomaly[] = [];
      const lastSeq = Number(poolRow.last_movement_seq);
      const poolOnHand3 = parseScaled3(poolRow.on_hand_qty);
      const poolReserved3 = parseScaled3(poolRow.reserved_qty);
      const poolAvgCost4 = parseScaled4(poolRow.avg_unit_cost);
      const activeWebRes3 = activeWebResMap.get(poolRow.id) ?? 0n;

      const aggRes = await this.pool.query<SeqAggRow>(
        `SELECT COUNT(*)::text AS movement_count,
                MIN(pool_seq)::text AS min_seq,
                MAX(pool_seq)::text AS max_seq,
                SUM(qty_delta)::text AS sum_qty_delta,
                SUM(reserved_delta)::text AS sum_reserved_delta
         FROM stock_movements
         WHERE stock_pool_id = $1`,
        [poolRow.id],
      );
      const agg = aggRes.rows[0];
      const movementCount = Number(agg?.movement_count ?? '0');

      if (lastSeq === 0) {
        // Kondisi Pool Baru (belum memiliki movement)
        if (movementCount !== 0) {
          anomalies.push({
            code: 'NEW_POOL_UNEXPECTED_MOVEMENTS',
            message: `Pool baru (last_movement_seq=0) ternyata memiliki ${movementCount} movement.`,
            details: { movementCount, lastMovementSeq: 0 },
          });
        }
        if (poolOnHand3 !== 0n || poolReserved3 !== 0n || poolAvgCost4 !== 0n) {
          anomalies.push({
            code: 'NEW_POOL_NON_ZERO_STATE',
            message: 'Pool baru (last_movement_seq=0) harus memiliki on_hand=0, reserved=0, avg_unit_cost=0.',
            details: {
              onHandQty: formatScaled3(poolOnHand3),
              reservedQty: formatScaled3(poolReserved3),
              avgUnitCost: formatScaled4(poolAvgCost4),
            },
          });
        }
        if (activeWebRes3 !== 0n) {
          anomalies.push({
            code: 'NEW_POOL_UNEXPECTED_WEB_RESERVATION',
            message: 'Pool baru memiliki item pesanan website berstatus reservasi aktif.',
            details: { activeWebReservedQty: formatScaled3(activeWebRes3) },
          });
        }

        poolResults.push({
          stockPoolId: poolRow.id,
          productId: poolRow.product_id,
          poolName: poolRow.name,
          classification: anomalies.length > 0 ? 'ANOMALY' : 'NEW_EMPTY',
          lastMovementSeq: lastSeq,
          movementCount,
          onHandQty: formatScaled3(poolOnHand3),
          reservedQty: formatScaled3(poolReserved3),
          avgUnitCost: formatScaled4(poolAvgCost4),
          activeWebReservedQty: formatScaled3(activeWebRes3),
          anomalies,
        });
        continue;
      }

      // Kondisi Pool Berisi Movement (last_movement_seq > 0)
      const minSeq = agg?.min_seq !== null ? Number(agg.min_seq) : null;
      const maxSeq = agg?.max_seq !== null ? Number(agg.max_seq) : null;
      const sumQtyDelta3 = agg?.sum_qty_delta !== null ? parseScaled3(agg.sum_qty_delta) : 0n;
      const sumResDelta3 =
        agg?.sum_reserved_delta !== null ? parseScaled3(agg.sum_reserved_delta) : 0n;

      // Check 1: Agregat delta vs saldo stock_pools
      if (sumQtyDelta3 !== poolOnHand3 || sumResDelta3 !== poolReserved3) {
        anomalies.push({
          code: 'BALANCE_AGGREGATE_MISMATCH',
          message: 'Agregat SUM(qty_delta / reserved_delta) tidak cocok dengan saldo stock_pools.',
          details: {
            poolOnHandQty: formatScaled3(poolOnHand3),
            ledgerSumQtyDelta: formatScaled3(sumQtyDelta3),
            poolReservedQty: formatScaled3(poolReserved3),
            ledgerSumReservedDelta: formatScaled3(sumResDelta3),
          },
        });
      }

      // Check 2: Sequence completeness & gap detection via COUNT, MIN, MAX, LAG
      const seqGapRes = await this.pool.query<{ pool_seq: string; prev_pool_seq: string | null }>(
        `SELECT pool_seq::text, prev_pool_seq::text
         FROM (
           SELECT pool_seq,
                  LAG(pool_seq) OVER (ORDER BY pool_seq ASC) AS prev_pool_seq
           FROM stock_movements
           WHERE stock_pool_id = $1
         ) t
         WHERE prev_pool_seq IS NOT NULL AND prev_pool_seq <> pool_seq - 1`,
        [poolRow.id],
      );

      if (
        movementCount !== lastSeq ||
        minSeq !== 1 ||
        maxSeq !== lastSeq ||
        seqGapRes.rows.length > 0
      ) {
        anomalies.push({
          code: 'SEQUENCE_GAP_OR_COUNT_MISMATCH',
          message: 'Terdeteksi sequence gap atau ketidaksesuaian jumlah/rentang pool_seq.',
          details: {
            expectedLastSeq: lastSeq,
            movementCount,
            minSeq,
            maxSeq,
            gaps: seqGapRes.rows,
          },
        });
      }

      // Check 3: Kontinuitas saldo & rantai biaya MWA (LAG window function)
      const chainRes = await this.pool.query<ChainAnomalyRow>(
        `SELECT pool_seq::text,
                prev_pool_seq::text,
                on_hand_before::text,
                prev_on_hand_after::text,
                reserved_before::text,
                prev_reserved_after::text,
                avg_cost_before::text,
                prev_avg_cost_after::text
         FROM (
           SELECT pool_seq,
                  LAG(pool_seq) OVER (ORDER BY pool_seq ASC) AS prev_pool_seq,
                  on_hand_before,
                  LAG(on_hand_after) OVER (ORDER BY pool_seq ASC) AS prev_on_hand_after,
                  reserved_before,
                  LAG(reserved_after) OVER (ORDER BY pool_seq ASC) AS prev_reserved_after,
                  avg_cost_before,
                  LAG(avg_cost_after) OVER (ORDER BY pool_seq ASC) AS prev_avg_cost_after
           FROM stock_movements
           WHERE stock_pool_id = $1
         ) t
         WHERE (
           prev_pool_seq IS NULL AND (
             on_hand_before <> 0 OR reserved_before <> 0 OR avg_cost_before <> 0
           )
         ) OR (
           prev_pool_seq IS NOT NULL AND (
             on_hand_before <> prev_on_hand_after
             OR reserved_before <> prev_reserved_after
             OR avg_cost_before <> prev_avg_cost_after
           )
         )`,
        [poolRow.id],
      );

      for (const row of chainRes.rows) {
        if (row.prev_pool_seq === null) {
          anomalies.push({
            code: 'FIRST_MOVEMENT_NOT_ZERO_BASED',
            message: `Movement pertama (pool_seq=${row.pool_seq}) tidak dimulai dari saldo/biaya 0.`,
            details: { ...row },
          });
          continue;
        }
        if (
          parseScaled3(row.on_hand_before) !== parseScaled3(row.prev_on_hand_after!) ||
          parseScaled3(row.reserved_before) !== parseScaled3(row.prev_reserved_after!)
        ) {
          anomalies.push({
            code: 'BALANCE_CONTINUITY_BROKEN',
            message: `Kontinuitas saldo putus pada pool_seq=${row.pool_seq}.`,
            details: { ...row },
          });
        }
        if (parseScaled4(row.avg_cost_before) !== parseScaled4(row.prev_avg_cost_after!)) {
          anomalies.push({
            code: 'MWA_COST_CHAIN_BROKEN',
            message: `Rantai biaya MWA putus pada pool_seq=${row.pool_seq} (avg_cost_before != LAG(avg_cost_after)).`,
            details: { ...row },
          });
        }
      }

      // Baris terakhir harus cocok dengan saldo & avg_unit_cost stock_pools saat ini
      const lastMovRes = await this.pool.query<LastMovementRow>(
        `SELECT sm.pool_seq::text AS pool_seq,
                sm.on_hand_after::text AS on_hand_after,
                sm.reserved_after::text AS reserved_after,
                sm.avg_cost_after::text AS avg_cost_after
         FROM stock_movements sm
         WHERE sm.stock_pool_id = $1
         ORDER BY sm.pool_seq DESC
         LIMIT 1`,
        [poolRow.id],
      );
      const lastMov = lastMovRes.rows[0];
      if (
        !lastMov ||
        parseScaled3(lastMov.on_hand_after) !== poolOnHand3 ||
        parseScaled3(lastMov.reserved_after) !== poolReserved3 ||
        parseScaled4(lastMov.avg_cost_after) !== poolAvgCost4
      ) {
        anomalies.push({
          code: 'LAST_MOVEMENT_POOL_MISMATCH',
          message: 'Movement terakhir tidak cocok dengan saldo/avg_unit_cost pada stock_pools.',
          details: {
            lastMovement: lastMov ?? null,
            pool: {
              onHandQty: formatScaled3(poolOnHand3),
              reservedQty: formatScaled3(poolReserved3),
              avgUnitCost: formatScaled4(poolAvgCost4),
            },
          },
        });
      }

      // Check 4: Keselarasan reservasi pesanan website aktif
      if (poolReserved3 !== activeWebRes3) {
        anomalies.push({
          code: 'WEB_RESERVATION_MISMATCH',
          message: 'reserved_qty pada stock_pools tidak selaras dengan total reservasi aktif web_orders.',
          details: {
            poolReservedQty: formatScaled3(poolReserved3),
            activeWebReservedQty: formatScaled3(activeWebRes3),
          },
        });
      }

      poolResults.push({
        stockPoolId: poolRow.id,
        productId: poolRow.product_id,
        poolName: poolRow.name,
        classification: anomalies.length > 0 ? 'ANOMALY' : 'HEALTHY',
        lastMovementSeq: lastSeq,
        movementCount,
        onHandQty: formatScaled3(poolOnHand3),
        reservedQty: formatScaled3(poolReserved3),
        avgUnitCost: formatScaled4(poolAvgCost4),
        activeWebReservedQty: formatScaled3(activeWebRes3),
        anomalies,
      });
    }

    const anomalousPools = poolResults.filter((p) => p.classification === 'ANOMALY').length;
    const newEmptyPools = poolResults.filter((p) => p.classification === 'NEW_EMPTY').length;
    const healthyPools = poolResults.filter((p) => p.classification === 'HEALTHY').length;
    const overallStatus = anomalousPools === 0 ? 'PASSED' : 'MISMATCH';

    const report: ReconciliationReport = {
      checkedAt: new Date().toISOString(),
      overallStatus,
      totalPoolsChecked: poolResults.length,
      healthyPools,
      newEmptyPools,
      anomalousPools,
      pools: poolResults,
    };

    await insertAuditLog(this.db, {
      actorId: actor?.userId ?? null,
      actorRole: actor?.role ?? 'SYSTEM',
      deviceId: actor?.deviceId ?? null,
      action:
        overallStatus === 'PASSED'
          ? 'STOCK_RECONCILIATION_PASSED'
          : 'STOCK_RECONCILIATION_MISMATCH',
      entityType: 'stock_reconciliation',
      entityId: stockPoolId ?? null,
      afterData: {
        overallStatus,
        totalPoolsChecked: report.totalPoolsChecked,
        healthyPools,
        newEmptyPools,
        anomalousPools,
      },
      metadata:
        anomalousPools > 0
          ? {
              anomalies: poolResults
                .filter((p) => p.classification === 'ANOMALY')
                .map((p) => ({ stockPoolId: p.stockPoolId, codes: p.anomalies.map((a) => a.code) })),
            }
          : null,
    });

    if (overallStatus === 'MISMATCH') {
      this.logger.error({
        event: 'stock_reconciliation_mismatch',
        anomalousPools,
        totalPoolsChecked: report.totalPoolsChecked,
      });
    }

    return report;
  }
}
