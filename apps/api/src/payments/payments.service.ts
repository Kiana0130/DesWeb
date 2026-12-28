import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool, PoolClient } from 'pg';

import { insertAuditLog } from '../common/audit/audit-log.util.js';
import type { AuthenticatedUser } from '../common/auth/auth.types.js';
import { PG_POOL } from '../database/database.constants.js';
import type { DrizzleDb } from '../database/database.provider.js';
import * as schema from '../database/schema/index.js';
import {
  type IdempotencyResult,
  IdempotencyService,
} from '../idempotency/idempotency.service.js';
import type {
  CancelPaymentDto,
  PaymentMethod,
  RecordWebOrderPaymentDto,
} from './dto/payments.dto.js';

export type PosPaymentStatus = 'paid' | 'partially_refunded' | 'refunded';
export type WebOrderPaymentStatus =
  | 'unpaid'
  | 'partially_paid'
  | 'paid'
  | 'partially_refunded'
  | 'refunded';

export interface PosPaymentLineInput {
  method: PaymentMethod;
  amount: number;
  tenderedAmount?: number | null;
  externalReference?: string | null;
  note?: string | null;
}

export interface RefundPaymentLineInput {
  method: PaymentMethod;
  amount: number;
  externalReference?: string | null;
  note?: string | null;
}

export function computePosPaymentStatus(totalPaid: number, totalRefunded: number): PosPaymentStatus {
  if (totalRefunded <= 0) {
    return 'paid';
  }
  if (totalRefunded >= totalPaid) {
    return 'refunded';
  }
  return 'partially_refunded';
}

export function computeWebOrderPaymentStatus(
  totalAmount: number,
  totalPaid: number,
  totalRefunded: number,
): WebOrderPaymentStatus {
  if (totalRefunded > 0) {
    return totalRefunded >= totalPaid ? 'refunded' : 'partially_refunded';
  }
  if (totalPaid <= 0) {
    return 'unpaid';
  }
  if (totalPaid < totalAmount) {
    return 'partially_paid';
  }
  return 'paid';
}

