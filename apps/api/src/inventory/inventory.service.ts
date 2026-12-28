import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';

import { insertAuditLog } from '../common/audit/audit-log.util.js';
import type { AuthenticatedUser } from '../common/auth/auth.types.js';
import { extractPgError } from '../common/database/pg-error.util.js';
import {
  computeCostIdr,
  computeTransferUnitCost4,
  computeUnitCostPerBase4,
  formatScaled3,
  formatScaled4,
  mulScaled3ToScaled3,
  parseScaled3,
  parseScaled4,
} from '../common/utils/decimal.util.js';
import { generateDocumentNumber } from '../common/utils/time.util.js';
import { DRIZZLE_DB, PG_POOL } from '../database/database.constants.js';
import type { DrizzleDb } from '../database/database.provider.js';
import * as schema from '../database/schema/index.js';
import { IdempotencyService } from '../idempotency/idempotency.service.js';
import type {
  CreatePurchaseDto,
  CreateStockPoolDto,
  ListMovementsQueryDto,
  OpeningBalanceDto,
  PackageBreakDto,
  StockAdjustmentDto,
  UpdateStockPoolDto,
} from './dto/inventory.dto.js';
import { InventoryEngineService } from './inventory-engine.service.js';

@Injectable()
export class InventoryService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
    private readonly engine: InventoryEngineService,
    private readonly idempotency: IdempotencyService,
  ) {}

  private mapPgError(error: unknown): never {
    const pgErr = extractPgError(error);
    if (pgErr.code === '23505') {
      throw new ConflictException({
        code: 'DUPLICATE_CODE',
        message: 'Data unik sudah digunakan pada inventaris.',
      });
    }
    if (pgErr.code === '23503') {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Relasi produk, satuan, atau stock pool tidak valid.',
      });
    }
    if (pgErr.code === '23514') {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Nilai melanggar batas integritas database inventaris.',
      });
    }
    throw error;
  }

  async listStockPools() {
    const rows = await this.db
      .select({
        pool: schema.stockPools,
        productName: schema.products.name,
        productSku: schema.products.sku,
        stockMode: schema.products.stockMode,
      })
      .from(schema.stockPools)
      .innerJoin(schema.products, eq(schema.stockPools.productId, schema.products.id))
      .orderBy(asc(schema.products.name), asc(schema.stockPools.name));

    return rows.map(({ pool, productName, productSku, stockMode }) => {
      const onHand3 = parseScaled3(pool.onHandQty);
      const reserved3 = parseScaled3(pool.reservedQty);
      const min3 = parseScaled3(pool.minStockQty);
      const available3 = onHand3 - reserved3;
      const stockHealth =
        available3 <= 0n ? 'OUT_OF_STOCK' : available3 <= min3 ? 'LOW_STOCK' : 'HEALTHY';

      return {
        id: pool.id,
        productId: pool.productId,
        productName,
        productSku,
        stockMode,
        name: pool.name,
        baseUnit: pool.baseUnit,
        onHandQty: pool.onHandQty,
        reservedQty: pool.reservedQty,
        availableQty: formatScaled3(available3),
        minStockQty: pool.minStockQty,
        targetStockQty: pool.targetStockQty,
        avgUnitCost: pool.avgUnitCost,
        lastMovementSeq: pool.lastMovementSeq,
        stockHealth,
        isActive: pool.isActive,
        updatedAt: pool.updatedAt,
      };
    });
  }

  async createStockPool(actor: AuthenticatedUser, productId: string, dto: CreateStockPoolDto) {
    const min3 = parseScaled3(dto.minStockQty ?? '0.000');
    const target3 = parseScaled3(dto.targetStockQty ?? '0.000');
    if (min3 < 0n || target3 < min3) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'targetStockQty harus lebih besar atau sama dengan minStockQty (>= 0).',
      });
    }

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const txDb = drizzle(client, { schema });

      const [product] = await txDb
        .select({ id: schema.products.id, stockMode: schema.products.stockMode })
        .from(schema.products)
        .where(eq(schema.products.id, productId))
        .limit(1);

      if (!product) {
        throw new NotFoundException({
          code: 'RESOURCE_NOT_FOUND',
          message: 'Produk tidak ditemukan.',
        });
      }

      if (product.stockMode === 'SHARED') {
        const existingPools = await txDb
          .select({ id: schema.stockPools.id })
          .from(schema.stockPools)
          .where(eq(schema.stockPools.productId, productId));
        if (existingPools.length >= 1) {
          throw new BadRequestException({
            code: 'VALIDATION_ERROR',
            message: 'Produk mode SHARED hanya boleh memiliki 1 stock pool.',
          });
        }
      }

      const [created] = await txDb
        .insert(schema.stockPools)
        .values({
          productId,
          name: dto.name.trim(),
          baseUnit: dto.baseUnit.trim(),
          onHandQty: '0.000',
          reservedQty: '0.000',
          minStockQty: formatScaled3(min3),
          targetStockQty: formatScaled3(target3),
          avgUnitCost: '0.0000',
          lastMovementSeq: 0,
          isActive: true,
        })
        .returning();

      await insertAuditLog(txDb, {
        actorId: actor.userId,
        actorRole: actor.role,
        deviceId: actor.deviceId ?? null,
        action: 'STOCK_POOL_CREATED',
        entityType: 'stock_pool',
        entityId: created.id,
        afterData: {
          productId: created.productId,
          name: created.name,
          baseUnit: created.baseUnit,
          minStockQty: created.minStockQty,
          targetStockQty: created.targetStockQty,
        },
      });

      await client.query('COMMIT');
      return created;
    } catch (error: unknown) {
      await client.query('ROLLBACK');
      this.mapPgError(error);
    } finally {
      client.release();
    }
  }

  async updateStockPool(actor: AuthenticatedUser, poolId: string, dto: UpdateStockPoolDto) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const txDb = drizzle(client, { schema });

      const [existing] = await txDb
        .select()
        .from(schema.stockPools)
        .where(eq(schema.stockPools.id, poolId))
        .limit(1);

      if (!existing) {
        throw new NotFoundException({
          code: 'RESOURCE_NOT_FOUND',
          message: 'Stock pool tidak ditemukan.',
        });
      }

      const nextMin3 = parseScaled3(dto.minStockQty ?? existing.minStockQty);
      const nextTarget3 = parseScaled3(dto.targetStockQty ?? existing.targetStockQty);
      if (nextMin3 < 0n || nextTarget3 < nextMin3) {
        throw new BadRequestException({
          code: 'VALIDATION_ERROR',
          message: 'targetStockQty harus lebih besar atau sama dengan minStockQty (>= 0).',
        });
      }

      const patch: Partial<typeof schema.stockPools.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (dto.name !== undefined) {
        const trimmed = dto.name.trim();
        if (!trimmed) {
          throw new BadRequestException({
            code: 'VALIDATION_ERROR',
            message: 'Nama stock pool tidak boleh kosong.',
          });
        }
        patch.name = trimmed;
      }
      if (dto.minStockQty !== undefined) patch.minStockQty = formatScaled3(nextMin3);
      if (dto.targetStockQty !== undefined) patch.targetStockQty = formatScaled3(nextTarget3);
      if (dto.isActive !== undefined) patch.isActive = dto.isActive;

      const [updated] = await txDb
        .update(schema.stockPools)
        .set(patch)
        .where(eq(schema.stockPools.id, poolId))
        .returning();

      await insertAuditLog(txDb, {
        actorId: actor.userId,
        actorRole: actor.role,
        deviceId: actor.deviceId ?? null,
        action: 'STOCK_POOL_UPDATED',
        entityType: 'stock_pool',
        entityId: updated.id,
        beforeData: {
          name: existing.name,
          minStockQty: existing.minStockQty,
          targetStockQty: existing.targetStockQty,
          isActive: existing.isActive,
        },
        afterData: {
          name: updated.name,
          minStockQty: updated.minStockQty,
          targetStockQty: updated.targetStockQty,
          isActive: updated.isActive,
        },
      });

      await client.query('COMMIT');
      return updated;
    } catch (error: unknown) {
      await client.query('ROLLBACK');
      this.mapPgError(error);
    } finally {
      client.release();
    }
  }

  async recordOpeningBalance(
    actor: AuthenticatedUser,
    idempotencyKey: string | undefined,
    dto: OpeningBalanceDto,
  ) {
    const qty3 = parseScaled3(dto.qty);
    const unitCost4 = parseScaled4(dto.unitCost);
    if (qty3 <= 0n) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Kuantitas saldo awal (qty) harus lebih besar dari 0.',
      });
    }
    if (unitCost4 < 0n) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Harga modal awal (unitCost) tidak boleh negatif.',
      });
    }

    return this.idempotency.execute({
      idempotencyKey,
      scope: 'POST:/api/v1/inventory/opening-balance',
      actorScope: `user:${actor.userId}`,
      hashInput: { body: dto },
      run: async (client, txDb) => {
        const lockedMap = await this.engine.lockStockPools(client, [dto.stockPoolId]);
        const pool = lockedMap.get(dto.stockPoolId)!;

        if (pool.lastMovementSeq > 0) {
          throw new ConflictException({
            code: 'INVALID_STATUS_TRANSITION',
            message:
              'Saldo awal (OPENING_BALANCE) hanya dapat dicatat pada stock pool yang belum memiliki histori mutasi. Gunakan adjustment atau pembelian.',
          });
        }

        const referenceId = randomUUID();
        const mutation = await this.engine.applyMutation(client, txDb, pool, {
          movementType: 'OPENING_BALANCE',
          qtyDelta3: qty3,
          reservedDelta3: 0n,
          incomingUnitCost4: unitCost4,
          referenceType: 'OPENING',
          referenceId,
          reason: dto.reason?.trim() || 'Stok opname awal',
          actorId: actor.userId,
          deviceId: actor.deviceId ?? null,
        });

        await insertAuditLog(txDb, {
          actorId: actor.userId,
          actorRole: actor.role,
          deviceId: actor.deviceId ?? null,
          action: 'INVENTORY_OPENING_BALANCE',
          entityType: 'stock_pool',
          entityId: pool.id,
          beforeData: { onHandQty: mutation.onHandBefore, avgUnitCost: mutation.avgCostBefore },
          afterData: {
            onHandQty: mutation.onHandAfter,
            avgUnitCost: mutation.avgCostAfter,
            poolSeq: mutation.poolSeq,
            movementId: mutation.movementId,
          },
          metadata: { reason: dto.reason?.trim() || 'Stok opname awal' },
        });

        return {
          statusCode: 201,
          resourceType: 'STOCK_OPENING',
          resourceId: mutation.movementId,
          responseBody: {
            movementId: mutation.movementId,
            stockPoolId: pool.id,
            poolSeq: mutation.poolSeq,
            onHandQty: mutation.onHandAfter,
            reservedQty: mutation.reservedAfter,
            availableQty: formatScaled3(pool.onHandQty3 - pool.reservedQty3),
            avgUnitCost: mutation.avgCostAfter,
          },
        };
      },
    });
  }

  async recordAdjustment(
    actor: AuthenticatedUser,
    idempotencyKey: string | undefined,
    dto: StockAdjustmentDto,
  ) {
    const qty3 = parseScaled3(dto.qty);
    const reason = dto.reason.trim();
    if (qty3 <= 0n || !reason) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'qty harus > 0 dan reason wajib diisi.',
      });
    }
    const incomingCost4 = dto.unitCost !== undefined ? parseScaled4(dto.unitCost) : undefined;
    if (incomingCost4 !== undefined && incomingCost4 < 0n) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'unitCost tidak boleh negatif.',
      });
    }

    return this.idempotency.execute({
      idempotencyKey,
      scope: 'POST:/api/v1/inventory/adjustments',
      actorScope: `user:${actor.userId}`,
      hashInput: { body: dto },
      run: async (client, txDb) => {
        const lockedMap = await this.engine.lockStockPools(client, [dto.stockPoolId]);
        const pool = lockedMap.get(dto.stockPoolId)!;

        const isOut = dto.direction === 'OUT';
        const referenceId = randomUUID();
        const mutation = await this.engine.applyMutation(client, txDb, pool, {
          movementType: isOut ? 'ADJUSTMENT_OUT' : 'ADJUSTMENT_IN',
          qtyDelta3: isOut ? -qty3 : qty3,
          reservedDelta3: 0n,
          incomingUnitCost4: isOut ? undefined : incomingCost4,
          referenceType: 'ADJUSTMENT',
          referenceId,
          reason,
          actorId: actor.userId,
          deviceId: actor.deviceId ?? null,
        });

        await insertAuditLog(txDb, {
          actorId: actor.userId,
          actorRole: actor.role,
          deviceId: actor.deviceId ?? null,
          action: isOut ? 'INVENTORY_ADJUSTMENT_OUT' : 'INVENTORY_ADJUSTMENT_IN',
          entityType: 'stock_pool',
          entityId: pool.id,
          beforeData: { onHandQty: mutation.onHandBefore, avgUnitCost: mutation.avgCostBefore },
          afterData: {
            onHandQty: mutation.onHandAfter,
            avgUnitCost: mutation.avgCostAfter,
            poolSeq: mutation.poolSeq,
            movementId: mutation.movementId,
          },
          metadata: { reason, direction: dto.direction, qty: formatScaled3(qty3) },
        });

        return {
          statusCode: 201,
          resourceType: 'STOCK_ADJUSTMENT',
          resourceId: mutation.movementId,
          responseBody: {
            movementId: mutation.movementId,
            stockPoolId: pool.id,
            movementType: isOut ? 'ADJUSTMENT_OUT' : 'ADJUSTMENT_IN',
            poolSeq: mutation.poolSeq,
            onHandQty: mutation.onHandAfter,
            reservedQty: mutation.reservedAfter,
            availableQty: formatScaled3(pool.onHandQty3 - pool.reservedQty3),
            avgUnitCost: mutation.avgCostAfter,
          },
        };
      },
    });
  }

  async recordPackageBreak(
    actor: AuthenticatedUser,
    idempotencyKey: string | undefined,
    dto: PackageBreakDto,
  ) {
    if (dto.sourcePoolId === dto.targetPoolId) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Pool sumber dan pool tujuan tidak boleh sama.',
      });
    }

    const sourceQty3 = parseScaled3(dto.sourceQtyDeducted);
    const factor3 = parseScaled3(dto.conversionFactor);
    if (sourceQty3 <= 0n || factor3 <= 0n) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'sourceQtyDeducted dan conversionFactor harus lebih besar dari 0.',
      });
    }

    const targetQty3 = mulScaled3ToScaled3(sourceQty3, factor3);
    if (targetQty3 <= 0n) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Hasil konversi targetQtyAdded harus lebih besar dari 0.',
      });
    }

    return this.idempotency.execute({
      idempotencyKey,
      scope: 'POST:/api/v1/inventory/package-breaks',
      actorScope: `user:${actor.userId}`,
      hashInput: { body: dto },
      run: async (client, txDb) => {
        // Kunci deterministik ORDER BY id ASC untuk mencegah deadlock saat 2 package break paralel.
        const lockedMap = await this.engine.lockStockPools(client, [
          dto.sourcePoolId,
          dto.targetPoolId,
        ]);
        const sourcePool = lockedMap.get(dto.sourcePoolId)!;
        const targetPool = lockedMap.get(dto.targetPoolId)!;

        if (sourcePool.productId !== targetPool.productId) {
          throw new BadRequestException({
            code: 'VALIDATION_ERROR',
            message: 'Pemecahan kemasan hanya diizinkan antar stock pool dari produk yang sama.',
          });
        }

        const transferredUnitCost4 = computeTransferUnitCost4(sourcePool.avgUnitCost4, factor3);

        const [breakRecord] = await txDb
          .insert(schema.packageBreaks)
          .values({
            productId: sourcePool.productId,
            sourcePoolId: sourcePool.id,
            targetPoolId: targetPool.id,
            sourceQtyDeducted: formatScaled3(sourceQty3),
            conversionFactor: formatScaled3(factor3),
            targetQtyAdded: formatScaled3(targetQty3),
            transferredUnitCost: formatScaled4(transferredUnitCost4),
            note: dto.note?.trim() || null,
            actorId: actor.userId,
          })
          .returning();

        const outMovement = await this.engine.applyMutation(client, txDb, sourcePool, {
          movementType: 'PACKAGE_BREAK_OUT',
          qtyDelta3: -sourceQty3,
          reservedDelta3: 0n,
          referenceType: 'PACKAGE_BREAK',
          referenceId: breakRecord.id,
          reason: dto.note?.trim() || `Pecah kemasan ke ${targetPool.name}`,
          actorId: actor.userId,
          deviceId: actor.deviceId ?? null,
        });

        const inMovement = await this.engine.applyMutation(client, txDb, targetPool, {
          movementType: 'PACKAGE_BREAK_IN',
          qtyDelta3: targetQty3,
          reservedDelta3: 0n,
          incomingUnitCost4: transferredUnitCost4,
          referenceType: 'PACKAGE_BREAK',
          referenceId: breakRecord.id,
          reason: dto.note?.trim() || `Hasil pecah kemasan dari ${sourcePool.name}`,
          actorId: actor.userId,
          deviceId: actor.deviceId ?? null,
        });

        await insertAuditLog(txDb, {
          actorId: actor.userId,
          actorRole: actor.role,
          deviceId: actor.deviceId ?? null,
          action: 'INVENTORY_PACKAGE_BREAK',
          entityType: 'package_break',
          entityId: breakRecord.id,
          afterData: {
            productId: sourcePool.productId,
            sourcePoolId: sourcePool.id,
            targetPoolId: targetPool.id,
            sourceQtyDeducted: breakRecord.sourceQtyDeducted,
            conversionFactor: breakRecord.conversionFactor,
            targetQtyAdded: breakRecord.targetQtyAdded,
            transferredUnitCost: breakRecord.transferredUnitCost,
            sourceOnHandAfter: outMovement.onHandAfter,
            targetOnHandAfter: inMovement.onHandAfter,
            targetAvgCostAfter: inMovement.avgCostAfter,
          },
        });

        return {
          statusCode: 201,
          resourceType: 'PACKAGE_BREAK',
          resourceId: breakRecord.id,
          responseBody: {
            id: breakRecord.id,
            productId: breakRecord.productId,
            sourcePoolId: breakRecord.sourcePoolId,
            targetPoolId: breakRecord.targetPoolId,
            sourceQtyDeducted: breakRecord.sourceQtyDeducted,
            conversionFactor: breakRecord.conversionFactor,
            targetQtyAdded: breakRecord.targetQtyAdded,
            transferredUnitCost: breakRecord.transferredUnitCost,
            sourcePool: {
              id: sourcePool.id,
              onHandQty: outMovement.onHandAfter,
              avgUnitCost: outMovement.avgCostAfter,
              poolSeq: outMovement.poolSeq,
            },
            targetPool: {
              id: targetPool.id,
              onHandQty: inMovement.onHandAfter,
              avgUnitCost: inMovement.avgCostAfter,
              poolSeq: inMovement.poolSeq,
            },
          },
        };
      },
    });
  }

  async listMovements(query: ListMovementsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;

    const conditions = [];
    if (query.stockPoolId) {
      conditions.push(eq(schema.stockMovements.stockPoolId, query.stockPoolId));
    }
    if (query.movementType) {
      conditions.push(eq(schema.stockMovements.movementType, query.movementType));
    }
    if (query.from) {
      conditions.push(
        gte(schema.stockMovements.createdAt, new Date(`${query.from}T00:00:00.000+08:00`)),
      );
    }
    if (query.to) {
      conditions.push(
        lte(schema.stockMovements.createdAt, new Date(`${query.to}T23:59:59.999+08:00`)),
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [{ total }] = await this.db
      .select({ total: sql<number>`COUNT(*)::int` })
      .from(schema.stockMovements)
      .where(whereClause);

    const items = await this.db
      .select()
      .from(schema.stockMovements)
      .where(whereClause)
      .orderBy(desc(schema.stockMovements.createdAt), desc(schema.stockMovements.poolSeq))
      .limit(limit)
      .offset(offset);

    return {
      items,
      pagination: {
        page,
        limit,
        totalItems: total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async getLowStock() {
    const pools = await this.listStockPools();
    return pools.filter(
      (p) => p.isActive && parseScaled3(p.availableQty) <= parseScaled3(p.minStockQty),
    );
  }

  async getShoppingList() {
    const pools = await this.listStockPools();
    return pools
      .filter((p) => p.isActive)
      .map((p) => {
        const available3 = parseScaled3(p.availableQty);
        const target3 = parseScaled3(p.targetStockQty);
        const suggested3 = target3 > available3 ? target3 - available3 : 0n;
        const estimatedCost = computeCostIdr(parseScaled4(p.avgUnitCost), suggested3);
        return {
          stockPoolId: p.id,
          productId: p.productId,
          productName: p.productName,
          productSku: p.productSku,
          poolName: p.name,
          baseUnit: p.baseUnit,
          onHandQty: p.onHandQty,
          reservedQty: p.reservedQty,
          availableQty: p.availableQty,
          minStockQty: p.minStockQty,
          targetStockQty: p.targetStockQty,
          suggestedBuyQty: formatScaled3(suggested3),
          avgUnitCost: p.avgUnitCost,
          estimatedBuyCost: estimatedCost,
          stockHealth: p.stockHealth,
        };
      })
      .filter((item) => parseScaled3(item.suggestedBuyQty) > 0n);
  }

  async listPurchases() {
    const purchaseRows = await this.db
      .select()
      .from(schema.purchases)
      .orderBy(desc(schema.purchases.createdAt));

    if (purchaseRows.length === 0) {
      return [];
    }

    const ids = purchaseRows.map((p) => p.id);
    const items = await this.db
      .select()
      .from(schema.purchaseItems)
      .where(inArray(schema.purchaseItems.purchaseId, ids));

    const itemsByPurchase = new Map<string, Array<typeof schema.purchaseItems.$inferSelect>>();
    for (const item of items) {
      const list = itemsByPurchase.get(item.purchaseId) ?? [];
      list.push(item);
      itemsByPurchase.set(item.purchaseId, list);
    }

    return purchaseRows.map((p) => ({
      ...p,
      items: itemsByPurchase.get(p.id) ?? [],
    }));
  }

  async createPurchase(actor: AuthenticatedUser, dto: CreatePurchaseDto) {
    const supplierName = dto.supplierName.trim();
    if (!supplierName) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Nama pemasok (supplierName) tidak boleh kosong.',
      });
    }

    const preparedItems = dto.items.map((item) => {
      const qtyReceived3 = parseScaled3(item.qtyReceived);
      const baseQtyAdded3 = parseScaled3(item.baseQtyAdded);
      if (qtyReceived3 <= 0n || baseQtyAdded3 <= 0n) {
        throw new BadRequestException({
          code: 'VALIDATION_ERROR',
          message: 'qtyReceived dan baseQtyAdded harus lebih besar dari 0.',
        });
      }
      const unitCostPerBase4 = computeUnitCostPerBase4(item.lineTotalCost, baseQtyAdded3);
      return {
        productId: item.productId,
        stockPoolId: item.stockPoolId,
        productUnitId: item.productUnitId ?? null,
        purchaseUnitLabel: item.purchaseUnitLabel.trim(),
        qtyReceived: formatScaled3(qtyReceived3),
        baseQtyAdded: formatScaled3(baseQtyAdded3),
        lineTotalCost: item.lineTotalCost,
        unitCostPerBase: formatScaled4(unitCostPerBase4),
      };
    });

    const totalCost = preparedItems.reduce((sum, item) => sum + item.lineTotalCost, 0);

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const txDb = drizzle(client, { schema });

      const [purchase] = await txDb
        .insert(schema.purchases)
        .values({
          purchaseNumber: generateDocumentNumber('PO'),
          supplierName,
          status: 'DRAFT',
          totalCost,
          note: dto.note?.trim() || null,
          createdBy: actor.userId,
        })
        .returning();

      const insertedItems = await txDb
        .insert(schema.purchaseItems)
        .values(
          preparedItems.map((item) => ({
            purchaseId: purchase.id,
            ...item,
          })),
        )
        .returning();

      await insertAuditLog(txDb, {
        actorId: actor.userId,
        actorRole: actor.role,
        deviceId: actor.deviceId ?? null,
        action: 'PURCHASE_CREATED',
        entityType: 'purchase',
        entityId: purchase.id,
        afterData: {
          purchaseNumber: purchase.purchaseNumber,
          supplierName: purchase.supplierName,
          totalCost: purchase.totalCost,
          itemCount: insertedItems.length,
        },
      });

      await client.query('COMMIT');
      return { ...purchase, items: insertedItems };
    } catch (error: unknown) {
      await client.query('ROLLBACK');
      this.mapPgError(error);
    } finally {
      client.release();
    }
  }

  async receivePurchase(
    actor: AuthenticatedUser,
    purchaseId: string,
    idempotencyKey: string | undefined,
  ) {
    return this.idempotency.execute({
      idempotencyKey,
      scope: 'POST:/api/v1/purchases/:id/receive',
      actorScope: `user:${actor.userId}`,
      hashInput: { params: { id: purchaseId } },
      run: async (client, txDb) => {
        const lockedPurchaseRes = await client.query<{
          id: string;
          purchase_number: string;
          supplier_name: string;
          status: string;
          total_cost: string;
        }>(
          `SELECT id, purchase_number, supplier_name, status, total_cost
           FROM purchases
           WHERE id = $1
           FOR UPDATE`,
          [purchaseId],
        );

        const purchaseRow = lockedPurchaseRes.rows[0];
        if (!purchaseRow) {
          throw new NotFoundException({
            code: 'RESOURCE_NOT_FOUND',
            message: 'Data pembelian tidak ditemukan.',
          });
        }

        if (purchaseRow.status !== 'DRAFT') {
          throw new ConflictException({
            code: 'INVALID_STATUS_TRANSITION',
            message: `Pembelian dengan status ${purchaseRow.status} tidak dapat diterima lagi.`,
          });
        }

        const items = await txDb
          .select()
          .from(schema.purchaseItems)
          .where(eq(schema.purchaseItems.purchaseId, purchaseId))
          .orderBy(asc(schema.purchaseItems.id));

        if (items.length === 0) {
          throw new BadRequestException({
            code: 'VALIDATION_ERROR',
            message: 'Pembelian tidak memiliki item untuk diterima.',
          });
        }

        const poolIds = items.map((i) => i.stockPoolId);
        const lockedPools = await this.engine.lockStockPools(client, poolIds);

        const movementSummaries = [];
        for (const item of items) {
          const pool = lockedPools.get(item.stockPoolId)!;
          const baseQty3 = parseScaled3(item.baseQtyAdded);
          const unitCost4 = parseScaled4(item.unitCostPerBase);

          const mutation = await this.engine.applyMutation(client, txDb, pool, {
            movementType: 'PURCHASE_IN',
            qtyDelta3: baseQty3,
            reservedDelta3: 0n,
            incomingUnitCost4: unitCost4,
            referenceType: 'PURCHASE',
            referenceId: purchaseId,
            reason: `Penerimaan pembelian ${purchaseRow.purchase_number} (${purchaseRow.supplier_name})`,
            actorId: actor.userId,
            deviceId: actor.deviceId ?? null,
          });

          movementSummaries.push({
            purchaseItemId: item.id,
            stockPoolId: pool.id,
            movementId: mutation.movementId,
            poolSeq: mutation.poolSeq,
            baseQtyAdded: item.baseQtyAdded,
            onHandAfter: mutation.onHandAfter,
            avgUnitCostAfter: mutation.avgCostAfter,
          });
        }

        const now = new Date();
        const [updatedPurchase] = await txDb
          .update(schema.purchases)
          .set({
            status: 'RECEIVED',
            receivedAt: now,
            receivedBy: actor.userId,
            updatedAt: now,
          })
          .where(eq(schema.purchases.id, purchaseId))
          .returning();

        await insertAuditLog(txDb, {
          actorId: actor.userId,
          actorRole: actor.role,
          deviceId: actor.deviceId ?? null,
          action: 'PURCHASE_RECEIVED',
          entityType: 'purchase',
          entityId: updatedPurchase.id,
          beforeData: { status: 'DRAFT' },
          afterData: {
            status: 'RECEIVED',
            purchaseNumber: updatedPurchase.purchaseNumber,
            totalCost: updatedPurchase.totalCost,
            movementsCount: movementSummaries.length,
          },
        });

        return {
          statusCode: 200,
          resourceType: 'PURCHASE',
          resourceId: updatedPurchase.id,
          responseBody: {
            ...updatedPurchase,
            movements: movementSummaries,
          },
        };
      },
    });
  }
}
