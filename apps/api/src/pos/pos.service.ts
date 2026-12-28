import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, sql } from 'drizzle-orm';

import { OwnerApprovalService } from '../auth/owner-approval.service.js';
import { insertAuditLog } from '../common/audit/audit-log.util.js';
import type { AuthenticatedUser } from '../common/auth/auth.types.js';
import {
  computeCostIdr,
  computeLineSubtotalIdr,
  formatScaled3,
  formatScaled4,
  isWholeScaled3,
  mulScaled3ToScaled3,
  parseScaled3,
  parseScaled4,
} from '../common/utils/decimal.util.js';
import {
  generateDocumentNumber,
  isSameMakassarOperationalDay,
} from '../common/utils/time.util.js';
import { DRIZZLE_DB } from '../database/database.constants.js';
import type { DrizzleDb } from '../database/database.provider.js';
import * as schema from '../database/schema/index.js';
import { IdempotencyService } from '../idempotency/idempotency.service.js';
import { InventoryEngineService } from '../inventory/inventory-engine.service.js';
import { PaymentsService } from '../payments/payments.service.js';
import type {
  CreatePosSaleDto,
  CreateSaleReturnDto,
  ListPosSalesQueryDto,
  PosSyncCatalogQueryDto,
  ValidatePosCartDto,
} from './dto/pos.dto.js';

const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;

