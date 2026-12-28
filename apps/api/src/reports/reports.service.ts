import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { Pool } from 'pg';

import type { AuthenticatedUser } from '../common/auth/auth.types.js';
import { PG_POOL } from '../database/database.constants.js';
import { ReconciliationService } from '../inventory/reconciliation.service.js';
import type {
  AuditLogQueryDto,
  InventoryValuationQueryDto,
  PaginatedReportQueryDto,
  ReconciliationStatusQueryDto,
  ReportDateRangeQueryDto,
  SalesByProductQueryDto,
} from './dto/reports-query.dto.js';
import {
  calculateHppAndGrossProfit,
  resolveWitaDateRange,
} from './reports.utils.js';

@Injectable()
export class ReportsService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly reconciliationService: ReconciliationService,
  ) {}

  /**
   * A. Sales Summary (POS + Realized Website Orders 'selesai', zona waktu Asia/Makassar).
   * Query bersifat read-only tanpa lock eksklusif agar tidak mengganggu kasir POS.
   */
  async getSalesSummary(query: ReportDateRangeQueryDto) {
    const range = resolveWitaDateRange(query);

    const [posRes, posItemsRes, returnsRes, posRefundsRes, webRes, webRefundsRes, seriesRes] =
      await Promise.all([
        this.pool.query<{
          tx_count: string;
          gross_sales: string;
          discount_total: string;
          net_sales: string;
        }>(
          `SELECT
             COUNT(*)::text AS tx_count,
             COALESCE(SUM(subtotal_amount), 0)::text AS gross_sales,
             COALESCE(SUM(discount_override_total), 0)::text AS discount_total,
             COALESCE(SUM(total_amount), 0)::text AS net_sales
           FROM sales
           WHERE completed_at >= $1 AND completed_at < $2`,
          [range.startUtc, range.endUtcExclusive],
        ),
        this.pool.query<{ items_sold_qty: string; line_count: string }>(
          `SELECT
             COALESCE(SUM(si.qty), 0)::numeric(14,3)::text AS items_sold_qty,
             COUNT(si.id)::text AS line_count
           FROM sale_items si
           INNER JOIN sales s ON s.id = si.sale_id
           WHERE s.completed_at >= $1 AND s.completed_at < $2`,
          [range.startUtc, range.endUtcExclusive],
        ),
        this.pool.query<{
          return_count: string;
          reversal_count: string;
          return_amount: string;
        }>(
          `SELECT
             COUNT(*)::text AS return_count,
             COUNT(*) FILTER (WHERE return_type = 'REVERSAL')::text AS reversal_count,
             COALESCE(SUM(total_refund_amount), 0)::text AS return_amount
           FROM sale_returns
           WHERE created_at >= $1 AND created_at < $2`,
          [range.startUtc, range.endUtcExclusive],
        ),
        this.pool.query<{ refund_completed: string }>(
          `SELECT COALESCE(SUM(amount), 0)::text AS refund_completed
           FROM payments
           WHERE direction = 'OUT'
             AND status = 'COMPLETED'
             AND sale_return_id IS NOT NULL
             AND paid_at >= $1 AND paid_at < $2`,
          [range.startUtc, range.endUtcExclusive],
        ),
        this.pool.query<{
          web_count: string;
          web_sales: string;
          web_items_qty: string;
        }>(
          `SELECT
             COUNT(DISTINCT wo.id)::text AS web_count,
             COALESCE(SUM(wo.total_amount), 0)::text AS web_sales,
             COALESCE((
               SELECT SUM(woi.qty)
               FROM web_order_items woi
               INNER JOIN web_orders wo2 ON wo2.id = woi.web_order_id
               WHERE wo2.order_status = 'selesai'
                 AND wo2.completed_at >= $1 AND wo2.completed_at < $2
             ), 0)::numeric(14,3)::text AS web_items_qty
           FROM web_orders wo
           WHERE wo.order_status = 'selesai'
             AND wo.completed_at >= $1 AND wo.completed_at < $2`,
          [range.startUtc, range.endUtcExclusive],
        ),
        this.pool.query<{ web_refund_completed: string }>(
          `SELECT COALESCE(SUM(amount), 0)::text AS web_refund_completed
           FROM payments
           WHERE direction = 'OUT'
             AND status = 'COMPLETED'
             AND web_order_id IS NOT NULL
             AND paid_at >= $1 AND paid_at < $2`,
          [range.startUtc, range.endUtcExclusive],
        ),
        this.pool.query<{
          bucket_date: string;
          pos_tx_count: string;
          pos_net_sales: string;
          web_tx_count: string;
          web_net_sales: string;
          returns_amount: string;
        }>(
          `WITH pos_daily AS (
             SELECT
               TO_CHAR(DATE_TRUNC($3, completed_at AT TIME ZONE 'Asia/Makassar'), 'YYYY-MM-DD') AS bucket_date,
               COUNT(*) AS tx_count,
               COALESCE(SUM(total_amount), 0) AS net_sales
             FROM sales
             WHERE completed_at >= $1 AND completed_at < $2
             GROUP BY 1
           ),
           web_daily AS (
             SELECT
               TO_CHAR(DATE_TRUNC($3, completed_at AT TIME ZONE 'Asia/Makassar'), 'YYYY-MM-DD') AS bucket_date,
               COUNT(*) AS tx_count,
               COALESCE(SUM(total_amount), 0) AS net_sales
             FROM web_orders
             WHERE order_status = 'selesai'
               AND completed_at >= $1 AND completed_at < $2
             GROUP BY 1
           ),
           ret_daily AS (
             SELECT
               TO_CHAR(DATE_TRUNC($3, created_at AT TIME ZONE 'Asia/Makassar'), 'YYYY-MM-DD') AS bucket_date,
               COALESCE(SUM(total_refund_amount), 0) AS returns_amount
             FROM sale_returns
             WHERE created_at >= $1 AND created_at < $2
             GROUP BY 1
           ),
           buckets AS (
             SELECT bucket_date FROM pos_daily
             UNION
             SELECT bucket_date FROM web_daily
             UNION
             SELECT bucket_date FROM ret_daily
           )
           SELECT
             b.bucket_date,
             COALESCE(p.tx_count, 0)::text AS pos_tx_count,
             COALESCE(p.net_sales, 0)::text AS pos_net_sales,
             COALESCE(w.tx_count, 0)::text AS web_tx_count,
             COALESCE(w.net_sales, 0)::text AS web_net_sales,
             COALESCE(r.returns_amount, 0)::text AS returns_amount
           FROM buckets b
           LEFT JOIN pos_daily p ON p.bucket_date = b.bucket_date
           LEFT JOIN web_daily w ON w.bucket_date = b.bucket_date
           LEFT JOIN ret_daily r ON r.bucket_date = b.bucket_date
           ORDER BY b.bucket_date ASC`,
          [range.startUtc, range.endUtcExclusive, range.bucketUnit],
        ),
      ]);

    const posTxCount = Number(posRes.rows[0]?.tx_count ?? 0);
    const posGrossSales = Number(posRes.rows[0]?.gross_sales ?? 0);
    const posDiscountTotal = Number(posRes.rows[0]?.discount_total ?? 0);
    const posNetSales = Number(posRes.rows[0]?.net_sales ?? 0);
    const posItemsSoldQty = posItemsRes.rows[0]?.items_sold_qty ?? '0.000';

    const returnCount = Number(returnsRes.rows[0]?.return_count ?? 0);
    const reversalCount = Number(returnsRes.rows[0]?.reversal_count ?? 0);
    const posReturnAmount = Number(returnsRes.rows[0]?.return_amount ?? 0);
    const posRefundCompleted = Number(posRefundsRes.rows[0]?.refund_completed ?? 0);

    const webCompletedCount = Number(webRes.rows[0]?.web_count ?? 0);
    const webNetSales = Number(webRes.rows[0]?.web_sales ?? 0);
    const webItemsSoldQty = webRes.rows[0]?.web_items_qty ?? '0.000';
    const webRefundCompleted = Number(webRefundsRes.rows[0]?.web_refund_completed ?? 0);

    const totalRefundCompleted = posRefundCompleted + webRefundCompleted;
    const totalNetSalesBeforeCorrections = posNetSales + webNetSales;
    const totalCorrections = posReturnAmount + webRefundCompleted;
    const netSalesAfterCorrections = totalNetSalesBeforeCorrections - totalCorrections;

    return {
      range: {
        timezone: range.timezone,
        period: range.period,
        from: range.fromDate,
        to: range.toDate,
        bucketUnit: range.bucketUnit,
      },
      summary: {
        transactionCount: posTxCount + webCompletedCount,
        posTransactionCount: posTxCount,
        webCompletedOrderCount: webCompletedCount,
        grossSales: posGrossSales + webNetSales,
        discountTotal: posDiscountTotal,
        netSales: totalNetSalesBeforeCorrections,
        returnCount,
        reversalCount,
        returnAmount: posReturnAmount,
        refundCompletedAmount: totalRefundCompleted,
        netSalesAfterCorrections,
        posItemsSoldQty,
        webItemsSoldQty,
      },
      channels: {
        pos: {
          transactionCount: posTxCount,
          grossSales: posGrossSales,
          discountTotal: posDiscountTotal,
          netSales: posNetSales,
          returnCount,
          reversalCount,
          returnAmount: posReturnAmount,
          refundCompletedAmount: posRefundCompleted,
          netSalesAfterCorrections: posNetSales - posReturnAmount,
          itemsSoldQty: posItemsSoldQty,
        },
        web: {
          completedOrderCount: webCompletedCount,
          netSales: webNetSales,
          refundCompletedAmount: webRefundCompleted,
          netSalesAfterCorrections: webNetSales - webRefundCompleted,
          itemsSoldQty: webItemsSoldQty,
        },
      },
      series: seriesRes.rows.map((r) => {
        const posSales = Number(r.pos_net_sales);
        const webSales = Number(r.web_net_sales);
        const retAmt = Number(r.returns_amount);
        return {
          date: r.bucket_date,
          posTransactionCount: Number(r.pos_tx_count),
          webCompletedOrderCount: Number(r.web_tx_count),
          posNetSales: posSales,
          webNetSales: webSales,
          returnAmount: retAmt,
          netSalesAfterCorrections: posSales + webSales - retAmt,
        };
      }),
    };
  }

  /**
   * B. Sales by Product & Unit (multi-unit dipisahkan tegas per product_unit_id).
   */
  async getSalesByProduct(query: SalesByProductQueryDto) {
    const range = resolveWitaDateRange(query);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;
    const channel = query.channel ?? 'ALL';
    const search = query.search?.trim() ? `%${query.search.trim()}%` : null;

    const params: unknown[] = [range.startUtc, range.endUtcExclusive, channel, search];

    const cteSql = `
      WITH pos_lines AS (
        SELECT
          si.product_id,
          si.product_unit_id,
          SUM(si.qty) AS gross_qty,
          SUM(ROUND(si.qty * si.default_unit_price)::bigint) AS gross_revenue,
          SUM(GREATEST(0, ROUND(si.qty * si.default_unit_price)::bigint - si.line_subtotal)) AS discount_amount,
          SUM(si.line_subtotal) AS net_before_return
        FROM sale_items si
        INNER JOIN sales s ON s.id = si.sale_id
        WHERE s.completed_at >= $1 AND s.completed_at < $2
          AND ($3 = 'ALL' OR $3 = 'POS')
        GROUP BY si.product_id, si.product_unit_id
      ),
      pos_returns AS (
        SELECT
          si.product_id,
          si.product_unit_id,
          SUM(sri.qty_returned) AS returned_qty,
          SUM(sri.refund_line_amount) AS returned_amount
        FROM sale_return_items sri
        INNER JOIN sale_returns sr ON sr.id = sri.sale_return_id
        INNER JOIN sale_items si ON si.id = sri.sale_item_id
        WHERE sr.created_at >= $1 AND sr.created_at < $2
          AND ($3 = 'ALL' OR $3 = 'POS')
        GROUP BY si.product_id, si.product_unit_id
      ),
      web_lines AS (
        SELECT
          woi.product_id,
          woi.product_unit_id,
          SUM(woi.qty) AS gross_qty,
          SUM(woi.line_subtotal) AS gross_revenue,
          0::bigint AS discount_amount,
          SUM(woi.line_subtotal) AS net_before_return
        FROM web_order_items woi
        INNER JOIN web_orders wo ON wo.id = woi.web_order_id
        WHERE wo.order_status = 'selesai'
          AND wo.completed_at >= $1 AND wo.completed_at < $2
          AND ($3 = 'ALL' OR $3 = 'WEB')
        GROUP BY woi.product_id, woi.product_unit_id
      ),
      keys AS (
        SELECT product_id, product_unit_id FROM pos_lines
        UNION
        SELECT product_id, product_unit_id FROM pos_returns
        UNION
        SELECT product_id, product_unit_id FROM web_lines
      ),
      combined AS (
        SELECT
          k.product_id,
          p.sku AS product_sku,
          p.name AS product_name,
          k.product_unit_id,
          pu.name AS unit_name,
          pu.unit_symbol,
          (COALESCE(pl.gross_qty, 0) + COALESCE(wl.gross_qty, 0))::numeric(14,3) AS gross_qty,
          (COALESCE(pl.gross_revenue, 0) + COALESCE(wl.gross_revenue, 0))::bigint AS gross_revenue,
          (COALESCE(pl.discount_amount, 0) + COALESCE(wl.discount_amount, 0))::bigint AS discount_amount,
          (COALESCE(pl.net_before_return, 0) + COALESCE(wl.net_before_return, 0))::bigint AS revenue_before_return,
          COALESCE(pr.returned_qty, 0)::numeric(14,3) AS returned_qty,
          COALESCE(pr.returned_amount, 0)::bigint AS returned_amount,
          ((COALESCE(pl.gross_qty, 0) + COALESCE(wl.gross_qty, 0)) - COALESCE(pr.returned_qty, 0))::numeric(14,3) AS net_qty,
          ((COALESCE(pl.net_before_return, 0) + COALESCE(wl.net_before_return, 0)) - COALESCE(pr.returned_amount, 0))::bigint AS net_revenue
        FROM keys k
        INNER JOIN products p ON p.id = k.product_id
        INNER JOIN product_units pu ON pu.id = k.product_unit_id
        LEFT JOIN pos_lines pl ON pl.product_id = k.product_id AND pl.product_unit_id = k.product_unit_id
        LEFT JOIN pos_returns pr ON pr.product_id = k.product_id AND pr.product_unit_id = k.product_unit_id
        LEFT JOIN web_lines wl ON wl.product_id = k.product_id AND wl.product_unit_id = k.product_unit_id
        WHERE ($4::text IS NULL OR p.name ILIKE $4 OR COALESCE(p.sku, '') ILIKE $4 OR pu.name ILIKE $4)
      )
    `;

    const [countRes, rowsRes] = await Promise.all([
      this.pool.query<{ total: string }>(`${cteSql} SELECT COUNT(*)::text AS total FROM combined`, params),
      this.pool.query<{
        product_id: string;
        product_sku: string | null;
        product_name: string;
        product_unit_id: string;
        unit_name: string;
        unit_symbol: string;
        gross_qty: string;
        gross_revenue: string;
        discount_amount: string;
        revenue_before_return: string;
        returned_qty: string;
        returned_amount: string;
        net_qty: string;
        net_revenue: string;
      }>(
        `${cteSql}
         SELECT * FROM combined
         ORDER BY net_revenue DESC, product_name ASC, unit_name ASC
         LIMIT $5 OFFSET $6`,
        [...params, limit, offset],
      ),
    ]);

    const totalItems = Number(countRes.rows[0]?.total ?? 0);
    return {
      range: {
        timezone: range.timezone,
        period: range.period,
        from: range.fromDate,
        to: range.toDate,
        channel,
      },
      items: rowsRes.rows.map((r) => ({
        productId: r.product_id,
        productSku: r.product_sku,
        productName: r.product_name,
        productUnitId: r.product_unit_id,
        unitName: r.unit_name,
        unitSymbol: r.unit_symbol,
        grossQty: r.gross_qty,
        grossRevenue: Number(r.gross_revenue),
        discountAmount: Number(r.discount_amount),
        revenueBeforeReturn: Number(r.revenue_before_return),
        returnedQty: r.returned_qty,
        returnedAmount: Number(r.returned_amount),
        netQty: r.net_qty,
        netRevenue: Number(r.net_revenue),
      })),
      pagination: {
        page,
        limit,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / limit)),
      },
    };
  }

  /**
   * C. Sales by Cashier (berdasarkan sales.cashier_id pada saat transaksi dibuat).
   */
  async getSalesByCashier(query: PaginatedReportQueryDto) {
    const range = resolveWitaDateRange(query);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;

    const cteSql = `
      WITH cashier_sales AS (
        SELECT
          s.cashier_id,
          COUNT(*) AS tx_count,
          COALESCE(SUM(s.subtotal_amount), 0) AS gross_sales,
          COALESCE(SUM(s.discount_override_total), 0) AS discount_total,
          COALESCE(SUM(s.total_amount), 0) AS total_sales
        FROM sales s
        WHERE s.completed_at >= $1 AND s.completed_at < $2
        GROUP BY s.cashier_id
      ),
      cashier_returns AS (
        SELECT
          s.cashier_id,
          COUNT(sr.id) AS return_count,
          COALESCE(SUM(sr.total_refund_amount), 0) AS return_amount
        FROM sale_returns sr
        INNER JOIN sales s ON s.id = sr.sale_id
        WHERE sr.created_at >= $1 AND sr.created_at < $2
        GROUP BY s.cashier_id
      ),
      cashier_refunds AS (
        SELECT
          s.cashier_id,
          COALESCE(SUM(pay.amount), 0) AS refund_completed_amount
        FROM payments pay
        INNER JOIN sale_returns sr ON sr.id = pay.sale_return_id
        INNER JOIN sales s ON s.id = sr.sale_id
        WHERE pay.direction = 'OUT'
          AND pay.status = 'COMPLETED'
          AND pay.paid_at >= $1 AND pay.paid_at < $2
        GROUP BY s.cashier_id
      ),
      cashier_ids AS (
        SELECT cashier_id FROM cashier_sales
        UNION
        SELECT cashier_id FROM cashier_returns
        UNION
        SELECT cashier_id FROM cashier_refunds
      ),
      combined AS (
        SELECT
          c.cashier_id,
          u.username,
          u.full_name,
          u.role,
          COALESCE(cs.tx_count, 0)::bigint AS tx_count,
          COALESCE(cs.gross_sales, 0)::bigint AS gross_sales,
          COALESCE(cs.discount_total, 0)::bigint AS discount_total,
          COALESCE(cs.total_sales, 0)::bigint AS total_sales,
          COALESCE(cr.return_count, 0)::bigint AS return_count,
          COALESCE(cr.return_amount, 0)::bigint AS return_amount,
          COALESCE(cf.refund_completed_amount, 0)::bigint AS refund_completed_amount,
          (COALESCE(cs.total_sales, 0) - COALESCE(cr.return_amount, 0))::bigint AS net_sales
        FROM cashier_ids c
        INNER JOIN users u ON u.id = c.cashier_id
        LEFT JOIN cashier_sales cs ON cs.cashier_id = c.cashier_id
        LEFT JOIN cashier_returns cr ON cr.cashier_id = c.cashier_id
        LEFT JOIN cashier_refunds cf ON cf.cashier_id = c.cashier_id
      )
    `;

    const [countRes, rowsRes] = await Promise.all([
      this.pool.query<{ total: string }>(`${cteSql} SELECT COUNT(*)::text AS total FROM combined`, [
        range.startUtc,
        range.endUtcExclusive,
      ]),
      this.pool.query<{
        cashier_id: string;
        username: string;
        full_name: string;
        role: string;
        tx_count: string;
        gross_sales: string;
        discount_total: string;
        total_sales: string;
        return_count: string;
        return_amount: string;
        refund_completed_amount: string;
        net_sales: string;
      }>(
        `${cteSql}
         SELECT * FROM combined
         ORDER BY net_sales DESC, full_name ASC
         LIMIT $3 OFFSET $4`,
        [range.startUtc, range.endUtcExclusive, limit, offset],
      ),
    ]);

    const totalItems = Number(countRes.rows[0]?.total ?? 0);
    return {
      range: {
        timezone: range.timezone,
        period: range.period,
        from: range.fromDate,
        to: range.toDate,
      },
      items: rowsRes.rows.map((r) => ({
        cashierId: r.cashier_id,
        username: r.username,
        fullName: r.full_name,
        role: r.role,
        transactionCount: Number(r.tx_count),
        grossSales: Number(r.gross_sales),
        discountTotal: Number(r.discount_total),
        totalSales: Number(r.total_sales),
        returnCount: Number(r.return_count),
        returnAmount: Number(r.return_amount),
        refundCompletedAmount: Number(r.refund_completed_amount),
        netSales: Number(r.net_sales),
      })),
      pagination: {
        page,
        limit,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / limit)),
      },
    };
  }

  /**
   * D. Payment & Cash Flow Report — tabel `payments` adalah satu-satunya sumber arus uang.
   * PENDING tidak dihitung sebagai uang diterima; OUT (refund) tidak pernah menjadi pendapatan.
   */
  async getPaymentsCashFlow(query: ReportDateRangeQueryDto) {
    const range = resolveWitaDateRange(query);

    const rowsRes = await this.pool.query<{
      direction: 'IN' | 'OUT';
      method: 'CASH' | 'BANK_TRANSFER' | 'QRIS_MANUAL';
      status: 'PENDING' | 'COMPLETED' | 'CANCELLED';
      tx_count: string;
      total_amount: string;
    }>(
      `SELECT
         direction,
         method,
         status,
         COUNT(*)::text AS tx_count,
         COALESCE(SUM(amount), 0)::text AS total_amount
       FROM payments
       WHERE COALESCE(paid_at, cancelled_at, created_at) >= $1
         AND COALESCE(paid_at, cancelled_at, created_at) < $2
       GROUP BY direction, method, status
       ORDER BY method ASC, direction ASC, status ASC`,
      [range.startUtc, range.endUtcExclusive],
    );

    const methods = ['CASH', 'BANK_TRANSFER', 'QRIS_MANUAL'] as const;
    const byMethodMap = new Map(
      methods.map((method) => [
        method,
        {
          method,
          inCompletedCount: 0,
          inCompletedAmount: 0,
          outCompletedCount: 0,
          outCompletedAmount: 0,
          netCompletedAmount: 0,
          inPendingCount: 0,
          inPendingAmount: 0,
          outPendingCount: 0,
          outPendingAmount: 0,
          cancelledCount: 0,
          cancelledAmount: 0,
        },
      ]),
    );

    let totalInCompleted = 0;
    let totalOutCompleted = 0;
    let totalInPending = 0;
    let totalOutPending = 0;
    let totalCancelled = 0;
    let totalInCompletedCount = 0;
    let totalOutCompletedCount = 0;

    for (const row of rowsRes.rows) {
      const entry = byMethodMap.get(row.method);
      if (!entry) continue;
      const count = Number(row.tx_count);
      const amount = Number(row.total_amount);

      if (row.status === 'COMPLETED') {
        if (row.direction === 'IN') {
          entry.inCompletedCount += count;
          entry.inCompletedAmount += amount;
          totalInCompleted += amount;
          totalInCompletedCount += count;
        } else {
          entry.outCompletedCount += count;
          entry.outCompletedAmount += amount;
          totalOutCompleted += amount;
          totalOutCompletedCount += count;
        }
      } else if (row.status === 'PENDING') {
        if (row.direction === 'IN') {
          entry.inPendingCount += count;
          entry.inPendingAmount += amount;
          totalInPending += amount;
        } else {
          entry.outPendingCount += count;
          entry.outPendingAmount += amount;
          totalOutPending += amount;
        }
      } else if (row.status === 'CANCELLED') {
        entry.cancelledCount += count;
        entry.cancelledAmount += amount;
        totalCancelled += amount;
      }
    }

    for (const entry of byMethodMap.values()) {
      entry.netCompletedAmount = entry.inCompletedAmount - entry.outCompletedAmount;
    }

    return {
      range: {
        timezone: range.timezone,
        period: range.period,
        from: range.fromDate,
        to: range.toDate,
      },
      summary: {
        totalInCompleted,
        totalInCompletedCount,
        totalOutCompleted,
        totalOutCompletedCount,
        netCashFlow: totalInCompleted - totalOutCompleted,
        totalInPending,
        totalOutPending,
        totalCancelled,
      },
      byMethod: Array.from(byMethodMap.values()),
    };
  }

  /**
   * E. HPP & Gross Profit Report (strict historical MWA cost snapshots, bebas floating-point).
   */
  async getHppAndGrossProfit(query: ReportDateRangeQueryDto) {
    const range = resolveWitaDateRange(query);

    const [posRes, posReturnRes, webRes, webRefundRes] = await Promise.all([
      this.pool.query<{
        pos_revenue: string;
        pos_cost: string;
      }>(
        `SELECT
           COALESCE(SUM(total_amount), 0)::text AS pos_revenue,
           COALESCE(SUM(total_cost_amount), 0)::text AS pos_cost
         FROM sales
         WHERE completed_at >= $1 AND completed_at < $2`,
        [range.startUtc, range.endUtcExclusive],
      ),
      this.pool.query<{
        return_revenue: string;
        restocked_cost: string;
        damaged_no_restock_cost: string;
      }>(
        `SELECT
           COALESCE(SUM(sri.refund_line_amount), 0)::text AS return_revenue,
           COALESCE(SUM(
             CASE
               WHEN sri.restock_condition = 'GOOD_RESTOCK'
               THEN ROUND(sri.base_qty_restocked * si.avg_unit_cost_snapshot)::bigint
               ELSE 0
             END
           ), 0)::text AS restocked_cost,
           COALESCE(SUM(
             CASE
               WHEN sri.restock_condition = 'DAMAGED_NO_RESTOCK'
               THEN ROUND((sri.qty_returned * si.deduction_qty_snapshot) * si.avg_unit_cost_snapshot)::bigint
               ELSE 0
             END
           ), 0)::text AS damaged_no_restock_cost
         FROM sale_return_items sri
         INNER JOIN sale_returns sr ON sr.id = sri.sale_return_id
         INNER JOIN sale_items si ON si.id = sri.sale_item_id
         WHERE sr.created_at >= $1 AND sr.created_at < $2`,
        [range.startUtc, range.endUtcExclusive],
      ),
      this.pool.query<{
        web_revenue: string;
        web_cost: string;
      }>(
        `SELECT
           COALESCE(SUM(total_amount), 0)::text AS web_revenue,
           COALESCE(SUM(total_cost_amount), 0)::text AS web_cost
         FROM web_orders
         WHERE order_status = 'selesai'
           AND completed_at >= $1 AND completed_at < $2`,
        [range.startUtc, range.endUtcExclusive],
      ),
      this.pool.query<{ web_refund_out: string }>(
        `SELECT COALESCE(SUM(amount), 0)::text AS web_refund_out
         FROM payments
         WHERE direction = 'OUT'
           AND status = 'COMPLETED'
           AND web_order_id IS NOT NULL
           AND paid_at >= $1 AND paid_at < $2`,
        [range.startUtc, range.endUtcExclusive],
      ),
    ]);

    const posRevenue = Number(posRes.rows[0]?.pos_revenue ?? 0);
    const posCost = Number(posRes.rows[0]?.pos_cost ?? 0);
    const posReturnRevenue = Number(posReturnRes.rows[0]?.return_revenue ?? 0);
    const posRestockedCost = Number(posReturnRes.rows[0]?.restocked_cost ?? 0);
    const posDamagedNoRestockCost = Number(posReturnRes.rows[0]?.damaged_no_restock_cost ?? 0);
    const webRevenue = Number(webRes.rows[0]?.web_revenue ?? 0);
    const webCost = Number(webRes.rows[0]?.web_cost ?? 0);
    const webRefundOut = Number(webRefundRes.rows[0]?.web_refund_out ?? 0);

    const calc = calculateHppAndGrossProfit({
      posGrossRevenueAfterDiscount: posRevenue,
      posHistoricalCost: posCost,
      posReturnRevenue,
      posRestockedHistoricalCost: posRestockedCost,
      webFulfilledRevenue: webRevenue,
      webFulfilledHistoricalCost: webCost,
      webRefundOutCompleted: webRefundOut,
    });

    return {
      range: {
        timezone: range.timezone,
        period: range.period,
        from: range.fromDate,
        to: range.toDate,
      },
      summary: {
        netRevenue: calc.combinedNetRevenue,
        totalHpp: calc.combinedNetCost,
        grossProfit: calc.combinedGrossProfit,
        grossMarginPct: calc.grossMarginPct,
      },
      breakdown: {
        pos: {
          grossRevenueAfterDiscount: posRevenue,
          returnRevenueAdjustment: posReturnRevenue,
          netRevenue: calc.posNetRevenue,
          historicalCostBeforeReturns: posCost,
          goodRestockCostCredit: posRestockedCost,
          damagedNoRestockCostRetained: posDamagedNoRestockCost,
          netHpp: calc.posNetCost,
          grossProfit: calc.posGrossProfit,
        },
        web: {
          fulfilledRevenue: webRevenue,
          refundAdjustment: webRefundOut,
          netRevenue: calc.webNetRevenue,
          historicalHpp: calc.webNetCost,
          grossProfit: calc.webGrossProfit,
        },
      },
      formulaNotes: {
        method: 'Moving Weighted Average (MWA) historical transaction cost snapshot',
        posRule:
          'Net POS Revenue = SUM(sales.total_amount) - SUM(sale_returns.total_refund_amount); Net POS HPP = SUM(sales.total_cost_amount) - SUM(GOOD_RESTOCK base_qty_restocked * sale_items.avg_unit_cost_snapshot). DAMAGED_NO_RESTOCK tidak membalik HPP.',
        webRule:
          'Hanya web_orders berstatus selesai (WEB_ORDER_FULFILL) yang dihitung menggunakan total_cost_amount snapshot saat fulfillment.',
      },
    };
  }

  /**
   * F. Inventory Valuation (dari saldo on-hand & avg_unit_cost aktual stock_pools).
   * Reserved tetap menjadi bagian on-hand (belum terjual); tidak ada double-counting SHARED/SEPARATE.
   */
  async getInventoryValuation(query: InventoryValuationQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;
    const search = query.search?.trim() ? `%${query.search.trim()}%` : null;
    const stockMode = query.stockMode ?? null;
    const lowStockOnly = query.lowStockOnly ?? false;
    const includeInactive = query.includeInactive ?? false;

    const whereSql = `
      WHERE ($1::boolean = true OR (sp.is_active = true AND p.is_active = true))
        AND ($2::text IS NULL OR p.stock_mode = $2)
        AND ($3::boolean = false OR (sp.on_hand_qty - sp.reserved_qty) <= sp.min_stock_qty)
        AND ($4::text IS NULL OR p.name ILIKE $4 OR COALESCE(p.sku, '') ILIKE $4 OR sp.name ILIKE $4)
    `;

    const filterParams = [includeInactive, stockMode, lowStockOnly, search];

    const [totalsRes, rowsRes] = await Promise.all([
      this.pool.query<{
        total_pools: string;
        total_value: string;
        total_available_value: string;
        total_reserved_value: string;
        low_stock_pools: string;
      }>(
        `SELECT
           COUNT(*)::text AS total_pools,
           COALESCE(SUM(ROUND(sp.on_hand_qty * sp.avg_unit_cost)::bigint), 0)::text AS total_value,
           COALESCE(SUM(ROUND((sp.on_hand_qty - sp.reserved_qty) * sp.avg_unit_cost)::bigint), 0)::text AS total_available_value,
           COALESCE(SUM(ROUND(sp.reserved_qty * sp.avg_unit_cost)::bigint), 0)::text AS total_reserved_value,
           COUNT(*) FILTER (WHERE (sp.on_hand_qty - sp.reserved_qty) <= sp.min_stock_qty)::text AS low_stock_pools
         FROM stock_pools sp
         INNER JOIN products p ON p.id = sp.product_id
         ${whereSql}`,
        filterParams,
      ),
      this.pool.query<{
        stock_pool_id: string;
        product_id: string;
        product_sku: string | null;
        product_name: string;
        stock_mode: string;
        pool_name: string;
        base_unit: string;
        on_hand_qty: string;
        reserved_qty: string;
        available_qty: string;
        min_stock_qty: string;
        avg_unit_cost: string;
        estimated_value: string;
        is_active: boolean;
      }>(
        `SELECT
           sp.id AS stock_pool_id,
           p.id AS product_id,
           p.sku AS product_sku,
           p.name AS product_name,
           p.stock_mode,
           sp.name AS pool_name,
           sp.base_unit,
           sp.on_hand_qty::numeric(14,3)::text AS on_hand_qty,
           sp.reserved_qty::numeric(14,3)::text AS reserved_qty,
           (sp.on_hand_qty - sp.reserved_qty)::numeric(14,3)::text AS available_qty,
           sp.min_stock_qty::numeric(14,3)::text AS min_stock_qty,
           sp.avg_unit_cost::numeric(16,4)::text AS avg_unit_cost,
           ROUND(sp.on_hand_qty * sp.avg_unit_cost)::bigint::text AS estimated_value,
           sp.is_active
         FROM stock_pools sp
         INNER JOIN products p ON p.id = sp.product_id
         ${whereSql}
         ORDER BY ROUND(sp.on_hand_qty * sp.avg_unit_cost) DESC, p.name ASC, sp.name ASC
         LIMIT $5 OFFSET $6`,
        [...filterParams, limit, offset],
      ),
    ]);

    const totalItems = Number(totalsRes.rows[0]?.total_pools ?? 0);
    return {
      totals: {
        totalPools: totalItems,
        totalEstimatedValue: Number(totalsRes.rows[0]?.total_value ?? 0),
        totalAvailableValue: Number(totalsRes.rows[0]?.total_available_value ?? 0),
        totalReservedValue: Number(totalsRes.rows[0]?.total_reserved_value ?? 0),
        lowStockPoolsCount: Number(totalsRes.rows[0]?.low_stock_pools ?? 0),
      },
      items: rowsRes.rows.map((r) => ({
        stockPoolId: r.stock_pool_id,
        productId: r.product_id,
        productSku: r.product_sku,
        productName: r.product_name,
        stockMode: r.stock_mode,
        poolName: r.pool_name,
        baseUnit: r.base_unit,
        onHandQty: r.on_hand_qty,
        reservedQty: r.reserved_qty,
        availableQty: r.available_qty,
        minStockQty: r.min_stock_qty,
        avgUnitCost: r.avg_unit_cost,
        estimatedInventoryValue: Number(r.estimated_value),
        isActive: r.is_active,
      })),
      pagination: {
        page,
        limit,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / limit)),
      },
    };
  }

  /**
   * G. Reconciliation Status Reporting (read-only, tanpa mengubah saldo stok).
   */
  async getReconciliationStatus(actor: AuthenticatedUser, query: ReconciliationStatusQueryDto) {
    const runNow = query.runNow ?? true;
    const liveReport = runNow ? await this.reconciliationService.reconcile(actor) : null;

    const historyRes = await this.pool.query<{
      id: string;
      action: string;
      actor_role: string | null;
      after_data: Record<string, unknown> | null;
      metadata: Record<string, unknown> | null;
      created_at: Date;
    }>(
      `SELECT id, action, actor_role, after_data, metadata, created_at
       FROM audit_logs
       WHERE entity_type = 'stock_reconciliation'
       ORDER BY created_at DESC
       LIMIT 10`,
    );

    const anomalyCounts = {
      sequenceGaps: 0,
      balanceMismatches: 0,
      avgCostChainMismatches: 0,
      reservationMismatches: 0,
    };

    if (liveReport) {
      for (const pool of liveReport.pools) {
        for (const anomaly of pool.anomalies) {
          if (anomaly.code.includes('SEQUENCE')) {
            anomalyCounts.sequenceGaps++;
          } else if (anomaly.code.includes('RESERVATION')) {
            anomalyCounts.reservationMismatches++;
          } else if (anomaly.code.includes('CHAIN')) {
            anomalyCounts.avgCostChainMismatches++;
          } else {
            anomalyCounts.balanceMismatches++;
          }
        }
      }
    }

    return {
      latestCheck: liveReport
        ? {
            overallStatus: liveReport.overallStatus,
            checkedAt: liveReport.checkedAt,
            totalPoolsChecked: liveReport.totalPoolsChecked,
            healthyPools: liveReport.healthyPools,
            newEmptyPools: liveReport.newEmptyPools,
            anomalousPools: liveReport.anomalousPools,
            anomalyBreakdown: anomalyCounts,
            anomalousDetails: liveReport.pools.filter((p) => p.classification === 'ANOMALY'),
          }
        : null,
      recentRuns: historyRes.rows.map((r) => ({
        id: r.id,
        action: r.action,
        actorRole: r.actor_role,
        summary: r.after_data,
        metadata: r.metadata,
        createdAt: r.created_at.toISOString(),
      })),
    };
  }

  /**
   * H. Audit Log Viewer (read-only, server-side pagination, index-friendly filters).
   */
  async listAuditLogs(query: AuditLogQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 25;
    const offset = (page - 1) * limit;

    let startUtc: Date | null = null;
    let endUtcExclusive: Date | null = null;
    if (query.from || query.to) {
      const range = resolveWitaDateRange({
        period: 'range',
        from: query.from,
        to: query.to,
      });
      startUtc = range.startUtc;
      endUtcExclusive = range.endUtcExclusive;
    }

    const actionPattern = query.action?.trim() ? `${query.action.trim()}%` : null;
    const entityType = query.entityType?.trim() || null;
    const params: unknown[] = [
      query.actorId ?? null,
      actionPattern,
      entityType,
      query.entityId ?? null,
      startUtc,
      endUtcExclusive,
    ];

    const whereSql = `
      WHERE ($1::uuid IS NULL OR al.actor_id = $1)
        AND ($2::text IS NULL OR al.action ILIKE $2)
        AND ($3::text IS NULL OR al.entity_type = $3)
        AND ($4::uuid IS NULL OR al.entity_id = $4)
        AND ($5::timestamptz IS NULL OR al.created_at >= $5)
        AND ($6::timestamptz IS NULL OR al.created_at < $6)
    `;

    const [countRes, rowsRes] = await Promise.all([
      this.pool.query<{ total: string }>(
        `SELECT COUNT(*)::text AS total FROM audit_logs al ${whereSql}`,
        params,
      ),
      this.pool.query<{
        id: string;
        actor_id: string | null;
        actor_role: string | null;
        actor_username: string | null;
        actor_full_name: string | null;
        device_id: string | null;
        device_name: string | null;
        action: string;
        entity_type: string;
        entity_id: string | null;
        before_data: unknown;
        after_data: unknown;
        metadata: unknown;
        created_at: Date;
      }>(
        `SELECT
           al.id,
           al.actor_id,
           al.actor_role,
           u.username AS actor_username,
           u.full_name AS actor_full_name,
           al.device_id,
           d.name AS device_name,
           al.action,
           al.entity_type,
           al.entity_id,
           al.before_data,
           al.after_data,
           al.metadata,
           al.created_at
         FROM audit_logs al
         LEFT JOIN users u ON u.id = al.actor_id
         LEFT JOIN devices d ON d.id = al.device_id
         ${whereSql}
         ORDER BY al.created_at DESC
         LIMIT $7 OFFSET $8`,
        [...params, limit, offset],
      ),
    ]);

    const totalItems = Number(countRes.rows[0]?.total ?? 0);
    return {
      items: rowsRes.rows.map((r) => ({
        id: r.id,
        actorId: r.actor_id,
        actorRole: r.actor_role,
        actorUsername: r.actor_username,
        actorFullName: r.actor_full_name,
        deviceId: r.device_id,
        deviceName: r.device_name,
        action: r.action,
        entityType: r.entity_type,
        entityId: r.entity_id,
        beforeData: r.before_data,
        afterData: r.after_data,
        metadata: r.metadata,
        createdAt: r.created_at.toISOString(),
      })),
      pagination: {
        page,
        limit,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / limit)),
      },
    };
  }

  async getAuditLogDetail(id: string) {
    const res = await this.pool.query<{
      id: string;
      actor_id: string | null;
      actor_role: string | null;
      actor_username: string | null;
      actor_full_name: string | null;
      device_id: string | null;
      device_name: string | null;
      action: string;
      entity_type: string;
      entity_id: string | null;
      before_data: unknown;
      after_data: unknown;
      metadata: unknown;
      created_at: Date;
    }>(
      `SELECT
         al.id,
         al.actor_id,
         al.actor_role,
         u.username AS actor_username,
         u.full_name AS actor_full_name,
         al.device_id,
         d.name AS device_name,
         al.action,
         al.entity_type,
         al.entity_id,
         al.before_data,
         al.after_data,
         al.metadata,
         al.created_at
       FROM audit_logs al
       LEFT JOIN users u ON u.id = al.actor_id
       LEFT JOIN devices d ON d.id = al.device_id
       WHERE al.id = $1
       LIMIT 1`,
      [id],
    );

    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException({
        code: 'AUDIT_LOG_NOT_FOUND',
        message: 'Entri audit log tidak ditemukan.',
      });
    }

    return {
      id: row.id,
      actorId: row.actor_id,
      actorRole: row.actor_role,
      actorUsername: row.actor_username,
      actorFullName: row.actor_full_name,
      deviceId: row.device_id,
      deviceName: row.device_name,
      action: row.action,
      entityType: row.entity_type,
      entityId: row.entity_id,
      beforeData: row.before_data,
      afterData: row.after_data,
      metadata: row.metadata,
      createdAt: row.created_at.toISOString(),
    };
  }
}