@Injectable()
export class PaymentsService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly idempotency: IdempotencyService,
  ) {}

  /**
   * Memvalidasi aturan metode refund OPEN-04 D:
   * - Pembayaran tunai (CASH) dikembalikan secara tunai (CASH).
   * - Pembayaran transfer/QRIS diutamakan dikembalikan melalui transfer bank (BANK_TRANSFER).
   * - Refund tunai (CASH) atas pembayaran non-tunai hanya diizinkan dengan persetujuan eksplisit OWNER + alasan.
   */
  validateRefundMethodPolicy(params: {
    actor: AuthenticatedUser;
    originalCompletedInPayments: Array<{ method: string; amount: number }>;
    existingCompletedOutPayments: Array<{ method: string; amount: number }>;
    newRefundLines: Array<{ method: PaymentMethod; amount: number }>;
    allowCashRefundForNonCash?: boolean;
    cashRefundApprovalReason?: string;
  }): { usedCashForNonCashOverride: boolean } {
    let origCashIn = 0;
    let origNonCashIn = 0;
    for (const p of params.originalCompletedInPayments) {
      if (p.method === 'CASH') origCashIn += p.amount;
      else origNonCashIn += p.amount;
    }

    let alreadyRefundedCash = 0;
    let alreadyRefundedNonCash = 0;
    for (const p of params.existingCompletedOutPayments) {
      if (p.method === 'CASH') alreadyRefundedCash += p.amount;
      else alreadyRefundedNonCash += p.amount;
    }

    let requestedCashOut = 0;
    let requestedNonCashOut = 0;
    for (const line of params.newRefundLines) {
      if (line.method === 'CASH') requestedCashOut += line.amount;
      else requestedNonCashOut += line.amount;
    }

    const remainingCashEligible = Math.max(0, origCashIn - alreadyRefundedCash);
    const remainingNonCashEligible = Math.max(0, origNonCashIn - alreadyRefundedNonCash);

    // Pembayaran tunai tidak boleh dikembalikan ke non-tunai jika melebihi porsi non-tunai awal
    if (requestedNonCashOut > remainingNonCashEligible) {
      throw new UnprocessableEntityException({
        code: 'RETURN_POLICY_VIOLATION',
        message: 'Pembayaran tunai (CASH) harus dikembalikan secara tunai (CASH) sesuai kebijakan OPEN-04.',
      });
    }

    // Refund tunai atas porsi pembayaran non-tunai membutuhkan persetujuan eksplisit OWNER + alasan
    let usedCashForNonCashOverride = false;
    if (requestedCashOut > remainingCashEligible) {
      if (
        params.actor.role !== 'OWNER' ||
        !params.allowCashRefundForNonCash ||
        !params.cashRefundApprovalReason?.trim()
      ) {
        throw new UnprocessableEntityException({
          code: 'RETURN_POLICY_VIOLATION',
          message:
            'Refund tunai untuk pembayaran non-tunai (transfer bank/QRIS) hanya diperbolehkan dengan persetujuan eksplisit Owner (allowCashRefundForNonCash=true dan cashRefundApprovalReason wajib diisi).',
        });
      }
      usedCashForNonCashOverride = true;
    }

    return { usedCashForNonCashOverride };
  }

  /**
   * Mencatat pembayaran masuk (single/split) untuk transaksi POS dalam transaksi checkout.
   * Wajib melunasi penuh totalAmount; mengembalikan daftar record payments yang tersimpan.
   */
  async recordPosSalePayments(
    txDb: DrizzleDb,
    actor: AuthenticatedUser,
    saleId: string,
    totalAmount: number,
    lines: PosPaymentLineInput[],
  ) {
    if (lines.length === 0) {
      throw new UnprocessableEntityException({
        code: 'PAYMENT_AMOUNT_MISMATCH',
        message: 'Transaksi POS wajib memiliki minimal 1 metode pembayaran.',
      });
    }

    let sumAmount = 0;
    const now = new Date();
    const valuesToInsert: Array<typeof schema.payments.$inferInsert> = [];

    for (const line of lines) {
      if (!Number.isInteger(line.amount) || line.amount <= 0) {
        throw new BadRequestException({
          code: 'VALIDATION_ERROR',
          message: 'Nominal setiap baris pembayaran harus bilangan bulat Rupiah > 0.',
        });
      }
      sumAmount += line.amount;

      if (line.method === 'CASH') {
        const tendered = line.tenderedAmount;
        if (tendered === null || tendered === undefined || !Number.isInteger(tendered)) {
          throw new UnprocessableEntityException({
            code: 'PAYMENT_AMOUNT_MISMATCH',
            message: 'Pembayaran CASH wajib menyertakan tenderedAmount.',
          });
        }
        if (tendered < line.amount) {
          throw new UnprocessableEntityException({
            code: 'PAYMENT_AMOUNT_MISMATCH',
            message: `Uang tunai diterima (${tendered}) kurang dari nominal bayar (${line.amount}).`,
          });
        }
        valuesToInsert.push({
          saleId,
          direction: 'IN',
          method: 'CASH',
          status: 'COMPLETED',
          amount: line.amount,
          tenderedAmount: tendered,
          changeAmount: tendered - line.amount,
          externalReference: null,
          note: line.note?.trim() || null,
          recordedBy: actor.userId,
          verifiedBy: actor.userId,
          paidAt: now,
          cancelledAt: null,
        });
      } else {
        if (line.tenderedAmount !== null && line.tenderedAmount !== undefined) {
          throw new BadRequestException({
            code: 'VALIDATION_ERROR',
            message: 'tenderedAmount hanya berlaku untuk pembayaran tunai (CASH).',
          });
        }
        valuesToInsert.push({
          saleId,
          direction: 'IN',
          method: line.method,
          status: 'COMPLETED',
          amount: line.amount,
          tenderedAmount: null,
          changeAmount: 0,
          externalReference: line.externalReference?.trim() || null,
          note: line.note?.trim() || null,
          recordedBy: actor.userId,
          verifiedBy: actor.userId,
          paidAt: now,
          cancelledAt: null,
        });
      }
    }

    if (sumAmount !== totalAmount) {
      throw new UnprocessableEntityException({
        code: 'PAYMENT_AMOUNT_MISMATCH',
        message: `Total pembayaran (${sumAmount}) harus sama persis dengan total transaksi POS (${totalAmount}).`,
      });
    }

    return txDb.insert(schema.payments).values(valuesToInsert).returning();
  }

  /**
   * Mencatat refund keluar (`direction = 'OUT'`) untuk retur/reversal POS dalam transaksi retur.
   */
  async recordSaleReturnRefunds(
    client: PoolClient,
    txDb: DrizzleDb,
    actor: AuthenticatedUser,
    params: {
      saleId: string;
      saleReturnId: string;
      totalRefundAmount: number;
      refundPayments: RefundPaymentLineInput[];
      allowCashRefundForNonCash?: boolean;
      cashRefundApprovalReason?: string;
    },
  ): Promise<{
    insertedPayments: Array<typeof schema.payments.$inferSelect>;
    newSalePaymentStatus: PosPaymentStatus;
    usedCashForNonCashOverride: boolean;
  }> {
    const sumRefund = params.refundPayments.reduce((acc, p) => acc + p.amount, 0);
    if (sumRefund !== params.totalRefundAmount) {
      throw new UnprocessableEntityException({
        code: 'PAYMENT_AMOUNT_MISMATCH',
        message: `Total refundPayments (${sumRefund}) harus sama dengan totalRefundAmount (${params.totalRefundAmount}).`,
      });
    }

    // Ambil seluruh pembayaran IN dan OUT COMPLETED untuk transaksi sale ini
    const origInRes = await client.query<{ method: string; amount: string }>(
      `SELECT method, amount::text FROM payments WHERE sale_id = $1 AND direction = 'IN' AND status = 'COMPLETED'`,
      [params.saleId],
    );
    const existingOutRes = await client.query<{ method: string; amount: string }>(
      `SELECT p.method, p.amount::text
       FROM payments p
       INNER JOIN sale_returns sr ON sr.id = p.sale_return_id
       WHERE sr.sale_id = $1 AND p.direction = 'OUT' AND p.status = 'COMPLETED'`,
      [params.saleId],
    );

    const origIn = origInRes.rows.map((r) => ({ method: r.method, amount: Number(r.amount) }));
    const existingOut = existingOutRes.rows.map((r) => ({
      method: r.method,
      amount: Number(r.amount),
    }));

    const totalPaid = origIn.reduce((s, r) => s + r.amount, 0);
    const alreadyRefunded = existingOut.reduce((s, r) => s + r.amount, 0);

    if (alreadyRefunded + params.totalRefundAmount > totalPaid) {
      throw new UnprocessableEntityException({
        code: 'REFUND_EXCEEDS_PAID',
        message: `Akumulasi refund (${alreadyRefunded + params.totalRefundAmount}) melebihi total pembayaran transaksi (${totalPaid}).`,
      });
    }

    const policy = this.validateRefundMethodPolicy({
      actor,
      originalCompletedInPayments: origIn,
      existingCompletedOutPayments: existingOut,
      newRefundLines: params.refundPayments,
      allowCashRefundForNonCash: params.allowCashRefundForNonCash,
      cashRefundApprovalReason: params.cashRefundApprovalReason,
    });

    const now = new Date();
    const insertedPayments =
      params.refundPayments.length > 0
        ? await txDb
            .insert(schema.payments)
            .values(
              params.refundPayments.map((line) => ({
                saleReturnId: params.saleReturnId,
                direction: 'OUT',
                method: line.method,
                status: 'COMPLETED',
                amount: line.amount,
                tenderedAmount: null,
                changeAmount: 0,
                externalReference: line.externalReference?.trim() || null,
                note:
                  policy.usedCashForNonCashOverride && line.method === 'CASH'
                    ? [
                        line.note?.trim(),
                        `[Owner Cash-For-NonCash Approval: ${params.cashRefundApprovalReason?.trim()}]`,
                      ]
                        .filter(Boolean)
                        .join(' ')
                    : line.note?.trim() || null,
                recordedBy: actor.userId,
                verifiedBy: actor.userId,
                paidAt: now,
                cancelledAt: null,
              })),
            )
            .returning()
        : [];

    const newTotalRefunded = alreadyRefunded + params.totalRefundAmount;
    const newSalePaymentStatus = computePosPaymentStatus(totalPaid, newTotalRefunded);

    return {
      insertedPayments,
      newSalePaymentStatus,
      usedCashForNonCashOverride: policy.usedCashForNonCashOverride,
    };
  }

  private async recalculateWebOrderPaymentTotals(client: PoolClient, webOrderId: string) {
    const res = await client.query<{ direction: string; method: string; amount: string }>(
      `SELECT direction, method, amount::text
       FROM payments
       WHERE web_order_id = $1 AND status = 'COMPLETED'`,
      [webOrderId],
    );
    let totalPaid = 0;
    let totalRefunded = 0;
    const completedIn: Array<{ method: string; amount: number }> = [];
    const completedOut: Array<{ method: string; amount: number }> = [];

    for (const r of res.rows) {
      const amt = Number(r.amount);
      if (r.direction === 'IN') {
        totalPaid += amt;
        completedIn.push({ method: r.method, amount: amt });
      } else {
        totalRefunded += amt;
        completedOut.push({ method: r.method, amount: amt });
      }
    }

    return { totalPaid, totalRefunded, completedIn, completedOut };
  }

  async recordWebOrderPayment(
    actor: AuthenticatedUser,
    webOrderId: string,
    idempotencyKey: string | undefined,
    dto: RecordWebOrderPaymentDto,
  ) {
    const status = dto.status ?? 'COMPLETED';
    if (dto.direction === 'OUT' && status === 'PENDING') {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Refund keluar (OUT) harus dicatat dengan status COMPLETED.',
      });
    }

    if (dto.method === 'CASH' && dto.direction === 'IN') {
      if (dto.tenderedAmount === null || dto.tenderedAmount === undefined) {
        throw new UnprocessableEntityException({
          code: 'PAYMENT_AMOUNT_MISMATCH',
          message: 'Pembayaran CASH masuk wajib menyertakan tenderedAmount >= amount.',
        });
      }
      if (dto.tenderedAmount < dto.amount) {
        throw new UnprocessableEntityException({
          code: 'PAYMENT_AMOUNT_MISMATCH',
          message: `tenderedAmount (${dto.tenderedAmount}) tidak boleh lebih kecil dari amount (${dto.amount}).`,
        });
      }
    } else if (dto.tenderedAmount !== null && dto.tenderedAmount !== undefined) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'tenderedAmount hanya berlaku untuk pembayaran tunai masuk (CASH + IN).',
      });
    }

    return this.idempotency.execute({
      idempotencyKey,
      scope: 'POST:/api/v1/web-orders/:id/payments',
      actorScope: `user:${actor.userId}`,
      hashInput: { params: { id: webOrderId }, body: dto },
      run: async (client, txDb) => {
        // Wajib mengunci baris web_orders FOR UPDATE untuk mencegah overpayment dari 2 request paralel!
        const orderRes = await client.query<{
          id: string;
          order_number: string;
          order_status: string;
          payment_status: string;
          total_amount: string;
        }>(
          `SELECT id, order_number, order_status, payment_status, total_amount::text
           FROM web_orders
           WHERE id = $1
           FOR UPDATE`,
          [webOrderId],
        );

        const order = orderRes.rows[0];
        if (!order) {
          throw new NotFoundException({
            code: 'RESOURCE_NOT_FOUND',
            message: 'Pesanan website tidak ditemukan.',
          });
        }

        const totalOrderAmount = Number(order.total_amount);
        const totals = await this.recalculateWebOrderPaymentTotals(client, webOrderId);

        let usedCashForNonCashOverride = false;

        if (dto.direction === 'IN') {
          if (order.order_status === 'dibatalkan') {
            throw new ConflictException({
              code: 'INVALID_STATUS_TRANSITION',
              message: 'Tidak dapat mencatat pembayaran masuk pada pesanan yang sudah dibatalkan.',
            });
          }
          if (status === 'COMPLETED' && totals.totalPaid + dto.amount > totalOrderAmount) {
            throw new UnprocessableEntityException({
              code: 'PAYMENT_EXCEEDS_ORDER_TOTAL',
              message: `Akumulasi pembayaran masuk (${totals.totalPaid + dto.amount}) akan melebihi total tagihan pesanan (${totalOrderAmount}). Overpayment tidak diizinkan pada versi pertama.`,
            });
          }
        } else {
          // direction === 'OUT' (refund)
          if (totals.totalRefunded + dto.amount > totals.totalPaid) {
            throw new UnprocessableEntityException({
              code: 'REFUND_EXCEEDS_PAID',
              message: `Akumulasi refund (${totals.totalRefunded + dto.amount}) melebihi total pembayaran masuk yang sudah selesai (${totals.totalPaid}).`,
            });
          }

          const policy = this.validateRefundMethodPolicy({
            actor,
            originalCompletedInPayments: totals.completedIn,
            existingCompletedOutPayments: totals.completedOut,
            newRefundLines: [{ method: dto.method, amount: dto.amount }],
            allowCashRefundForNonCash: dto.allowCashRefundForNonCash,
            cashRefundApprovalReason: dto.cashRefundApprovalReason,
          });
          usedCashForNonCashOverride = policy.usedCashForNonCashOverride;
        }

        const now = new Date();
        const isCashIn = dto.method === 'CASH' && dto.direction === 'IN';
        const [payment] = await txDb
          .insert(schema.payments)
          .values({
            webOrderId,
            direction: dto.direction,
            method: dto.method,
            status,
            amount: dto.amount,
            tenderedAmount: isCashIn ? dto.tenderedAmount! : null,
            changeAmount: isCashIn ? dto.tenderedAmount! - dto.amount : 0,
            externalReference: dto.externalReference?.trim() || null,
            note: usedCashForNonCashOverride
              ? [
                  dto.note?.trim(),
                  `[Owner Cash-For-NonCash Approval: ${dto.cashRefundApprovalReason?.trim()}]`,
                ]
                  .filter(Boolean)
                  .join(' ')
              : dto.note?.trim() || null,
            recordedBy: actor.userId,
            verifiedBy: status === 'COMPLETED' ? actor.userId : null,
            paidAt: status === 'COMPLETED' ? now : null,
            cancelledAt: null,
          })
          .returning();

        const nextTotalPaid =
          dto.direction === 'IN' && status === 'COMPLETED'
            ? totals.totalPaid + dto.amount
            : totals.totalPaid;
        const nextTotalRefunded =
          dto.direction === 'OUT' && status === 'COMPLETED'
            ? totals.totalRefunded + dto.amount
            : totals.totalRefunded;

        const nextPaymentStatus = computeWebOrderPaymentStatus(
          totalOrderAmount,
          nextTotalPaid,
          nextTotalRefunded,
        );

        await txDb
          .update(schema.webOrders)
          .set({ paymentStatus: nextPaymentStatus, updatedAt: now })
          .where(eq(schema.webOrders.id, webOrderId));

        await insertAuditLog(txDb, {
          actorId: actor.userId,
          actorRole: actor.role,
          deviceId: actor.deviceId ?? null,
          action:
            dto.direction === 'OUT'
              ? 'WEB_ORDER_REFUND_RECORDED'
              : status === 'COMPLETED'
                ? 'WEB_ORDER_PAYMENT_COMPLETED'
                : 'WEB_ORDER_PAYMENT_PENDING_CREATED',
          entityType: 'payment',
          entityId: payment.id,
          beforeData: { webOrderPaymentStatus: order.payment_status },
          afterData: {
            webOrderId,
            direction: payment.direction,
            method: payment.method,
            status: payment.status,
            amount: payment.amount,
            webOrderPaymentStatus: nextPaymentStatus,
          },
          metadata: usedCashForNonCashOverride
            ? { cashRefundApprovalReason: dto.cashRefundApprovalReason?.trim() }
            : null,
        });

        return {
          statusCode: 201,
          resourceType: 'PAYMENT',
          resourceId: payment.id,
          responseBody: {
            payment,
            webOrder: {
              id: webOrderId,
              orderNumber: order.order_number,
              totalAmount: totalOrderAmount,
              totalPaid: nextTotalPaid,
              totalRefunded: nextTotalRefunded,
              paymentStatus: nextPaymentStatus,
            },
          },
        };
      },
    });
  }

  async confirmPendingPayment(
    actor: AuthenticatedUser,
    paymentId: string,
    idempotencyKey: string | undefined,
  ) {
    return this.idempotency.execute({
      idempotencyKey,
      scope: 'PATCH:/api/v1/payments/:id/confirm',
      actorScope: `user:${actor.userId}`,
      hashInput: { params: { id: paymentId } },
      run: async (client, txDb) => {
        const payRes = await client.query<{
          id: string;
          web_order_id: string | null;
          direction: string;
          method: string;
          status: string;
          amount: string;
        }>(
          `SELECT id, web_order_id, direction, method, status, amount::text
           FROM payments
           WHERE id = $1
           FOR UPDATE`,
          [paymentId],
        );

        const existing = payRes.rows[0];
        if (!existing) {
          throw new NotFoundException({
            code: 'RESOURCE_NOT_FOUND',
            message: 'Data pembayaran tidak ditemukan.',
          });
        }

        if (existing.status !== 'PENDING') {
          throw new ConflictException({
            code: 'INVALID_STATUS_TRANSITION',
            message: `Pembayaran berstatus ${existing.status} tidak dapat dikonfirmasi lagi.`,
          });
        }

        if (!existing.web_order_id || existing.direction !== 'IN') {
          throw new ConflictException({
            code: 'INVALID_STATUS_TRANSITION',
            message: 'Hanya pembayaran masuk pesanan website berstatus PENDING yang dapat dikonfirmasi.',
          });
        }

        // Kunci web_orders FOR UPDATE untuk mencegah dua konfirmasi paralel melewati total_amount!
        const orderRes = await client.query<{
          id: string;
          order_number: string;
          order_status: string;
          payment_status: string;
          total_amount: string;
        }>(
          `SELECT id, order_number, order_status, payment_status, total_amount::text
           FROM web_orders
           WHERE id = $1
           FOR UPDATE`,
          [existing.web_order_id],
        );

        const order = orderRes.rows[0];
        if (!order) {
          throw new NotFoundException({
            code: 'RESOURCE_NOT_FOUND',
            message: 'Pesanan website terkait tidak ditemukan.',
          });
        }

        if (order.order_status === 'dibatalkan') {
          throw new ConflictException({
            code: 'INVALID_STATUS_TRANSITION',
            message: 'Pembayaran tidak dapat dikonfirmasi karena pesanan sudah dibatalkan.',
          });
        }

        const totalOrderAmount = Number(order.total_amount);
        const amount = Number(existing.amount);
        const totals = await this.recalculateWebOrderPaymentTotals(client, order.id);

        if (totals.totalPaid + amount > totalOrderAmount) {
          throw new UnprocessableEntityException({
            code: 'PAYMENT_EXCEEDS_ORDER_TOTAL',
            message: `Konfirmasi pembayaran ini akan membuat total bayar (${totals.totalPaid + amount}) melebihi total pesanan (${totalOrderAmount}).`,
          });
        }

        const now = new Date();
        const [updatedPayment] = await txDb
          .update(schema.payments)
          .set({
            status: 'COMPLETED',
            verifiedBy: actor.userId,
            paidAt: now,
          })
          .where(eq(schema.payments.id, paymentId))
          .returning();

        const nextTotalPaid = totals.totalPaid + amount;
        const nextPaymentStatus = computeWebOrderPaymentStatus(
          totalOrderAmount,
          nextTotalPaid,
          totals.totalRefunded,
        );

        await txDb
          .update(schema.webOrders)
          .set({ paymentStatus: nextPaymentStatus, updatedAt: now })
          .where(eq(schema.webOrders.id, order.id));

        await insertAuditLog(txDb, {
          actorId: actor.userId,
          actorRole: actor.role,
          deviceId: actor.deviceId ?? null,
          action: 'PAYMENT_CONFIRMED',
          entityType: 'payment',
          entityId: updatedPayment.id,
          beforeData: { status: 'PENDING', webOrderPaymentStatus: order.payment_status },
          afterData: {
            status: 'COMPLETED',
            amount,
            webOrderId: order.id,
            webOrderPaymentStatus: nextPaymentStatus,
          },
        });

        return {
          statusCode: 200,
          resourceType: 'PAYMENT',
          resourceId: updatedPayment.id,
          responseBody: {
            payment: updatedPayment,
            webOrder: {
              id: order.id,
              orderNumber: order.order_number,
              totalAmount: totalOrderAmount,
              totalPaid: nextTotalPaid,
              totalRefunded: totals.totalRefunded,
              paymentStatus: nextPaymentStatus,
            },
          },
        };
      },
    });
  }

  async cancelPendingPayment(
    actor: AuthenticatedUser,
    paymentId: string,
    idempotencyKey: string | undefined,
    dto: CancelPaymentDto,
  ): Promise<IdempotencyResult<unknown>> {
    const reason = dto.reason.trim();
    if (!reason) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Alasan pembatalan pembayaran (reason) wajib diisi.',
      });
    }

    const executeCancel = async (client: PoolClient, txDb: DrizzleDb) => {
      const payRes = await client.query<{
        id: string;
        status: string;
        note: string | null;
      }>(`SELECT id, status, note FROM payments WHERE id = $1 FOR UPDATE`, [paymentId]);

      const existing = payRes.rows[0];
      if (!existing) {
        throw new NotFoundException({
          code: 'RESOURCE_NOT_FOUND',
          message: 'Data pembayaran tidak ditemukan.',
        });
      }

      if (existing.status === 'COMPLETED') {
        throw new ConflictException({
          code: 'PAYMENT_IMMUTABLE',
          message:
            'Pembayaran berstatus COMPLETED bersifat immutable dan tidak dapat dibatalkan. Gunakan refund keluar (OUT).',
        });
      }

      if (existing.status !== 'PENDING') {
        throw new ConflictException({
          code: 'INVALID_STATUS_TRANSITION',
          message: `Pembayaran berstatus ${existing.status} tidak dapat dibatalkan.`,
        });
      }

      const now = new Date();
      const [cancelled] = await txDb
        .update(schema.payments)
        .set({
          status: 'CANCELLED',
          cancelledAt: now,
          note: [existing.note, `[Dibatalkan: ${reason}]`].filter(Boolean).join(' '),
        })
        .where(eq(schema.payments.id, paymentId))
        .returning();

      await insertAuditLog(txDb, {
        actorId: actor.userId,
        actorRole: actor.role,
        deviceId: actor.deviceId ?? null,
        action: 'PAYMENT_CANCELLED',
        entityType: 'payment',
        entityId: cancelled.id,
        beforeData: { status: 'PENDING' },
        afterData: { status: 'CANCELLED' },
        metadata: { reason },
      });

      return {
        statusCode: 200,
        resourceType: 'PAYMENT' as const,
        resourceId: cancelled.id,
        responseBody: { payment: cancelled },
      };
    };

    if (idempotencyKey && idempotencyKey.trim().length > 0) {
      return this.idempotency.execute({
        idempotencyKey,
        scope: 'PATCH:/api/v1/payments/:id/cancel',
        actorScope: `user:${actor.userId}`,
        hashInput: { params: { id: paymentId }, body: dto },
        run: executeCancel,
      });
    }

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const txDb = drizzle(client, { schema });
      const out = await executeCancel(client, txDb);
      await client.query('COMMIT');
      return { replayed: false, statusCode: out.statusCode, body: out.responseBody };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