@Injectable()
export class PosService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
    private readonly idempotency: IdempotencyService,
    private readonly inventoryEngine: InventoryEngineService,
    private readonly ownerApproval: OwnerApprovalService,
    private readonly paymentsService: PaymentsService,
  ) {}

  private async getMaxCashierDiscountPct(dbClient: DrizzleDb): Promise<string> {
    const [settings] = await dbClient
      .select({ maxCashierDiscountPct: schema.storeSettings.maxCashierDiscountPct })
      .from(schema.storeSettings)
      .where(sql`${schema.storeSettings.singletonGuard} = true`)
      .limit(1);
    return settings?.maxCashierDiscountPct ?? '5.00';
  }

  /**
   * Delta sync katalog untuk cache SQLite aplikasi POS Android.
   */
  async syncCatalog(query: PosSyncCatalogQueryDto) {
    const since = query.updatedSince ? new Date(query.updatedSince) : null;

    const [categoriesRows, productsRows, poolsRows, unitsRows, codesRows, maxDiscountPct] =
      await Promise.all([
        since
          ? this.db
              .select()
              .from(schema.categories)
              .where(gte(schema.categories.updatedAt, since))
              .orderBy(asc(schema.categories.sortOrder))
          : this.db.select().from(schema.categories).orderBy(asc(schema.categories.sortOrder)),
        since
          ? this.db
              .select()
              .from(schema.products)
              .where(gte(schema.products.updatedAt, since))
              .orderBy(asc(schema.products.name))
          : this.db.select().from(schema.products).orderBy(asc(schema.products.name)),
        since
          ? this.db
              .select()
              .from(schema.stockPools)
              .where(gte(schema.stockPools.updatedAt, since))
          : this.db.select().from(schema.stockPools),
        since
          ? this.db
              .select()
              .from(schema.productUnits)
              .where(gte(schema.productUnits.updatedAt, since))
          : this.db.select().from(schema.productUnits),
        since
          ? this.db
              .select()
              .from(schema.productCodes)
              .where(gte(schema.productCodes.updatedAt, since))
          : this.db.select().from(schema.productCodes),
        this.getMaxCashierDiscountPct(this.db),
      ]);

    return {
      serverTime: new Date().toISOString(),
      isDelta: Boolean(since),
      policy: {
        priceOverridePolicyMode: 'OWNER_PIN',
        maxCashierDiscountPct: maxDiscountPct,
      },
      categories: categoriesRows,
      products: productsRows,
      stockPools: poolsRows.map((p) => ({
        id: p.id,
        productId: p.productId,
        name: p.name,
        baseUnit: p.baseUnit,
        onHandQty: p.onHandQty,
        reservedQty: p.reservedQty,
        availableQty: formatScaled3(parseScaled3(p.onHandQty) - parseScaled3(p.reservedQty)),
        isActive: p.isActive,
        updatedAt: p.updatedAt,
      })),
      productUnits: unitsRows,
      productCodes: codesRows.filter((c) => c.isActive),
    };
  }

  /**
   * Lookup real-time hasil scan barcode pabrik atau QR internal -> tepat 1 product_unit aktif.
   */
  async lookupByCode(rawCode: string) {
    const code = rawCode.trim();
    if (!code) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Kode barcode/QR tidak boleh kosong.',
      });
    }

    const [row] = await this.db
      .select({
        codeRow: schema.productCodes,
        unit: schema.productUnits,
        product: schema.products,
        pool: schema.stockPools,
      })
      .from(schema.productCodes)
      .innerJoin(schema.productUnits, eq(schema.productCodes.productUnitId, schema.productUnits.id))
      .innerJoin(schema.products, eq(schema.productUnits.productId, schema.products.id))
      .innerJoin(schema.stockPools, eq(schema.productUnits.stockPoolId, schema.stockPools.id))
      .where(
        and(
          eq(schema.productCodes.code, code),
          eq(schema.productCodes.isActive, true),
          eq(schema.productUnits.isActive, true),
          eq(schema.products.isActive, true),
        ),
      )
      .limit(1);

    if (!row) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: `Barcode/QR aktif "${code}" tidak ditemukan.`,
      });
    }

    const available3 = parseScaled3(row.pool.onHandQty) - parseScaled3(row.pool.reservedQty);
    const deduction3 = parseScaled3(row.unit.deductionQty);

    return {
      code: row.codeRow.code,
      codeType: row.codeRow.codeType,
      productUnitId: row.unit.id,
      productId: row.product.id,
      stockPoolId: row.pool.id,
      productName: row.product.name,
      productSku: row.product.sku,
      unitName: row.unit.name,
      unitSymbol: row.unit.unitSymbol,
      deductionQty: row.unit.deductionQty,
      sellPrice: row.unit.sellPrice,
      originalPrice: row.unit.originalPrice,
      allowFractionalQty: row.unit.allowFractionalQty,
      availableBaseQty: formatScaled3(available3 > 0n ? available3 : 0n),
      inStock: available3 >= deduction3,
    };
  }

  /**
   * Validasi read-only keranjang POS (tidak pernah mengurangi stok atau mengonsumsi approvalToken).
   */
  async validateCart(actor: AuthenticatedUser, dto: ValidatePosCartDto) {
    if (!actor.deviceId) {
      throw new ForbiddenException({
        code: 'DEVICE_NOT_ACTIVE',
        message: 'Validasi keranjang memerlukan perangkat POS aktif.',
      });
    }

    const unitIds = [...new Set(dto.items.map((i) => i.productUnitId))];
    const rows = await this.db
      .select({
        unit: schema.productUnits,
        product: schema.products,
        pool: schema.stockPools,
      })
      .from(schema.productUnits)
      .innerJoin(schema.products, eq(schema.productUnits.productId, schema.products.id))
      .innerJoin(schema.stockPools, eq(schema.productUnits.stockPoolId, schema.stockPools.id))
      .where(inArray(schema.productUnits.id, unitIds));

    const unitMap = new Map(rows.map((r) => [r.unit.id, r]));
    const maxDiscountPct = await this.getMaxCashierDiscountPct(this.db);

    // Kumpulkan total permintaan per pool untuk cek ketersediaan agregat
    const requiredByPool = new Map<string, bigint>();
    const evaluatedItems = [];
    let allValid = true;
    let estimatedSubtotal = 0;
    let estimatedTotal = 0;

    for (const item of dto.items) {
      const issues: Array<{ code: string; message: string }> = [];
      const found = unitMap.get(item.productUnitId);
      if (!found || !found.unit.isActive || !found.product.isActive || !found.pool.isActive) {
        allValid = false;
        evaluatedItems.push({
          productUnitId: item.productUnitId,
          valid: false,
          issues: [
            {
              code: 'RESOURCE_NOT_FOUND',
              message: 'Produk atau satuan jual tidak ditemukan atau sudah tidak aktif.',
            },
          ],
        });
        continue;
      }

      const qty3 = parseScaled3(item.qty);
      if (qty3 <= 0n) {
        issues.push({ code: 'VALIDATION_ERROR', message: 'Kuantitas harus > 0.' });
      }
      if (!found.unit.allowFractionalQty && !isWholeScaled3(qty3)) {
        issues.push({
          code: 'FRACTIONAL_QTY_NOT_ALLOWED',
          message: `Satuan "${found.unit.name}" tidak mengizinkan kuantitas pecahan.`,
        });
      }

      if (item.codeScanned?.trim()) {
        const [codeRow] = await this.db
          .select({ productUnitId: schema.productCodes.productUnitId })
          .from(schema.productCodes)
          .where(
            and(
              eq(schema.productCodes.code, item.codeScanned.trim()),
              eq(schema.productCodes.isActive, true),
            ),
          )
          .limit(1);
        if (!codeRow || codeRow.productUnitId !== found.unit.id) {
          issues.push({
            code: 'VALIDATION_ERROR',
            message: 'Barcode/QR tidak cocok dengan satuan produk yang dipilih.',
          });
        }
      }

      if (
        item.expectedDefaultUnitPrice !== null &&
        item.expectedDefaultUnitPrice !== undefined &&
        item.expectedDefaultUnitPrice !== found.unit.sellPrice
      ) {
        issues.push({
          code: 'PRICE_CHANGED',
          message: `Harga baku berubah dari ${item.expectedDefaultUnitPrice} menjadi ${found.unit.sellPrice}.`,
        });
      }

      const deduction3 = parseScaled3(found.unit.deductionQty);
      const requiredBase3 = mulScaled3ToScaled3(qty3, deduction3);
      const prevPoolReq = requiredByPool.get(found.pool.id) ?? 0n;
      const cumulativeReq3 = prevPoolReq + requiredBase3;
      requiredByPool.set(found.pool.id, cumulativeReq3);

      const available3 = parseScaled3(found.pool.onHandQty) - parseScaled3(found.pool.reservedQty);
      const sufficientStock = available3 >= cumulativeReq3;
      if (!sufficientStock) {
        issues.push({
          code: 'INSUFFICIENT_STOCK',
          message: `Stok tersedia (${formatScaled3(available3)}) tidak mencukupi untuk kebutuhan (${formatScaled3(cumulativeReq3)}).`,
        });
      }

      const policy = this.ownerApproval.evaluateOverridePolicy({
        defaultUnitPrice: found.unit.sellPrice,
        overridePrice: item.overridePrice,
        poolAvgUnitCost: found.pool.avgUnitCost,
        deductionQty: found.unit.deductionQty,
        maxCashierDiscountPct: maxDiscountPct,
      });

      if (policy.isPriceOverridden && !item.overrideReason?.trim()) {
        issues.push({
          code: 'VALIDATION_ERROR',
          message: 'overrideReason wajib diisi saat menggunakan harga override.',
        });
      }

      let approvalValid = !policy.requiresOwnerApproval;
      if (policy.requiresOwnerApproval) {
        try {
          await this.ownerApproval.verifyApprovalToken(
            item.approvalToken,
            {
              cashierId: actor.userId,
              deviceId: actor.deviceId,
              productUnitId: found.unit.id,
              finalUnitPrice: policy.finalUnitPrice,
            },
            undefined, // read-only: DO NOT consume on cart validate
          );
          approvalValid = true;
        } catch {
          approvalValid = false;
          issues.push({
            code: 'OVERRIDE_APPROVAL_REQUIRED',
            message: 'Override harga memerlukan persetujuan PIN Owner yang valid.',
          });
        }
      }

      const lineDefaultSubtotal = computeLineSubtotalIdr(found.unit.sellPrice, qty3);
      const lineFinalSubtotal = computeLineSubtotalIdr(policy.finalUnitPrice, qty3);
      estimatedSubtotal += lineDefaultSubtotal;
      estimatedTotal += lineFinalSubtotal;

      if (issues.length > 0) {
        allValid = false;
      }

      evaluatedItems.push({
        productUnitId: found.unit.id,
        productName: found.product.name,
        unitName: found.unit.name,
        qty: formatScaled3(qty3),
        requiredBaseQty: formatScaled3(requiredBase3),
        availableBaseQty: formatScaled3(available3),
        sufficientStock,
        defaultUnitPrice: found.unit.sellPrice,
        finalUnitPrice: policy.finalUnitPrice,
        isPriceOverridden: policy.isPriceOverridden,
        requiresOwnerApproval: policy.requiresOwnerApproval,
        approvalValid,
        lineSubtotal: lineFinalSubtotal,
        valid: issues.length === 0,
        issues,
      });
    }

    return {
      valid: allValid,
      maxCashierDiscountPct: maxDiscountPct,
      subtotalAmount: estimatedSubtotal,
      discountOverrideTotal: estimatedSubtotal - estimatedTotal,
      totalAmount: estimatedTotal,
      items: evaluatedItems,
    };
  }

  /**
   * Checkout final POS atomik (Two-Phase Idempotency + deterministic stock pool row locking + MWA snapshot + Payment Ledger).
   */
  async checkoutSale(
    actor: AuthenticatedUser,
    idempotencyKey: string | undefined,
    dto: CreatePosSaleDto,
  ) {
    if (!actor.deviceId) {
      throw new ForbiddenException({
        code: 'DEVICE_NOT_ACTIVE',
        message: 'Checkout POS memerlukan perangkat berstatus ACTIVE.',
      });
    }
    const deviceId = actor.deviceId;

    return this.idempotency.execute({
      idempotencyKey,
      scope: 'POST:/api/v1/pos/sales',
      actorScope: `user:${actor.userId}`,
      hashInput: { body: dto },
      run: async (client, txDb) => {
        const consumedJtis: string[] = [];
        const unitIds = [...new Set(dto.items.map((i) => i.productUnitId))];
          const unitRows = await txDb
            .select({
              unit: schema.productUnits,
              product: schema.products,
            })
            .from(schema.productUnits)
            .innerJoin(schema.products, eq(schema.productUnits.productId, schema.products.id))
            .where(inArray(schema.productUnits.id, unitIds));

          const unitMap = new Map(unitRows.map((r) => [r.unit.id, r]));

          for (const item of dto.items) {
            const found = unitMap.get(item.productUnitId);
            if (!found || !found.unit.isActive || !found.product.isActive) {
              throw new NotFoundException({
                code: 'RESOURCE_NOT_FOUND',
                message: `Satuan produk ${item.productUnitId} tidak ditemukan atau tidak aktif.`,
              });
            }
          }

          // 1. Kunci seluruh stock_pools secara deterministik (ORDER BY id ASC FOR UPDATE)
          const poolIds = unitRows.map((r) => r.unit.stockPoolId);
          const lockedPools = await this.inventoryEngine.lockStockPools(client, poolIds);
          const maxDiscountPct = await this.getMaxCashierDiscountPct(txDb);

          // 2. Revalidasi penuh item, harga terbaru, stok, diskon & approval PIN Owner di backend
          let subtotalAmount = 0;
          let totalAmount = 0;
          let totalCostAmount = 0;

          const preparedLines: Array<{
            productId: string;
            productUnitId: string;
            stockPoolId: string;
            productNameSnapshot: string;
            unitNameSnapshot: string;
            codeScannedSnapshot: string | null;
            qty3: bigint;
            deductionQty3: bigint;
            baseQtyDeducted3: bigint;
            defaultUnitPrice: number;
            finalUnitPrice: number;
            isPriceOverridden: boolean;
            overrideReason: string | null;
            overrideApprovedBy: string | null;
            overrideApprovedAt: Date | null;
            overrideApprovalMethod: 'OWNER_PIN' | null;
            avgUnitCostSnapshot: string;
            lineCostTotal: number;
            lineSubtotal: number;
          }> = [];

          for (const item of dto.items) {
            const { unit, product } = unitMap.get(item.productUnitId)!;
            const pool = lockedPools.get(unit.stockPoolId)!;

            if (!pool.isActive) {
              throw new ConflictException({
                code: 'INSUFFICIENT_STOCK',
                message: `Stock pool "${pool.name}" tidak aktif.`,
              });
            }

            const qty3 = parseScaled3(item.qty);
            if (qty3 <= 0n) {
              throw new BadRequestException({
                code: 'VALIDATION_ERROR',
                message: 'Kuantitas item harus lebih besar dari 0.',
              });
            }
            if (!unit.allowFractionalQty && !isWholeScaled3(qty3)) {
              throw new UnprocessableEntityException({
                code: 'FRACTIONAL_QTY_NOT_ALLOWED',
                message: `Satuan "${unit.name}" tidak mengizinkan kuantitas desimal.`,
              });
            }

            if (item.codeScanned?.trim()) {
              const [codeRow] = await txDb
                .select({ productUnitId: schema.productCodes.productUnitId })
                .from(schema.productCodes)
                .where(
                  and(
                    eq(schema.productCodes.code, item.codeScanned.trim()),
                    eq(schema.productCodes.isActive, true),
                  ),
                )
                .limit(1);
              if (!codeRow || codeRow.productUnitId !== unit.id) {
                throw new BadRequestException({
                  code: 'VALIDATION_ERROR',
                  message: 'Barcode/QR tidak cocok dengan productUnitId.',
                });
              }
            }

            if (
              item.expectedDefaultUnitPrice !== null &&
              item.expectedDefaultUnitPrice !== undefined &&
              item.expectedDefaultUnitPrice !== unit.sellPrice
            ) {
              throw new ConflictException({
                code: 'PRICE_CHANGED',
                message: `Harga baku "${product.name} (${unit.name})" telah berubah menjadi ${unit.sellPrice}. Silakan segarkan keranjang sebelum checkout.`,
              });
            }

            const avgCostStr = formatScaled4(pool.avgUnitCost4);
            const policy = this.ownerApproval.evaluateOverridePolicy({
              defaultUnitPrice: unit.sellPrice,
              overridePrice: item.overridePrice,
              poolAvgUnitCost: avgCostStr,
              deductionQty: unit.deductionQty,
              maxCashierDiscountPct: maxDiscountPct,
            });

            if (policy.isPriceOverridden && !item.overrideReason?.trim()) {
              throw new BadRequestException({
                code: 'VALIDATION_ERROR',
                message: 'overrideReason wajib diisi untuk setiap perubahan harga khusus.',
              });
            }

            let overrideApprovedBy: string | null = null;
            let overrideApprovedAt: Date | null = null;
            let overrideApprovalMethod: 'OWNER_PIN' | null = null;

            if (policy.requiresOwnerApproval) {
              const verified = await this.ownerApproval.verifyApprovalToken(
                item.approvalToken,
                {
                  cashierId: actor.userId,
                  deviceId,
                  productUnitId: unit.id,
                  finalUnitPrice: policy.finalUnitPrice,
                },
                client, // konsumsi persisten atomik di dalam transaksi checkout
              );
              consumedJtis.push(verified.approvalJti);
              overrideApprovedBy = verified.approverId;
              overrideApprovedAt = new Date();
              overrideApprovalMethod = verified.approvalMethod;
            }

            const deduction3 = parseScaled3(unit.deductionQty);
            const baseQtyDeducted3 = mulScaled3ToScaled3(qty3, deduction3);
            const lineDefaultSubtotal = computeLineSubtotalIdr(unit.sellPrice, qty3);
            const lineSubtotal = computeLineSubtotalIdr(policy.finalUnitPrice, qty3);
            const lineCostTotal = computeCostIdr(pool.avgUnitCost4, baseQtyDeducted3);

            subtotalAmount += lineDefaultSubtotal;
            totalAmount += lineSubtotal;
            totalCostAmount += lineCostTotal;

            preparedLines.push({
              productId: product.id,
              productUnitId: unit.id,
              stockPoolId: pool.id,
              productNameSnapshot: product.name,
              unitNameSnapshot: unit.name,
              codeScannedSnapshot: item.codeScanned?.trim() || null,
              qty3,
              deductionQty3: deduction3,
              baseQtyDeducted3,
              defaultUnitPrice: unit.sellPrice,
              finalUnitPrice: policy.finalUnitPrice,
              isPriceOverridden: policy.isPriceOverridden,
              overrideReason: policy.isPriceOverridden ? item.overrideReason!.trim() : null,
              overrideApprovedBy,
              overrideApprovedAt,
              overrideApprovalMethod,
              avgUnitCostSnapshot: avgCostStr,
              lineCostTotal,
              lineSubtotal,
            });
          }

          const discountOverrideTotal = subtotalAmount - totalAmount;
          const grossProfitEstimate = totalAmount - totalCostAmount;
          const now = new Date();

          // 3. Simpan sales & sale_items
          const [sale] = await txDb
            .insert(schema.sales)
            .values({
              receiptNumber: generateDocumentNumber('POS', now),
              cashierId: actor.userId,
              deviceId,
              status: 'COMPLETED',
              paymentStatus: 'paid',
              subtotalAmount,
              discountOverrideTotal,
              totalAmount,
              totalCostAmount,
              grossProfitEstimate,
              note: dto.note?.trim() || null,
              completedAt: now,
            })
            .returning();

          await this.ownerApproval.attachSaleToConsumedTokens(client, consumedJtis, sale.id);

          const insertedItems = await txDb
            .insert(schema.saleItems)
            .values(
              preparedLines.map((line) => ({
                saleId: sale.id,
                productId: line.productId,
                productUnitId: line.productUnitId,
                stockPoolId: line.stockPoolId,
                productNameSnapshot: line.productNameSnapshot,
                unitNameSnapshot: line.unitNameSnapshot,
                codeScannedSnapshot: line.codeScannedSnapshot,
                qty: formatScaled3(line.qty3),
                deductionQtySnapshot: formatScaled3(line.deductionQty3),
                baseQtyDeducted: formatScaled3(line.baseQtyDeducted3),
                defaultUnitPrice: line.defaultUnitPrice,
                finalUnitPrice: line.finalUnitPrice,
                isPriceOverridden: line.isPriceOverridden,
                overrideReason: line.overrideReason,
                overrideApprovedBy: line.overrideApprovedBy,
                overrideApprovedAt: line.overrideApprovedAt,
                overrideApprovalMethod: line.overrideApprovalMethod,
                avgUnitCostSnapshot: line.avgUnitCostSnapshot,
                lineCostTotal: line.lineCostTotal,
                lineSubtotal: line.lineSubtotal,
              })),
            )
            .returning();

          // 4. Kurangi stok fisik secara atomik via InventoryEngineService (SALE_OUT)
          for (const line of preparedLines) {
            const pool = lockedPools.get(line.stockPoolId)!;
            await this.inventoryEngine.applyMutation(client, txDb, pool, {
              movementType: 'SALE_OUT',
              qtyDelta3: -line.baseQtyDeducted3,
              reservedDelta3: 0n,
              referenceType: 'SALE',
              referenceId: sale.id,
              reason: `Penjualan POS ${sale.receiptNumber}`,
              actorId: actor.userId,
              deviceId,
              insufficientStockDetail: {
                productUnitId: line.productUnitId,
                productName: line.productNameSnapshot,
                unitName: line.unitNameSnapshot,
                requestedBaseQty: formatScaled3(line.baseQtyDeducted3),
              },
            });
          }

          // 5. Catat pembayaran masuk (single / split, wajib lunas) via PaymentsService
          const insertedPayments = await this.paymentsService.recordPosSalePayments(
            txDb,
            actor,
            sale.id,
            totalAmount,
            dto.payments,
          );

          // 6. Catat audit log checkout & setiap override harga
          await insertAuditLog(txDb, {
            actorId: actor.userId,
            actorRole: actor.role,
            deviceId,
            action: 'POS_SALE_COMPLETED',
            entityType: 'sale',
            entityId: sale.id,
            afterData: {
              receiptNumber: sale.receiptNumber,
              totalAmount: sale.totalAmount,
              totalCostAmount: sale.totalCostAmount,
              grossProfitEstimate: sale.grossProfitEstimate,
              itemCount: insertedItems.length,
              paymentCount: insertedPayments.length,
              overriddenCount: preparedLines.filter((l) => l.isPriceOverridden).length,
            },
          });

          for (const line of preparedLines) {
            if (line.isPriceOverridden) {
              await insertAuditLog(txDb, {
                actorId: actor.userId,
                actorRole: actor.role,
                deviceId,
                action: 'POS_PRICE_OVERRIDDEN',
                entityType: 'sale',
                entityId: sale.id,
                afterData: {
                  productUnitId: line.productUnitId,
                  defaultUnitPrice: line.defaultUnitPrice,
                  finalUnitPrice: line.finalUnitPrice,
                  overrideReason: line.overrideReason,
                  overrideApprovedBy: line.overrideApprovedBy,
                  overrideApprovalMethod: line.overrideApprovalMethod,
                },
              });
            }
          }

          return {
            statusCode: 201,
            resourceType: 'SALE',
            resourceId: sale.id,
            responseBody: {
              sale,
              items: insertedItems,
              payments: insertedPayments,
            },
          };
      },
    });
  }

  async listSales(actor: AuthenticatedUser, query: ListPosSalesQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;

    const whereClause = actor.role === 'OWNER' ? undefined : eq(schema.sales.cashierId, actor.userId);

    const [{ total }] = await this.db
      .select({ total: sql<number>`COUNT(*)::int` })
      .from(schema.sales)
      .where(whereClause);

    const rows = await this.db
      .select()
      .from(schema.sales)
      .where(whereClause)
      .orderBy(desc(schema.sales.completedAt))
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

  async getSaleReceipt(actor: AuthenticatedUser, saleId: string) {
    const [sale] = await this.db
      .select()
      .from(schema.sales)
      .where(eq(schema.sales.id, saleId))
      .limit(1);

    if (!sale) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'Transaksi POS tidak ditemukan.',
      });
    }

    if (actor.role !== 'OWNER' && sale.cashierId !== actor.userId) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_ROLE',
        message: 'Kasir hanya dapat melihat struk transaksi miliknya sendiri.',
      });
    }

    const [items, payments, storeProfile] = await Promise.all([
      this.db.select().from(schema.saleItems).where(eq(schema.saleItems.saleId, saleId)),
      this.db.select().from(schema.payments).where(eq(schema.payments.saleId, saleId)),
      this.db
        .select({
          storeName: schema.storeSettings.storeName,
          address: schema.storeSettings.address,
          phone: schema.storeSettings.phone,
          receiptHeader: schema.storeSettings.receiptHeader,
          receiptFooter: schema.storeSettings.receiptFooter,
          timezone: schema.storeSettings.timezone,
        })
        .from(schema.storeSettings)
        .where(sql`${schema.storeSettings.singletonGuard} = true`)
        .limit(1),
    ]);

    return {
      store: storeProfile[0] ?? { storeName: 'Cahaya Maspul', timezone: 'Asia/Makassar' },
      sale,
      items,
      payments,
    };
  }

  /**
   * Eksekusi REVERSAL, PARTIAL_RETURN, atau FULL_RETURN POS secara atomik (khusus OWNER, OPEN-04).
   */
  async createSaleReturn(
    actor: AuthenticatedUser,
    saleId: string,
    idempotencyKey: string | undefined,
    dto: CreateSaleReturnDto,
  ) {
    if (actor.role !== 'OWNER') {
      throw new ForbiddenException({
        code: 'FORBIDDEN_ROLE',
        message: 'Hanya OWNER yang dapat mengotorisasi retur atau reversal transaksi selesai.',
      });
    }

    const reason = dto.reason.trim();
    if (!reason) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Alasan retur/reversal (reason) wajib diisi.',
      });
    }

    return this.idempotency.execute({
      idempotencyKey,
      scope: 'POST:/api/v1/pos/sales/:id/returns',
      actorScope: `user:${actor.userId}`,
      hashInput: { params: { id: saleId }, body: dto },
      run: async (client, txDb) => {
        // 1. Kunci baris `sales` FOR UPDATE agar dua retur paralel tidak pernah melebihi kuantitas/total bayar!
        const saleLockRes = await client.query<{
          id: string;
          receipt_number: string;
          status: string;
          payment_status: string;
          total_amount: string;
          completed_at: Date;
        }>(
          `SELECT id, receipt_number, status, payment_status, total_amount::text, completed_at
           FROM sales
           WHERE id = $1
           FOR UPDATE`,
          [saleId],
        );

        const saleRow = saleLockRes.rows[0];
        if (!saleRow) {
          throw new NotFoundException({
            code: 'RESOURCE_NOT_FOUND',
            message: 'Transaksi POS tidak ditemukan.',
          });
        }

        if (saleRow.status === 'REVERSED' || saleRow.status === 'FULLY_RETURNED') {
          throw new ConflictException({
            code: 'INVALID_STATUS_TRANSITION',
            message: `Transaksi berstatus ${saleRow.status} tidak dapat diretur/dibalik lagi.`,
          });
        }

        const now = new Date();
        const completedAt = new Date(saleRow.completed_at);

        // 2. Validasi kebijakan OPEN-04 berdasarkan jenis retur/reversal
        if (dto.returnType === 'REVERSAL') {
          // A. REVERSAL hanya diperbolehkan pada hari kalender operasional Asia/Makassar yang sama
          if (!isSameMakassarOperationalDay(completedAt, now)) {
            throw new UnprocessableEntityException({
              code: 'RETURN_POLICY_VIOLATION',
              message:
                'REVERSAL kesalahan input kasir hanya diperbolehkan pada hari kalender operasional Asia/Makassar yang sama dengan tanggal transaksi.',
            });
          }
          if (saleRow.status !== 'COMPLETED') {
            throw new ConflictException({
              code: 'INVALID_STATUS_TRANSITION',
              message: 'REVERSAL hanya dapat dilakukan pada transaksi yang belum pernah diretur sebagian.',
            });
          }
        } else {
          // B. Retur pelanggan wajib menunjukkan struk transaksi yang cocok
          if (!dto.receiptNumber?.trim() || dto.receiptNumber.trim() !== saleRow.receipt_number) {
            throw new UnprocessableEntityException({
              code: 'RETURN_POLICY_VIOLATION',
              message:
                'Retur transaksi wajib menunjukkan nomor struk (receiptNumber) yang valid dan cocok dengan transaksi.',
            });
          }
        }

        // Kunci seluruh sale_items transaksi ini
        await client.query(`SELECT id FROM sale_items WHERE sale_id = $1 ORDER BY id ASC FOR UPDATE`, [
          saleId,
        ]);

        const saleItemRows = await txDb
          .select({
            saleItem: schema.saleItems,
            unitAllowFractional: schema.productUnits.allowFractionalQty,
          })
          .from(schema.saleItems)
          .innerJoin(
            schema.productUnits,
            eq(schema.saleItems.productUnitId, schema.productUnits.id),
          )
          .where(eq(schema.saleItems.saleId, saleId));

        const saleItemMap = new Map(saleItemRows.map((r) => [r.saleItem.id, r]));

        // Hitung kuantitas yang sudah pernah diretur sebelumnya per sale_item_id
        const prevRetRes = await client.query<{ sale_item_id: string; sum_qty: string }>(
          `SELECT sale_item_id, COALESCE(SUM(qty_returned), 0)::text AS sum_qty
           FROM sale_return_items
           WHERE sale_id = $1
           GROUP BY sale_item_id`,
          [saleId],
        );
        const alreadyReturnedMap = new Map<string, bigint>();
        for (const r of prevRetRes.rows) {
          alreadyReturnedMap.set(r.sale_item_id, parseScaled3(r.sum_qty));
        }

        // Cek duplikasi saleItemId di dalam request yang sama
        const requestedByItem = new Map<string, bigint>();
        const preparedReturnItems: Array<{
          saleItem: typeof schema.saleItems.$inferSelect;
          qtyReturned3: bigint;
          baseQtyRestocked3: bigint;
          refundLineAmount: number;
          restockCondition: 'GOOD_RESTOCK' | 'DAMAGED_NO_RESTOCK';
        }> = [];

        let totalRefundAmount = 0;
        const poolsToLock = new Set<string>();

        for (const reqItem of dto.items) {
          const found = saleItemMap.get(reqItem.saleItemId);
          if (!found) {
            throw new BadRequestException({
              code: 'VALIDATION_ERROR',
              message: `saleItemId ${reqItem.saleItemId} bukan bagian dari transaksi ini.`,
            });
          }

          const qtyReturned3 = parseScaled3(reqItem.qtyReturned);
          if (qtyReturned3 <= 0n) {
            throw new BadRequestException({
              code: 'VALIDATION_ERROR',
              message: 'qtyReturned harus lebih besar dari 0.',
            });
          }

          if (!found.unitAllowFractional && !isWholeScaled3(qtyReturned3)) {
            throw new UnprocessableEntityException({
              code: 'FRACTIONAL_QTY_NOT_ALLOWED',
              message: `Satuan "${found.saleItem.unitNameSnapshot}" tidak mengizinkan kuantitas retur pecahan.`,
            });
          }

          const prevInReq = requestedByItem.get(reqItem.saleItemId) ?? 0n;
          const totalReqForItem3 = prevInReq + qtyReturned3;
          requestedByItem.set(reqItem.saleItemId, totalReqForItem3);

          const purchasedQty3 = parseScaled3(found.saleItem.qty);
          const alreadyReturned3 = alreadyReturnedMap.get(reqItem.saleItemId) ?? 0n;
          const remainingQty3 = purchasedQty3 - alreadyReturned3;

          if (totalReqForItem3 > remainingQty3) {
            throw new UnprocessableEntityException({
              code: 'RETURN_QTY_EXCEEDED',
              message: `Kuantitas retur (${formatScaled3(totalReqForItem3)}) untuk "${found.saleItem.productNameSnapshot}" melebihi sisa kuantitas yang dapat diretur (${formatScaled3(remainingQty3)}).`,
            });
          }

          // Validasi kebijakan OPEN-04 B & C pada RETURN (non-REVERSAL)
          if (dto.returnType !== 'REVERSAL') {
            const category = reqItem.goodsCategory ?? 'PACKAGED_SEALED';
            if (category === 'BULK_PERISHABLE_OPENED') {
              // C. Curah/timbang/mudah rusak/kemasan terbuka: tidak menerima retur perubahan pikiran;
              // hanya jika cacat saat pembelian -> wajib DAMAGED_NO_RESTOCK!
              if (!reqItem.isDefectiveAtPurchase) {
                throw new UnprocessableEntityException({
                  code: 'RETURN_POLICY_VIOLATION',
                  message:
                    'Barang curah, timbang, mudah rusak, atau kemasan terbuka tidak menerima retur karena perubahan pikiran. Retur hanya diterima jika terbukti cacat/bermasalah saat pembelian (isDefectiveAtPurchase=true).',
                });
              }
              if (reqItem.restockCondition !== 'DAMAGED_NO_RESTOCK') {
                throw new UnprocessableEntityException({
                  code: 'RETURN_POLICY_VIOLATION',
                  message:
                    'Barang cacat/terbuka/mudah rusak wajib dicatat sebagai DAMAGED_NO_RESTOCK agar tidak menambah stok layak jual.',
                });
              }
            } else {
              // B. Barang kemasan tersegel utuh: maks 2 x 24 jam (48 jam) sejak pembelian
              const elapsedMs = now.getTime() - completedAt.getTime();
              if (elapsedMs > FORTY_EIGHT_HOURS_MS) {
                throw new UnprocessableEntityException({
                  code: 'RETURN_POLICY_VIOLATION',
                  message:
                    'Batas waktu retur barang kemasan maksimal 2 x 24 jam (48 jam) sejak pembelian telah terlampaui.',
                });
              }
              if (found.unitAllowFractional && reqItem.restockCondition === 'GOOD_RESTOCK') {
                throw new UnprocessableEntityException({
                  code: 'RETURN_POLICY_VIOLATION',
                  message:
                    'Produk timbang/curah (allowFractionalQty=true) tidak dapat di-restock sebagai barang kemasan tersegel (GOOD_RESTOCK); gunakan klasifikasi BULK_PERISHABLE_OPENED + DAMAGED_NO_RESTOCK bila cacat saat pembelian.',
                });
              }
            }
          }

          const deduction3 = parseScaled3(found.saleItem.deductionQtySnapshot);
          const baseQtyRestocked3 =
            reqItem.restockCondition === 'GOOD_RESTOCK'
              ? mulScaled3ToScaled3(qtyReturned3, deduction3)
              : 0n;

          // Proporsional terhadap lineSubtotal saat full return, atau finalUnitPrice * qtyReturned
          const refundLineAmount =
            qtyReturned3 === purchasedQty3 && alreadyReturned3 === 0n
              ? found.saleItem.lineSubtotal
              : computeLineSubtotalIdr(found.saleItem.finalUnitPrice, qtyReturned3);

          totalRefundAmount += refundLineAmount;
          if (reqItem.restockCondition === 'GOOD_RESTOCK') {
            poolsToLock.add(found.saleItem.stockPoolId);
          }

          preparedReturnItems.push({
            saleItem: found.saleItem,
            qtyReturned3,
            baseQtyRestocked3,
            refundLineAmount,
            restockCondition: reqItem.restockCondition,
          });
        }

        // Cek apakah seluruh sisa item transaksi ikut dikembalikan (wajib penuh untuk REVERSAL / FULL_RETURN)
        let allItemsFullyReturned = true;
        for (const r of saleItemRows) {
          const purchased3 = parseScaled3(r.saleItem.qty);
          const prevRet3 = alreadyReturnedMap.get(r.saleItem.id) ?? 0n;
          const reqNow3 = requestedByItem.get(r.saleItem.id) ?? 0n;
          if (prevRet3 + reqNow3 < purchased3) {
            allItemsFullyReturned = false;
            break;
          }
        }

        if ((dto.returnType === 'REVERSAL' || dto.returnType === 'FULL_RETURN') && !allItemsFullyReturned) {
          throw new UnprocessableEntityException({
            code: 'RETURN_POLICY_VIOLATION',
            message: `${dto.returnType} harus mengembalikan seluruh sisa item pada transaksi ini.`,
          });
        }

        // 3. Kunci stock_pools secara deterministik (ORDER BY id ASC FOR UPDATE)
        const lockedPools = await this.inventoryEngine.lockStockPools(client, [...poolsToLock]);

        const hasAnyGoodRestock = preparedReturnItems.some(
          (i) => i.restockCondition === 'GOOD_RESTOCK',
        );

        // 4. Simpan sale_returns & sale_return_items
        const [saleReturn] = await txDb
          .insert(schema.saleReturns)
          .values({
            returnNumber: generateDocumentNumber(
              dto.returnType === 'REVERSAL' ? 'REV' : 'RET',
              now,
            ),
            saleId,
            returnType: dto.returnType,
            reason,
            totalRefundAmount,
            restockItems: hasAnyGoodRestock,
            requestedBy: actor.userId,
            authorizedBy: actor.userId,
            authorizedAt: now,
          })
          .returning();

        const insertedReturnItems = await txDb
          .insert(schema.saleReturnItems)
          .values(
            preparedReturnItems.map((item) => ({
              saleReturnId: saleReturn.id,
              saleId,
              saleItemId: item.saleItem.id,
              qtyReturned: formatScaled3(item.qtyReturned3),
              baseQtyRestocked: formatScaled3(item.baseQtyRestocked3),
              refundLineAmount: item.refundLineAmount,
              restockCondition: item.restockCondition,
            })),
          )
          .returning();

        // 5. Restock atomik ONLY untuk GOOD_RESTOCK (SALE_RETURN_IN + MWA historis);
        //    DAMAGED_NO_RESTOCK TIDAK menambah on_hand_qty!
        for (const item of preparedReturnItems) {
          if (item.restockCondition === 'GOOD_RESTOCK' && item.baseQtyRestocked3 > 0n) {
            const pool = lockedPools.get(item.saleItem.stockPoolId)!;
            await this.inventoryEngine.applyMutation(client, txDb, pool, {
              movementType: 'SALE_RETURN_IN',
              qtyDelta3: item.baseQtyRestocked3,
              reservedDelta3: 0n,
              incomingUnitCost4: parseScaled4(item.saleItem.avgUnitCostSnapshot),
              referenceType: 'SALE_RETURN',
              referenceId: saleReturn.id,
              reason: `${dto.returnType} ${saleReturn.returnNumber}: ${reason}`,
              actorId: actor.userId,
              deviceId: actor.deviceId ?? null,
            });
          }
        }

        // 6. Catat refund keluar pada ledger payments (OPEN-04 D) & hitung payment_status baru
        const refundResult = await this.paymentsService.recordSaleReturnRefunds(client, txDb, actor, {
          saleId,
          saleReturnId: saleReturn.id,
          totalRefundAmount,
          refundPayments: dto.refundPayments,
          allowCashRefundForNonCash: dto.allowCashRefundForNonCash,
          cashRefundApprovalReason: dto.cashRefundApprovalReason,
        });

        const nextSaleStatus =
          dto.returnType === 'REVERSAL'
            ? 'REVERSED'
            : allItemsFullyReturned
              ? 'FULLY_RETURNED'
              : 'PARTIALLY_RETURNED';

        await txDb
          .update(schema.sales)
          .set({
            status: nextSaleStatus,
            paymentStatus: refundResult.newSalePaymentStatus,
          })
          .where(eq(schema.sales.id, saleId));

        // 7. Catat audit log
        await insertAuditLog(txDb, {
          actorId: actor.userId,
          actorRole: actor.role,
          deviceId: actor.deviceId ?? null,
          action: dto.returnType === 'REVERSAL' ? 'POS_SALE_REVERSED' : 'POS_SALE_RETURNED',
          entityType: 'sale_return',
          entityId: saleReturn.id,
          beforeData: {
            saleId,
            saleStatus: saleRow.status,
            salePaymentStatus: saleRow.payment_status,
          },
          afterData: {
            returnNumber: saleReturn.returnNumber,
            returnType: saleReturn.returnType,
            totalRefundAmount: saleReturn.totalRefundAmount,
            saleStatus: nextSaleStatus,
            salePaymentStatus: refundResult.newSalePaymentStatus,
            goodRestockCount: preparedReturnItems.filter((i) => i.restockCondition === 'GOOD_RESTOCK')
              .length,
            damagedNoRestockCount: preparedReturnItems.filter(
              (i) => i.restockCondition === 'DAMAGED_NO_RESTOCK',
            ).length,
          },
          metadata: {
            reason,
            usedCashForNonCashOverride: refundResult.usedCashForNonCashOverride,
            ...(refundResult.usedCashForNonCashOverride
              ? { cashRefundApprovalReason: dto.cashRefundApprovalReason?.trim() }
              : {}),
          },
        });

        return {
          statusCode: 201,
          resourceType: 'SALE_RETURN',
          resourceId: saleReturn.id,
          responseBody: {
            saleReturn,
            items: insertedReturnItems,
            refundPayments: refundResult.insertedPayments,
            sale: {
              id: saleId,
              status: nextSaleStatus,
              paymentStatus: refundResult.newSalePaymentStatus,
            },
          },
        };
      },
    });
  }
}
