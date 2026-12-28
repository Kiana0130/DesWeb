import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';

import { insertAuditLog } from '../common/audit/audit-log.util.js';
import type { AuthenticatedUser } from '../common/auth/auth.types.js';
import {
  computeCostIdr,
  computeLineSubtotalIdr,
  formatScaled3,
  isWholeScaled3,
  mulScaled3ToScaled3,
  parseScaled3,
  parseScaled4,
} from '../common/utils/decimal.util.js';
import { generateDocumentNumber } from '../common/utils/time.util.js';
import { DRIZZLE_DB } from '../database/database.constants.js';
import type { DrizzleDb } from '../database/database.provider.js';
import * as schema from '../database/schema/index.js';
import { IdempotencyService } from '../idempotency/idempotency.service.js';
import { InventoryEngineService } from '../inventory/inventory-engine.service.js';
import type {
  CreatePublicWebOrderDto,
  ListWebOrdersQueryDto,
  UpdateWebOrderStatusDto,
} from './dto/web-orders.dto.js';

@Injectable()
export class WebOrdersService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
    private readonly idempotency: IdempotencyService,
    private readonly inventoryEngine: InventoryEngineService,
  ) {}

  /**
   * Pembuatan pesanan ambil di toko oleh pelanggan publik:
   * - order_status = 'baru', payment_status = 'unpaid'
   * - stock_reserved = false (belum mereservasi stok)
   * - seluruh cost snapshot = NULL hingga WEB_ORDER_FULFILL ('selesai')
   * - actor_scope = 'public:web-order' (ditetapkan server-side, tanpa IP)
   */
  async createPublicOrder(
    idempotencyKey: string | undefined,
    dto: CreatePublicWebOrderDto,
  ) {
    const customerName = dto.customerName.trim();
    const customerPhone = dto.customerPhone.trim();
    if (!customerName || !customerPhone) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Nama dan nomor HP pelanggan wajib diisi.',
      });
    }

    return this.idempotency.execute({
      idempotencyKey,
      scope: 'POST:/api/v1/public/web-orders',
      actorScope: 'public:web-order',
      hashInput: { body: dto },
      run: async (_client, txDb) => {
        const unitIds = [...new Set(dto.items.map((i) => i.productUnitId))];
        const unitRows = await txDb
          .select({
            unit: schema.productUnits,
            product: schema.products,
            category: schema.categories,
          })
          .from(schema.productUnits)
          .innerJoin(schema.products, eq(schema.productUnits.productId, schema.products.id))
          .innerJoin(schema.categories, eq(schema.products.categoryId, schema.categories.id))
          .where(inArray(schema.productUnits.id, unitIds));

        const unitMap = new Map(unitRows.map((r) => [r.unit.id, r]));

        let subtotalAmount = 0;
        const preparedItems: Array<{
          productId: string;
          productUnitId: string;
          stockPoolId: string;
          productNameSnapshot: string;
          unitNameSnapshot: string;
          qty: string;
          deductionQtySnapshot: string;
          baseQtyRequired: string;
          unitPriceSnapshot: number;
          lineSubtotal: number;
        }> = [];

        for (const item of dto.items) {
          const found = unitMap.get(item.productUnitId);
          if (
            !found ||
            !found.unit.isActive ||
            !found.unit.isWebVisible ||
            !found.product.isActive ||
            !found.category.isActive
          ) {
            throw new NotFoundException({
              code: 'RESOURCE_NOT_FOUND',
              message: `Satuan produk ${item.productUnitId} tidak tersedia untuk pemesanan website.`,
            });
          }

          const qty3 = parseScaled3(item.qty);
          if (qty3 <= 0n) {
            throw new BadRequestException({
              code: 'VALIDATION_ERROR',
              message: 'Kuantitas pesanan harus lebih besar dari 0.',
            });
          }
          if (!found.unit.allowFractionalQty && !isWholeScaled3(qty3)) {
            throw new UnprocessableEntityException({
              code: 'FRACTIONAL_QTY_NOT_ALLOWED',
              message: `Satuan "${found.unit.name}" tidak mengizinkan kuantitas pecahan.`,
            });
          }

          const deduction3 = parseScaled3(found.unit.deductionQty);
          const baseQtyRequired3 = mulScaled3ToScaled3(qty3, deduction3);
          const lineSubtotal = computeLineSubtotalIdr(found.unit.sellPrice, qty3);
          subtotalAmount += lineSubtotal;

          preparedItems.push({
            productId: found.product.id,
            productUnitId: found.unit.id,
            stockPoolId: found.unit.stockPoolId,
            productNameSnapshot: found.product.name,
            unitNameSnapshot: found.unit.name,
            qty: formatScaled3(qty3),
            deductionQtySnapshot: formatScaled3(deduction3),
            baseQtyRequired: formatScaled3(baseQtyRequired3),
            unitPriceSnapshot: found.unit.sellPrice,
            lineSubtotal,
          });
        }

        const now = new Date();
        const [order] = await txDb
          .insert(schema.webOrders)
          .values({
            orderNumber: generateDocumentNumber('WEB', now),
            customerName,
            customerPhone,
            pickupTimeNote: dto.pickupTimeNote?.trim() || null,
            customerNote: dto.customerNote?.trim() || null,
            orderStatus: 'baru',
            paymentStatus: 'unpaid',
            subtotalAmount,
            totalAmount: subtotalAmount,
            totalCostAmount: null, // Ditetapkan hanya saat WEB_ORDER_FULFILL (selesai)
            grossProfitEstimate: null,
            stockReserved: false,
          })
          .returning();

        const insertedItems = await txDb
          .insert(schema.webOrderItems)
          .values(
            preparedItems.map((item) => ({
              webOrderId: order.id,
              ...item,
              avgUnitCostSnapshot: null, // NULL hingga selesai
              lineCostTotal: null,
            })),
          )
          .returning();

        await insertAuditLog(txDb, {
          actorId: null,
          actorRole: 'PUBLIC',
          deviceId: null,
          action: 'WEB_ORDER_CREATED',
          entityType: 'web_order',
          entityId: order.id,
          afterData: {
            orderNumber: order.orderNumber,
            orderStatus: order.orderStatus,
            paymentStatus: order.paymentStatus,
            totalAmount: order.totalAmount,
            itemCount: insertedItems.length,
            stockReserved: false,
          },
        });

        return {
          statusCode: 201,
          resourceType: 'WEB_ORDER',
          resourceId: order.id,
          responseBody: {
            order,
            items: insertedItems,
          },
        };
      },
    });
  }

  async listOrders(query: ListWebOrdersQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;

    const conditions = [];
    if (query.orderStatus) {
      conditions.push(eq(schema.webOrders.orderStatus, query.orderStatus));
    }
    if (query.paymentStatus) {
      conditions.push(eq(schema.webOrders.paymentStatus, query.paymentStatus));
    }
    if (query.q && query.q.trim().length > 0) {
      const pattern = `%${query.q.trim()}%`;
      const searchCond = or(
        ilike(schema.webOrders.orderNumber, pattern),
        ilike(schema.webOrders.customerName, pattern),
        ilike(schema.webOrders.customerPhone, pattern),
      );
      if (searchCond) {
        conditions.push(searchCond);
      }
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [{ total }] = await this.db
      .select({ total: sql<number>`COUNT(*)::int` })
      .from(schema.webOrders)
      .where(whereClause);

    const rows = await this.db
      .select()
      .from(schema.webOrders)
      .where(whereClause)
      .orderBy(desc(schema.webOrders.createdAt))
      .limit(limit)
      .offset(offset);

    return {
      items: rows,
      pagination: {
        page,
        limit,
        totalItems: total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async getOrderDetail(orderId: string) {
    const [order] = await this.db
      .select()
      .from(schema.webOrders)
      .where(eq(schema.webOrders.id, orderId))
      .limit(1);

    if (!order) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'Pesanan website tidak ditemukan.',
      });
    }

    const [items, payments] = await Promise.all([
      this.db
        .select()
        .from(schema.webOrderItems)
        .where(eq(schema.webOrderItems.webOrderId, orderId))
        .orderBy(asc(schema.webOrderItems.id)),
      this.db
        .select()
        .from(schema.payments)
        .where(eq(schema.payments.webOrderId, orderId))
        .orderBy(asc(schema.payments.createdAt)),
    ]);

    return { order, items, payments };
  }

  /**
   * Transisi status pesanan website (dilindungi Two-Phase Idempotency dengan resource_type = 'WEB_ORDER'):
   * - baru -> diproses: WEB_ORDER_RESERVE (stock_reserved = true)
   * - diproses -> siap_diambil: reservasi tetap aktif
   * - siap_diambil -> selesai: syarat payment_status = 'paid'; WEB_ORDER_FULFILL + tetapkan cost snapshot atomik
   * - baru/diproses/siap_diambil -> dibatalkan: WEB_ORDER_RELEASE bila stock_reserved = true
   */
  async updateOrderStatus(
    actor: AuthenticatedUser,
    orderId: string,
    idempotencyKey: string | undefined,
    dto: UpdateWebOrderStatusDto,
  ) {
    return this.idempotency.execute({
      idempotencyKey,
      scope: 'PATCH:/api/v1/web-orders/:id/status',
      actorScope: `user:${actor.userId}`,
      hashInput: { params: { id: orderId }, body: dto },
      run: async (client, txDb) => {
        const orderRes = await client.query<{
          id: string;
          order_number: string;
          order_status: string;
          payment_status: string;
          total_amount: string;
          stock_reserved: boolean;
        }>(
          `SELECT id, order_number, order_status, payment_status, total_amount::text, stock_reserved
           FROM web_orders
           WHERE id = $1
           FOR UPDATE`,
          [orderId],
        );

        const current = orderRes.rows[0];
        if (!current) {
          throw new NotFoundException({
            code: 'RESOURCE_NOT_FOUND',
            message: 'Pesanan website tidak ditemukan.',
          });
        }

        const fromStatus = current.order_status;
        const toStatus = dto.orderStatus;

        const isAllowedTransition =
          (fromStatus === 'baru' && (toStatus === 'diproses' || toStatus === 'dibatalkan')) ||
          (fromStatus === 'diproses' && (toStatus === 'siap_diambil' || toStatus === 'dibatalkan')) ||
          (fromStatus === 'siap_diambil' && (toStatus === 'selesai' || toStatus === 'dibatalkan'));

        if (!isAllowedTransition) {
          throw new ConflictException({
            code: 'INVALID_STATUS_TRANSITION',
            message: `Transisi status pesanan dari "${fromStatus}" ke "${toStatus}" tidak diizinkan.`,
          });
        }

        const items = await txDb
          .select()
          .from(schema.webOrderItems)
          .where(eq(schema.webOrderItems.webOrderId, orderId))
          .orderBy(asc(schema.webOrderItems.id));

        const now = new Date();
        let updatedOrder: typeof schema.webOrders.$inferSelect;
        let updatedItems = items;

        if (toStatus === 'diproses') {
          // baru -> diproses: reservasi stok (WEB_ORDER_RESERVE)
          const lockedPools = await this.inventoryEngine.lockStockPools(
            client,
            items.map((i) => i.stockPoolId),
          );

          for (const item of items) {
            const pool = lockedPools.get(item.stockPoolId)!;
            const reqBase3 = parseScaled3(item.baseQtyRequired);
            await this.inventoryEngine.applyMutation(client, txDb, pool, {
              movementType: 'WEB_ORDER_RESERVE',
              qtyDelta3: 0n,
              reservedDelta3: reqBase3,
              referenceType: 'WEB_ORDER',
              referenceId: orderId,
              reason: `Reservasi stok pesanan web ${current.order_number}`,
              actorId: actor.userId,
              deviceId: actor.deviceId ?? null,
              insufficientStockDetail: {
                productUnitId: item.productUnitId,
                productName: item.productNameSnapshot,
                unitName: item.unitNameSnapshot,
                requestedBaseQty: item.baseQtyRequired,
              },
            });
          }

          [updatedOrder] = await txDb
            .update(schema.webOrders)
            .set({
              orderStatus: 'diproses',
              stockReserved: true,
              processedBy: actor.userId,
              processedAt: now,
              updatedAt: now,
            })
            .where(eq(schema.webOrders.id, orderId))
            .returning();
        } else if (toStatus === 'siap_diambil') {
          // diproses -> siap_diambil: reservasi tetap dipertahankan
          [updatedOrder] = await txDb
            .update(schema.webOrders)
            .set({
              orderStatus: 'siap_diambil',
              updatedAt: now,
            })
            .where(eq(schema.webOrders.id, orderId))
            .returning();
        } else if (toStatus === 'selesai') {
          // siap_diambil -> selesai: wajib payment_status = 'paid'
          if (current.payment_status !== 'paid') {
            throw new ConflictException({
              code: 'INVALID_STATUS_TRANSITION',
              message: `Pesanan tidak dapat diselesaikan karena payment_status masih "${current.payment_status}" (wajib "paid").`,
            });
          }
          if (!current.stock_reserved) {
            throw new ConflictException({
              code: 'INVALID_STATUS_TRANSITION',
              message: 'Pesanan tidak memiliki reservasi stok aktif untuk diselesaikan.',
            });
          }

          const lockedPools = await this.inventoryEngine.lockStockPools(
            client,
            items.map((i) => i.stockPoolId),
          );

          let totalCostAmount = 0;
          const nextItems: Array<typeof schema.webOrderItems.$inferSelect> = [];

          for (const item of items) {
            const pool = lockedPools.get(item.stockPoolId)!;
            const reqBase3 = parseScaled3(item.baseQtyRequired);

            const mutation = await this.inventoryEngine.applyMutation(client, txDb, pool, {
              movementType: 'WEB_ORDER_FULFILL',
              qtyDelta3: -reqBase3,
              reservedDelta3: -reqBase3,
              referenceType: 'WEB_ORDER',
              referenceId: orderId,
              reason: `Penyelesaian pesanan web ${current.order_number}`,
              actorId: actor.userId,
              deviceId: actor.deviceId ?? null,
            });

            const avgCostSnapshot = mutation.unitCostSnapshot;
            const lineCostTotal = computeCostIdr(parseScaled4(avgCostSnapshot), reqBase3);
            totalCostAmount += lineCostTotal;

            const [savedItem] = await txDb
              .update(schema.webOrderItems)
              .set({
                avgUnitCostSnapshot: avgCostSnapshot,
                lineCostTotal,
              })
              .where(eq(schema.webOrderItems.id, item.id))
              .returning();
            nextItems.push(savedItem);
          }

          updatedItems = nextItems;
          const totalAmount = Number(current.total_amount);
          const grossProfitEstimate = totalAmount - totalCostAmount;

          [updatedOrder] = await txDb
            .update(schema.webOrders)
            .set({
              orderStatus: 'selesai',
              stockReserved: false,
              totalCostAmount,
              grossProfitEstimate,
              completedBy: actor.userId,
              completedAt: now,
              updatedAt: now,
            })
            .where(eq(schema.webOrders.id, orderId))
            .returning();
        } else {
          // -> dibatalkan: lepaskan reservasi hanya apabila stock_reserved = true (mencegah pelepasan ganda!)
          if (current.stock_reserved) {
            const lockedPools = await this.inventoryEngine.lockStockPools(
              client,
              items.map((i) => i.stockPoolId),
            );

            for (const item of items) {
              const pool = lockedPools.get(item.stockPoolId)!;
              const reqBase3 = parseScaled3(item.baseQtyRequired);
              await this.inventoryEngine.applyMutation(client, txDb, pool, {
                movementType: 'WEB_ORDER_RELEASE',
                qtyDelta3: 0n,
                reservedDelta3: -reqBase3,
                referenceType: 'WEB_ORDER',
                referenceId: orderId,
                reason:
                  dto.cancellationReason?.trim() ||
                  `Pelepasan reservasi pembatalan pesanan web ${current.order_number}`,
                actorId: actor.userId,
                deviceId: actor.deviceId ?? null,
              });
            }
          }

          [updatedOrder] = await txDb
            .update(schema.webOrders)
            .set({
              orderStatus: 'dibatalkan',
              stockReserved: false,
              cancelledBy: actor.userId,
              cancelledAt: now,
              cancellationReason: dto.cancellationReason?.trim() || null,
              updatedAt: now,
            })
            .where(eq(schema.webOrders.id, orderId))
            .returning();
        }

        await insertAuditLog(txDb, {
          actorId: actor.userId,
          actorRole: actor.role,
          deviceId: actor.deviceId ?? null,
          action: 'WEB_ORDER_STATUS_UPDATED',
          entityType: 'web_order',
          entityId: orderId,
          beforeData: {
            orderStatus: fromStatus,
            stockReserved: current.stock_reserved,
          },
          afterData: {
            orderStatus: updatedOrder.orderStatus,
            stockReserved: updatedOrder.stockReserved,
            totalCostAmount: updatedOrder.totalCostAmount,
            grossProfitEstimate: updatedOrder.grossProfitEstimate,
          },
          metadata: dto.cancellationReason?.trim()
            ? { cancellationReason: dto.cancellationReason.trim() }
            : null,
        });

        return {
          statusCode: 200,
          resourceType: 'WEB_ORDER',
          resourceId: orderId,
          responseBody: {
            order: updatedOrder,
            items: updatedItems,
          },
        };
      },
    });
  }
}
