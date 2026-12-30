import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';

import { insertAuditLog } from '../common/audit/audit-log.util.js';
import type { AuthenticatedUser } from '../common/auth/auth.types.js';
import { extractPgError } from '../common/database/pg-error.util.js';
import { DRIZZLE_DB, PG_POOL } from '../database/database.constants.js';
import type { DrizzleDb } from '../database/database.provider.js';
import * as schema from '../database/schema/index.js';
import { StorageService } from '../storage/storage.service.js';
import type {
  CreateProductCodeDto,
  CreateProductDto,
  CreateProductUnitDto,
  ListProductsQueryDto,
  UpdateProductCodeDto,
  UpdateProductDto,
  UpdateProductUnitDto,
} from './dto/products.dto.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseScaled3(value: string): bigint {
  const trimmed = value.trim();
  const match = /^(-)?(\d+)(?:\.(\d{1,3}))?$/.exec(trimmed);
  if (!match) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: `Format angka desimal tidak valid: "${value}".`,
    });
  }
  const negative = Boolean(match[1]);
  const whole = BigInt(match[2]);
  const fracStr = (match[3] ?? '').padEnd(3, '0');
  const frac = BigInt(fracStr);
  const combined = whole * 1000n + frac;
  return negative ? -combined : combined;
}

function formatScaled3(scaled: bigint): string {
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const whole = abs / 1000n;
  const frac = (abs % 1000n).toString().padStart(3, '0');
  return `${negative ? '-' : ''}${whole.toString()}.${frac}`;
}

function generateInternalQrCode(): string {
  // 72-bit entropy acak yang ringkas untuk label QR rak/kemasan, tidak berisi data sensitif.
  return `CMQR-${randomBytes(9).toString('base64url').toUpperCase()}`;
}

function assertPriceBounds(sellPrice: number, originalPrice: number | null | undefined): void {
  if (!Number.isInteger(sellPrice) || sellPrice <= 0) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'Harga jual (sellPrice) harus lebih besar dari 0.',
    });
  }
  if (originalPrice !== null && originalPrice !== undefined) {
    if (!Number.isInteger(originalPrice) || originalPrice <= sellPrice) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Harga coret (originalPrice) harus lebih besar dari harga jual (sellPrice).',
      });
    }
  }
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
  };
}

@Injectable()
export class ProductsService {
  private readonly logger = new Logger(ProductsService.name);

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
    private readonly storageService: StorageService,
  ) {}

  private mapPgConstraintError(error: unknown): never {
    const pgErr = extractPgError(error);
    if (pgErr.code === '23505') {
      if (pgErr.constraint === 'products_slug_unique' || pgErr.constraint === 'products_slug_key') {
        throw new ConflictException({
          code: 'DUPLICATE_SLUG',
          message: 'Slug produk sudah digunakan.',
        });
      }
      if (pgErr.constraint === 'products_sku_unique' || pgErr.constraint === 'products_sku_key') {
        throw new ConflictException({
          code: 'DUPLICATE_CODE',
          message: 'SKU produk sudah digunakan.',
        });
      }
      if (pgErr.constraint === 'uq_product_codes_active_code') {
        throw new ConflictException({
          code: 'DUPLICATE_CODE',
          message: 'Barcode/QR aktif sudah terdaftar pada satuan produk lain.',
        });
      }
      if (pgErr.constraint === 'uq_product_units_default_web') {
        throw new ConflictException({
          code: 'VALIDATION_ERROR',
          message: 'Produk hanya boleh memiliki satu default web unit (isDefaultWebUnit=true).',
        });
      }
      if (pgErr.constraint === 'uq_stock_pools_product_name') {
        throw new ConflictException({
          code: 'VALIDATION_ERROR',
          message: 'Nama stock pool tidak boleh duplikat dalam produk yang sama.',
        });
      }
      throw new ConflictException({
        code: 'DUPLICATE_CODE',
        message: 'Data unik sudah digunakan.',
      });
    }

    if (pgErr.code === '23503') {
      if (pgErr.constraint === 'fk_product_units_stock_pool_product') {
        throw new BadRequestException({
          code: 'VALIDATION_ERROR',
          message: 'Stock pool tidak ditemukan atau bukan milik produk yang dimaksud.',
        });
      }
      if (pgErr.constraint === 'products_category_id_categories_id_fk') {
        throw new NotFoundException({
          code: 'RESOURCE_NOT_FOUND',
          message: 'Kategori produk tidak ditemukan.',
        });
      }
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Referensi data relasional tidak valid.',
      });
    }

    if (pgErr.code === '23514') {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Nilai melanggar batas integritas database (CHECK constraint).',
      });
    }

    throw error;
  }

  private async hydrateAdminProducts(productRows: Array<typeof schema.products.$inferSelect>) {
    if (productRows.length === 0) {
      return [];
    }

    const productIds = productRows.map((p) => p.id);
    const categoryIds = [...new Set(productRows.map((p) => p.categoryId))];

    const [categoryRows, poolRows, unitRows] = await Promise.all([
      this.db.select().from(schema.categories).where(inArray(schema.categories.id, categoryIds)),
      this.db
        .select()
        .from(schema.stockPools)
        .where(inArray(schema.stockPools.productId, productIds))
        .orderBy(asc(schema.stockPools.createdAt)),
      this.db
        .select()
        .from(schema.productUnits)
        .where(inArray(schema.productUnits.productId, productIds))
        .orderBy(asc(schema.productUnits.createdAt)),
    ]);

    const unitIds = unitRows.map((u) => u.id);
    const codeRows =
      unitIds.length > 0
        ? await this.db
            .select()
            .from(schema.productCodes)
            .where(inArray(schema.productCodes.productUnitId, unitIds))
            .orderBy(asc(schema.productCodes.createdAt))
        : [];

    const categoryMap = new Map(categoryRows.map((c) => [c.id, c]));
    const poolsByProduct = new Map<string, Array<typeof schema.stockPools.$inferSelect>>();
    for (const pool of poolRows) {
      const list = poolsByProduct.get(pool.productId) ?? [];
      list.push(pool);
      poolsByProduct.set(pool.productId, list);
    }

    const codesByUnit = new Map<string, Array<typeof schema.productCodes.$inferSelect>>();
    for (const code of codeRows) {
      const list = codesByUnit.get(code.productUnitId) ?? [];
      list.push(code);
      codesByUnit.set(code.productUnitId, list);
    }

    const unitsByProduct = new Map<string, Array<typeof schema.productUnits.$inferSelect>>();
    for (const unit of unitRows) {
      const list = unitsByProduct.get(unit.productId) ?? [];
      list.push(unit);
      unitsByProduct.set(unit.productId, list);
    }

    return Promise.all(
      productRows.map(async (product) => {
        const category = categoryMap.get(product.categoryId) ?? null;
        const pools = (poolsByProduct.get(product.id) ?? []).map((pool) => {
          const availableScaled = parseScaled3(pool.onHandQty) - parseScaled3(pool.reservedQty);
          return {
            id: pool.id,
            name: pool.name,
            baseUnit: pool.baseUnit,
            onHandQty: pool.onHandQty,
            reservedQty: pool.reservedQty,
            availableQty: formatScaled3(availableScaled),
            minStockQty: pool.minStockQty,
            targetStockQty: pool.targetStockQty,
            avgUnitCost: pool.avgUnitCost,
            lastMovementSeq: pool.lastMovementSeq,
            isActive: pool.isActive,
          };
        });

        const units = (unitsByProduct.get(product.id) ?? []).map((unit) => ({
          id: unit.id,
          productId: unit.productId,
          stockPoolId: unit.stockPoolId,
          name: unit.name,
          unitSymbol: unit.unitSymbol,
          deductionQty: unit.deductionQty,
          sellPrice: unit.sellPrice,
          originalPrice: unit.originalPrice,
          allowFractionalQty: unit.allowFractionalQty,
          isDefaultWebUnit: unit.isDefaultWebUnit,
          isWebVisible: unit.isWebVisible,
          isActive: unit.isActive,
          codes: (codesByUnit.get(unit.id) ?? []).map((c) => ({
            id: c.id,
            code: c.code,
            codeType: c.codeType,
            isActive: c.isActive,
            createdAt: c.createdAt,
          })),
        }));

        const signedImageUrl = await this.storageService.getSignedObjectUrl(product.imageUrl);

        return {
          id: product.id,
          sku: product.sku,
          name: product.name,
          slug: product.slug,
          categoryId: product.categoryId,
          category: category
            ? {
                id: category.id,
                name: category.name,
                slug: category.slug,
                isActive: category.isActive,
              }
            : null,
          description: product.description,
          imageUrl: signedImageUrl,
          hasImage: Boolean(product.imageUrl),
          stockMode: product.stockMode,
          isFeatured: product.isFeatured,
          isActive: product.isActive,
          createdBy: product.createdBy,
          updatedBy: product.updatedBy,
          createdAt: product.createdAt,
          updatedAt: product.updatedAt,
          stockPools: pools,
          units,
        };
      }),
    );
  }

  async getAdminProductById(id: string) {
    const [product] = await this.db
      .select()
      .from(schema.products)
      .where(eq(schema.products.id, id))
      .limit(1);

    if (!product) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'Produk tidak ditemukan.',
      });
    }

    const [hydrated] = await this.hydrateAdminProducts([product]);
    return hydrated;
  }

  async listAdminProducts(query: ListProductsQueryDto): Promise<PaginatedResult<unknown>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;

    const conditions = [];

    if (query.isActive !== undefined) {
      conditions.push(eq(schema.products.isActive, query.isActive));
    }

    if (query.featured !== undefined) {
      conditions.push(eq(schema.products.isFeatured, query.featured));
    }

    if (query.category) {
      const catFilter = query.category.trim();
      if (UUID_REGEX.test(catFilter)) {
        conditions.push(eq(schema.products.categoryId, catFilter));
      } else {
        const [cat] = await this.db
          .select({ id: schema.categories.id })
          .from(schema.categories)
          .where(eq(schema.categories.slug, catFilter.toLowerCase()))
          .limit(1);
        if (!cat) {
          return {
            items: [],
            pagination: { page, limit, totalItems: 0, totalPages: 0 },
          };
        }
        conditions.push(eq(schema.products.categoryId, cat.id));
      }
    }

    if (query.q && query.q.trim().length > 0) {
      const pattern = `%${query.q.trim()}%`;
      const searchCond = or(ilike(schema.products.name, pattern), ilike(schema.products.sku, pattern));
      if (searchCond) {
        conditions.push(searchCond);
      }
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [{ total }] = await this.db
      .select({ total: sql<number>`COUNT(*)::int` })
      .from(schema.products)
      .where(whereClause);

    const minPriceExpr = sql<number>`COALESCE((
      SELECT MIN(pu.sell_price)
      FROM product_units pu
      WHERE pu.product_id = ${schema.products.id} AND pu.is_active = true
    ), 0)`;

    const orderBy = (() => {
      switch (query.sort) {
        case 'newest':
          return [desc(schema.products.createdAt), asc(schema.products.name)];
        case 'name_asc':
          return [asc(schema.products.name)];
        case 'name_desc':
          return [desc(schema.products.name)];
        case 'price_asc':
          return [asc(minPriceExpr), asc(schema.products.name)];
        case 'price_desc':
          return [desc(minPriceExpr), asc(schema.products.name)];
        case 'featured':
        default:
          return [desc(schema.products.isFeatured), asc(schema.products.name)];
      }
    })();

    const rows = await this.db
      .select()
      .from(schema.products)
      .where(whereClause)
      .orderBy(...orderBy)
      .limit(limit)
      .offset(offset);

    const items = await this.hydrateAdminProducts(rows);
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

  async createProduct(actor: AuthenticatedUser, dto: CreateProductDto) {
    const name = dto.name.trim();
    const slug = dto.slug.trim().toLowerCase();
    const sku = dto.sku ? dto.sku.trim() : null;

    if (!name) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Nama produk tidak boleh kosong.',
      });
    }

    if (dto.stockMode === 'SHARED' && dto.stockPools.length !== 1) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Produk mode SHARED wajib memiliki tepat 1 stock pool.',
      });
    }

    const poolNamesSeen = new Set<string>();
    for (const poolDto of dto.stockPools) {
      const poolName = poolDto.name.trim();
      const baseUnit = poolDto.baseUnit.trim();
      if (!poolName || !baseUnit) {
        throw new BadRequestException({
          code: 'VALIDATION_ERROR',
          message: 'Nama stock pool dan baseUnit tidak boleh kosong.',
        });
      }
      const lowerPoolName = poolName.toLowerCase();
      if (poolNamesSeen.has(lowerPoolName)) {
        throw new BadRequestException({
          code: 'VALIDATION_ERROR',
          message: `Nama stock pool duplikat: "${poolName}".`,
        });
      }
      poolNamesSeen.add(lowerPoolName);

      const minScaled = parseScaled3(poolDto.minStockQty ?? '0.000');
      const targetScaled = parseScaled3(poolDto.targetStockQty ?? '0.000');
      if (minScaled < 0n || targetScaled < minScaled) {
        throw new BadRequestException({
          code: 'VALIDATION_ERROR',
          message: 'targetStockQty harus lebih besar atau sama dengan minStockQty (>= 0).',
        });
      }
    }

    let defaultWebUnitCount = 0;
    for (const unitDto of dto.units) {
      const idx = unitDto.stockPoolIndex ?? 0;
      if (idx < 0 || idx >= dto.stockPools.length) {
        throw new BadRequestException({
          code: 'VALIDATION_ERROR',
          message: `stockPoolIndex ${idx} di luar rentang array stockPools.`,
        });
      }
      if (parseScaled3(unitDto.deductionQty) <= 0n) {
        throw new BadRequestException({
          code: 'VALIDATION_ERROR',
          message: 'deductionQty harus lebih besar dari 0.',
        });
      }
      assertPriceBounds(unitDto.sellPrice, unitDto.originalPrice);
      if (unitDto.isDefaultWebUnit) {
        defaultWebUnitCount += 1;
      }
      if (unitDto.codes) {
        for (const codeDto of unitDto.codes) {
          if (codeDto.codeType === 'FACTORY_BARCODE' && !codeDto.code?.trim()) {
            throw new BadRequestException({
              code: 'VALIDATION_ERROR',
              message: 'Kode barcode pabrik wajib diisi untuk FACTORY_BARCODE.',
            });
          }
        }
      }
    }

    if (defaultWebUnitCount > 1) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Hanya satu satuan jual yang boleh ditetapkan sebagai isDefaultWebUnit.',
      });
    }

    const client = await this.pool.connect();
    let createdProductId: string;
    try {
      await client.query('BEGIN');
      const txDb = drizzle(client, { schema });

      const [category] = await txDb
        .select({ id: schema.categories.id })
        .from(schema.categories)
        .where(eq(schema.categories.id, dto.categoryId))
        .limit(1);

      if (!category) {
        throw new NotFoundException({
          code: 'RESOURCE_NOT_FOUND',
          message: 'Kategori produk tidak ditemukan.',
        });
      }

      const [createdProduct] = await txDb
        .insert(schema.products)
        .values({
          sku,
          name,
          slug,
          categoryId: dto.categoryId,
          description: dto.description?.trim() || null,
          imageUrl: null,
          stockMode: dto.stockMode,
          isFeatured: dto.isFeatured ?? false,
          isActive: dto.isActive ?? true,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();

      createdProductId = createdProduct.id;

      // Seluruh stock pool awal wajib dimulai dari saldo 0 (stok awal bukan melalui modul katalog).
      const insertedPools: Array<typeof schema.stockPools.$inferSelect> = [];
      for (const poolDto of dto.stockPools) {
        const minScaled = parseScaled3(poolDto.minStockQty ?? '0.000');
        const targetScaled = parseScaled3(poolDto.targetStockQty ?? '0.000');
        const [pool] = await txDb
          .insert(schema.stockPools)
          .values({
            productId: createdProduct.id,
            name: poolDto.name.trim(),
            baseUnit: poolDto.baseUnit.trim(),
            onHandQty: '0.000',
            reservedQty: '0.000',
            minStockQty: formatScaled3(minScaled),
            targetStockQty: formatScaled3(targetScaled),
            avgUnitCost: '0.0000',
            lastMovementSeq: 0,
            isActive: true,
          })
          .returning();
        insertedPools.push(pool);
      }

      const insertedUnits: Array<typeof schema.productUnits.$inferSelect> = [];
      for (const unitDto of dto.units) {
        const pool = insertedPools[unitDto.stockPoolIndex ?? 0];
        const deductionScaled = parseScaled3(unitDto.deductionQty);
        const [unit] = await txDb
          .insert(schema.productUnits)
          .values({
            productId: createdProduct.id,
            stockPoolId: pool.id,
            name: unitDto.name.trim(),
            unitSymbol: unitDto.unitSymbol.trim(),
            deductionQty: formatScaled3(deductionScaled),
            sellPrice: unitDto.sellPrice,
            originalPrice: unitDto.originalPrice ?? null,
            allowFractionalQty: unitDto.allowFractionalQty ?? false,
            isDefaultWebUnit: unitDto.isDefaultWebUnit ?? false,
            isWebVisible: unitDto.isWebVisible ?? true,
            isActive: true,
          })
          .returning();
        insertedUnits.push(unit);

        if (unitDto.codes && unitDto.codes.length > 0) {
          for (const codeDto of unitDto.codes) {
            const codeValue =
              codeDto.codeType === 'INTERNAL_QR'
                ? codeDto.code?.trim() || generateInternalQrCode()
                : codeDto.code!.trim();
            await txDb.insert(schema.productCodes).values({
              productUnitId: unit.id,
              code: codeValue,
              codeType: codeDto.codeType,
              isActive: true,
              createdBy: actor.userId,
            });
          }
        }
      }

      await insertAuditLog(txDb, {
        actorId: actor.userId,
        actorRole: actor.role,
        deviceId: actor.deviceId ?? null,
        action: 'PRODUCT_CREATED',
        entityType: 'product',
        entityId: createdProduct.id,
        afterData: {
          sku: createdProduct.sku,
          name: createdProduct.name,
          slug: createdProduct.slug,
          categoryId: createdProduct.categoryId,
          stockMode: createdProduct.stockMode,
          stockPoolCount: insertedPools.length,
          unitCount: insertedUnits.length,
        },
      });

      await client.query('COMMIT');
    } catch (error: unknown) {
      await client.query('ROLLBACK');
      this.mapPgConstraintError(error);
    } finally {
      client.release();
    }

    return this.getAdminProductById(createdProductId);
  }

  async updateProduct(actor: AuthenticatedUser, id: string, dto: UpdateProductDto) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const txDb = drizzle(client, { schema });

      const [existing] = await txDb
        .select()
        .from(schema.products)
        .where(eq(schema.products.id, id))
        .limit(1);

      if (!existing) {
        throw new NotFoundException({
          code: 'RESOURCE_NOT_FOUND',
          message: 'Produk tidak ditemukan.',
        });
      }

      if (dto.categoryId !== undefined) {
        const [category] = await txDb
          .select({ id: schema.categories.id })
          .from(schema.categories)
          .where(eq(schema.categories.id, dto.categoryId))
          .limit(1);
        if (!category) {
          throw new NotFoundException({
            code: 'RESOURCE_NOT_FOUND',
            message: 'Kategori produk tidak ditemukan.',
          });
        }
      }

      const patch: Partial<typeof schema.products.$inferInsert> = {
        updatedBy: actor.userId,
        updatedAt: new Date(),
      };

      if (dto.sku !== undefined) {
        patch.sku = dto.sku === null ? null : dto.sku.trim() || null;
      }
      if (dto.name !== undefined) {
        const trimmed = dto.name.trim();
        if (!trimmed) {
          throw new BadRequestException({
            code: 'VALIDATION_ERROR',
            message: 'Nama produk tidak boleh kosong.',
          });
        }
        patch.name = trimmed;
      }
      if (dto.slug !== undefined) {
        patch.slug = dto.slug.trim().toLowerCase();
      }
      if (dto.categoryId !== undefined) {
        patch.categoryId = dto.categoryId;
      }
      if (dto.description !== undefined) {
        patch.description = dto.description === null ? null : dto.description.trim() || null;
      }
      if (dto.isFeatured !== undefined) {
        patch.isFeatured = dto.isFeatured;
      }
      if (dto.isActive !== undefined) {
        patch.isActive = dto.isActive;
      }

      const [updated] = await txDb
        .update(schema.products)
        .set(patch)
        .where(eq(schema.products.id, id))
        .returning();

      await insertAuditLog(txDb, {
        actorId: actor.userId,
        actorRole: actor.role,
        deviceId: actor.deviceId ?? null,
        action: 'PRODUCT_UPDATED',
        entityType: 'product',
        entityId: updated.id,
        beforeData: {
          sku: existing.sku,
          name: existing.name,
          slug: existing.slug,
          categoryId: existing.categoryId,
          isFeatured: existing.isFeatured,
          isActive: existing.isActive,
        },
        afterData: {
          sku: updated.sku,
          name: updated.name,
          slug: updated.slug,
          categoryId: updated.categoryId,
          isFeatured: updated.isFeatured,
          isActive: updated.isActive,
        },
      });

      await client.query('COMMIT');
    } catch (error: unknown) {
      await client.query('ROLLBACK');
      this.mapPgConstraintError(error);
    } finally {
      client.release();
    }

    return this.getAdminProductById(id);
  }

  async createProductUnit(actor: AuthenticatedUser, productId: string, dto: CreateProductUnitDto) {
    if (parseScaled3(dto.deductionQty) <= 0n) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'deductionQty harus lebih besar dari 0.',
      });
    }
    assertPriceBounds(dto.sellPrice, dto.originalPrice);

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const txDb = drizzle(client, { schema });

      const [product] = await txDb
        .select({ id: schema.products.id })
        .from(schema.products)
        .where(eq(schema.products.id, productId))
        .limit(1);

      if (!product) {
        throw new NotFoundException({
          code: 'RESOURCE_NOT_FOUND',
          message: 'Produk tidak ditemukan.',
        });
      }

      // PostgreSQL composite FK `fk_product_units_stock_pool_product` memvalidasi langsung
      // bahwa (stock_pool_id, product_id) benar-benar milik produk yang sama.
      const [created] = await txDb
        .insert(schema.productUnits)
        .values({
          productId,
          stockPoolId: dto.stockPoolId,
          name: dto.name.trim(),
          unitSymbol: dto.unitSymbol.trim(),
          deductionQty: formatScaled3(parseScaled3(dto.deductionQty)),
          sellPrice: dto.sellPrice,
          originalPrice: dto.originalPrice ?? null,
          allowFractionalQty: dto.allowFractionalQty ?? false,
          isDefaultWebUnit: dto.isDefaultWebUnit ?? false,
          isWebVisible: dto.isWebVisible ?? true,
          isActive: true,
        })
        .returning();

      await insertAuditLog(txDb, {
        actorId: actor.userId,
        actorRole: actor.role,
        deviceId: actor.deviceId ?? null,
        action: 'PRODUCT_UNIT_CREATED',
        entityType: 'product_unit',
        entityId: created.id,
        afterData: {
          productId: created.productId,
          stockPoolId: created.stockPoolId,
          name: created.name,
          unitSymbol: created.unitSymbol,
          deductionQty: created.deductionQty,
          sellPrice: created.sellPrice,
          originalPrice: created.originalPrice,
        },
      });

      await client.query('COMMIT');
      return created;
    } catch (error: unknown) {
      await client.query('ROLLBACK');
      this.mapPgConstraintError(error);
    } finally {
      client.release();
    }
  }

  async updateProductUnit(actor: AuthenticatedUser, unitId: string, dto: UpdateProductUnitDto) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const txDb = drizzle(client, { schema });

      const [existing] = await txDb
        .select()
        .from(schema.productUnits)
        .where(eq(schema.productUnits.id, unitId))
        .limit(1);

      if (!existing) {
        throw new NotFoundException({
          code: 'RESOURCE_NOT_FOUND',
          message: 'Satuan produk tidak ditemukan.',
        });
      }

      const nextSellPrice = dto.sellPrice ?? existing.sellPrice;
      const nextOriginalPrice =
        dto.originalPrice !== undefined ? dto.originalPrice : existing.originalPrice;

      assertPriceBounds(nextSellPrice, nextOriginalPrice);

      const priceChanged =
        nextSellPrice !== existing.sellPrice || nextOriginalPrice !== existing.originalPrice;
      const trimmedReason = dto.reason?.trim() ?? '';

      if (priceChanged && trimmedReason.length === 0) {
        throw new BadRequestException({
          code: 'VALIDATION_ERROR',
          message: 'Alasan perubahan harga (reason) wajib diisi saat mengubah harga baku.',
        });
      }

      const patch: Partial<typeof schema.productUnits.$inferInsert> = {
        updatedAt: new Date(),
      };

      if (dto.name !== undefined) {
        const trimmed = dto.name.trim();
        if (!trimmed) {
          throw new BadRequestException({
            code: 'VALIDATION_ERROR',
            message: 'Nama satuan tidak boleh kosong.',
          });
        }
        patch.name = trimmed;
      }
      if (dto.unitSymbol !== undefined) {
        const trimmed = dto.unitSymbol.trim();
        if (!trimmed) {
          throw new BadRequestException({
            code: 'VALIDATION_ERROR',
            message: 'Simbol satuan tidak boleh kosong.',
          });
        }
        patch.unitSymbol = trimmed;
      }
      if (dto.deductionQty !== undefined) {
        const scaled = parseScaled3(dto.deductionQty);
        if (scaled <= 0n) {
          throw new BadRequestException({
            code: 'VALIDATION_ERROR',
            message: 'deductionQty harus lebih besar dari 0.',
          });
        }
        patch.deductionQty = formatScaled3(scaled);
      }
      if (dto.sellPrice !== undefined) {
        patch.sellPrice = dto.sellPrice;
      }
      if (dto.originalPrice !== undefined) {
        patch.originalPrice = dto.originalPrice;
      }
      if (dto.allowFractionalQty !== undefined) {
        patch.allowFractionalQty = dto.allowFractionalQty;
      }
      if (dto.isDefaultWebUnit !== undefined) {
        patch.isDefaultWebUnit = dto.isDefaultWebUnit;
      }
      if (dto.isWebVisible !== undefined) {
        patch.isWebVisible = dto.isWebVisible;
      }
      if (dto.isActive !== undefined) {
        patch.isActive = dto.isActive;
      }

      const [updated] = await txDb
        .update(schema.productUnits)
        .set(patch)
        .where(eq(schema.productUnits.id, unitId))
        .returning();

      if (priceChanged) {
        await txDb.insert(schema.priceHistories).values({
          productUnitId: updated.id,
          oldSellPrice: existing.sellPrice,
          newSellPrice: updated.sellPrice,
          oldOriginalPrice: existing.originalPrice,
          newOriginalPrice: updated.originalPrice,
          reason: trimmedReason,
          changedBy: actor.userId,
        });
      }

      await insertAuditLog(txDb, {
        actorId: actor.userId,
        actorRole: actor.role,
        deviceId: actor.deviceId ?? null,
        action: priceChanged ? 'PRODUCT_UNIT_PRICE_UPDATED' : 'PRODUCT_UNIT_UPDATED',
        entityType: 'product_unit',
        entityId: updated.id,
        beforeData: {
          name: existing.name,
          deductionQty: existing.deductionQty,
          sellPrice: existing.sellPrice,
          originalPrice: existing.originalPrice,
          isDefaultWebUnit: existing.isDefaultWebUnit,
          isWebVisible: existing.isWebVisible,
          isActive: existing.isActive,
        },
        afterData: {
          name: updated.name,
          deductionQty: updated.deductionQty,
          sellPrice: updated.sellPrice,
          originalPrice: updated.originalPrice,
          isDefaultWebUnit: updated.isDefaultWebUnit,
          isWebVisible: updated.isWebVisible,
          isActive: updated.isActive,
        },
        metadata: priceChanged ? { reason: trimmedReason } : null,
      });

      await client.query('COMMIT');
      return updated;
    } catch (error: unknown) {
      await client.query('ROLLBACK');
      this.mapPgConstraintError(error);
    } finally {
      client.release();
    }
  }

  async listPriceHistories(unitId: string) {
    const [unit] = await this.db
      .select({ id: schema.productUnits.id })
      .from(schema.productUnits)
      .where(eq(schema.productUnits.id, unitId))
      .limit(1);

    if (!unit) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'Satuan produk tidak ditemukan.',
      });
    }

    return this.db
      .select({
        id: schema.priceHistories.id,
        productUnitId: schema.priceHistories.productUnitId,
        oldSellPrice: schema.priceHistories.oldSellPrice,
        newSellPrice: schema.priceHistories.newSellPrice,
        oldOriginalPrice: schema.priceHistories.oldOriginalPrice,
        newOriginalPrice: schema.priceHistories.newOriginalPrice,
        reason: schema.priceHistories.reason,
        changedBy: schema.priceHistories.changedBy,
        createdAt: schema.priceHistories.createdAt,
      })
      .from(schema.priceHistories)
      .where(eq(schema.priceHistories.productUnitId, unitId))
      .orderBy(desc(schema.priceHistories.createdAt));
  }

  async createProductCode(actor: AuthenticatedUser, unitId: string, dto: CreateProductCodeDto) {
    let codeValue: string;
    if (dto.codeType === 'FACTORY_BARCODE') {
      const trimmed = dto.code?.trim() ?? '';
      if (!trimmed) {
        throw new BadRequestException({
          code: 'VALIDATION_ERROR',
          message: 'Kode barcode wajib diisi untuk tipe FACTORY_BARCODE.',
        });
      }
      codeValue = trimmed;
    } else {
      codeValue = dto.code?.trim() || generateInternalQrCode();
    }

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const txDb = drizzle(client, { schema });

      const [unit] = await txDb
        .select({ id: schema.productUnits.id })
        .from(schema.productUnits)
        .where(eq(schema.productUnits.id, unitId))
        .limit(1);

      if (!unit) {
        throw new NotFoundException({
          code: 'RESOURCE_NOT_FOUND',
          message: 'Satuan produk tidak ditemukan.',
        });
      }

      const [created] = await txDb
        .insert(schema.productCodes)
        .values({
          productUnitId: unitId,
          code: codeValue,
          codeType: dto.codeType,
          isActive: true,
          createdBy: actor.userId,
        })
        .returning();

      await insertAuditLog(txDb, {
        actorId: actor.userId,
        actorRole: actor.role,
        deviceId: actor.deviceId ?? null,
        action: 'PRODUCT_CODE_CREATED',
        entityType: 'product_code',
        entityId: created.id,
        afterData: {
          productUnitId: created.productUnitId,
          code: created.code,
          codeType: created.codeType,
          isActive: created.isActive,
        },
      });

      await client.query('COMMIT');
      return created;
    } catch (error: unknown) {
      await client.query('ROLLBACK');
      this.mapPgConstraintError(error);
    } finally {
      client.release();
    }
  }

  async updateProductCode(actor: AuthenticatedUser, codeId: string, dto: UpdateProductCodeDto) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const txDb = drizzle(client, { schema });

      const [existing] = await txDb
        .select()
        .from(schema.productCodes)
        .where(eq(schema.productCodes.id, codeId))
        .limit(1);

      if (!existing) {
        throw new NotFoundException({
          code: 'RESOURCE_NOT_FOUND',
          message: 'Kode produk tidak ditemukan.',
        });
      }

      const patch: Partial<typeof schema.productCodes.$inferInsert> = {
        updatedAt: new Date(),
      };

      if (dto.code !== undefined) {
        const trimmed = dto.code.trim();
        if (!trimmed) {
          throw new BadRequestException({
            code: 'VALIDATION_ERROR',
            message: 'Kode produk tidak boleh kosong.',
          });
        }
        patch.code = trimmed;
      }
      if (dto.isActive !== undefined) {
        patch.isActive = dto.isActive;
      }

      const [updated] = await txDb
        .update(schema.productCodes)
        .set(patch)
        .where(eq(schema.productCodes.id, codeId))
        .returning();

      await insertAuditLog(txDb, {
        actorId: actor.userId,
        actorRole: actor.role,
        deviceId: actor.deviceId ?? null,
        action: 'PRODUCT_CODE_UPDATED',
        entityType: 'product_code',
        entityId: updated.id,
        beforeData: { code: existing.code, isActive: existing.isActive },
        afterData: { code: updated.code, isActive: updated.isActive },
      });

      await client.query('COMMIT');
      return updated;
    } catch (error: unknown) {
      await client.query('ROLLBACK');
      this.mapPgConstraintError(error);
    } finally {
      client.release();
    }
  }

  async deactivateProductCode(actor: AuthenticatedUser, codeId: string) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const txDb = drizzle(client, { schema });

      const [existing] = await txDb
        .select()
        .from(schema.productCodes)
        .where(eq(schema.productCodes.id, codeId))
        .limit(1);

      if (!existing) {
        throw new NotFoundException({
          code: 'RESOURCE_NOT_FOUND',
          message: 'Kode produk tidak ditemukan.',
        });
      }

      const [updated] = await txDb
        .update(schema.productCodes)
        .set({ isActive: false, updatedAt: new Date() })
        .where(eq(schema.productCodes.id, codeId))
        .returning();

      await insertAuditLog(txDb, {
        actorId: actor.userId,
        actorRole: actor.role,
        deviceId: actor.deviceId ?? null,
        action: 'PRODUCT_CODE_DEACTIVATED',
        entityType: 'product_code',
        entityId: updated.id,
        beforeData: { code: existing.code, isActive: existing.isActive },
        afterData: { code: updated.code, isActive: false },
      });

      await client.query('COMMIT');
      return updated;
    } catch (error: unknown) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async uploadProductImage(actor: AuthenticatedUser, productId: string, fileBuffer: Buffer) {
    const [existing] = await this.db
      .select({
        id: schema.products.id,
        imageUrl: schema.products.imageUrl,
      })
      .from(schema.products)
      .where(eq(schema.products.id, productId))
      .limit(1);

    if (!existing) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'Produk tidak ditemukan.',
      });
    }

    const uploaded = await this.storageService.processAndUploadProductImage(productId, fileBuffer);
    let previousKey: string | null = null;

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const txDb = drizzle(client, { schema });

      const [locked] = await txDb
        .select({ id: schema.products.id, imageUrl: schema.products.imageUrl })
        .from(schema.products)
        .where(eq(schema.products.id, productId))
        .limit(1);

      if (!locked) {
        throw new NotFoundException({
          code: 'RESOURCE_NOT_FOUND',
          message: 'Produk tidak ditemukan.',
        });
      }

      previousKey = locked.imageUrl;

      await txDb
        .update(schema.products)
        .set({
          imageUrl: uploaded.objectKey,
          updatedBy: actor.userId,
          updatedAt: new Date(),
        })
        .where(eq(schema.products.id, productId));

      await insertAuditLog(txDb, {
        actorId: actor.userId,
        actorRole: actor.role,
        deviceId: actor.deviceId ?? null,
        action: 'PRODUCT_IMAGE_UPLOADED',
        entityType: 'product',
        entityId: productId,
        beforeData: { imageKey: previousKey },
        afterData: {
          imageKey: uploaded.objectKey,
          contentType: uploaded.contentType,
          sizeBytes: uploaded.sizeBytes,
        },
      });

      await client.query('COMMIT');
    } catch (error: unknown) {
      await client.query('ROLLBACK');
      // Bersihkan objek baru agar tidak menjadi orphan jika update database gagal.
      await this.storageService.deleteObject(uploaded.objectKey).catch((cleanupErr: unknown) => {
        this.logger.warn(
          `Orphan cleanup gagal untuk key=${uploaded.objectKey} (${String(cleanupErr)})`,
        );
      });
      throw error;
    } finally {
      client.release();
    }

    // Hapus objek lama setelah penyimpanan baru dan transaksi database benar-benar commit.
    if (previousKey && previousKey !== uploaded.objectKey) {
      await this.storageService.deleteObject(previousKey).catch((cleanupErr: unknown) => {
        this.logger.warn(
          `Cleanup objek lama gagal untuk key=${previousKey} (${String(cleanupErr)})`,
        );
      });
    }

    const signedUrl = await this.storageService.getSignedObjectUrl(uploaded.objectKey);
    return {
      productId,
      imageUrl: signedUrl,
      contentType: uploaded.contentType,
      sizeBytes: uploaded.sizeBytes,
    };
  }

  async deleteProductImage(actor: AuthenticatedUser, productId: string) {
    let keyToDelete: string | null;

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const txDb = drizzle(client, { schema });

      const [existing] = await txDb
        .select({ id: schema.products.id, imageUrl: schema.products.imageUrl })
        .from(schema.products)
        .where(eq(schema.products.id, productId))
        .limit(1);

      if (!existing) {
        throw new NotFoundException({
          code: 'RESOURCE_NOT_FOUND',
          message: 'Produk tidak ditemukan.',
        });
      }

      keyToDelete = existing.imageUrl;
      if (!keyToDelete) {
        await client.query('COMMIT');
        return { productId, deleted: false, imageUrl: null };
      }

      // Hapus referensi database terlebih dahulu dalam transaksi agar DB tidak pernah
      // menunjuk objek yang sudah terhapus apabila terjadi kegagalan parsial.
      await txDb
        .update(schema.products)
        .set({
          imageUrl: null,
          updatedBy: actor.userId,
          updatedAt: new Date(),
        })
        .where(eq(schema.products.id, productId));

      await insertAuditLog(txDb, {
        actorId: actor.userId,
        actorRole: actor.role,
        deviceId: actor.deviceId ?? null,
        action: 'PRODUCT_IMAGE_DELETED',
        entityType: 'product',
        entityId: productId,
        beforeData: { imageKey: keyToDelete },
        afterData: { imageKey: null },
      });

      await client.query('COMMIT');
    } catch (error: unknown) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    let storageDeleted = true;
    try {
      await this.storageService.deleteObject(keyToDelete);
    } catch {
      storageDeleted = false;
      this.logger.warn(
        `Referensi gambar produk ${productId} telah dibersihkan dari DB, namun penghapusan objek storage key=${keyToDelete} memerlukan retry cleanup.`,
      );
    }

    return {
      productId,
      deleted: true,
      storageDeleted,
      imageUrl: null,
    };
  }

  private async hydratePublicProducts(productRows: Array<typeof schema.products.$inferSelect>) {
    if (productRows.length === 0) {
      return [];
    }

    const productIds = productRows.map((p) => p.id);
    const categoryIds = [...new Set(productRows.map((p) => p.categoryId))];

    const [categoryRows, poolRows, unitRows] = await Promise.all([
      this.db
        .select({
          id: schema.categories.id,
          name: schema.categories.name,
          slug: schema.categories.slug,
        })
        .from(schema.categories)
        .where(inArray(schema.categories.id, categoryIds)),
      this.db
        .select({
          id: schema.stockPools.id,
          productId: schema.stockPools.productId,
          onHandQty: schema.stockPools.onHandQty,
          reservedQty: schema.stockPools.reservedQty,
          isActive: schema.stockPools.isActive,
        })
        .from(schema.stockPools)
        .where(inArray(schema.stockPools.productId, productIds)),
      this.db
        .select()
        .from(schema.productUnits)
        .where(
          and(
            inArray(schema.productUnits.productId, productIds),
            eq(schema.productUnits.isActive, true),
            eq(schema.productUnits.isWebVisible, true),
          ),
        )
        .orderBy(desc(schema.productUnits.isDefaultWebUnit), asc(schema.productUnits.sellPrice)),
    ]);

    const categoryMap = new Map(categoryRows.map((c) => [c.id, c]));
    const poolMap = new Map(poolRows.map((p) => [p.id, p]));
    const unitsByProduct = new Map<string, Array<typeof schema.productUnits.$inferSelect>>();
    for (const unit of unitRows) {
      const list = unitsByProduct.get(unit.productId) ?? [];
      list.push(unit);
      unitsByProduct.set(unit.productId, list);
    }

    return Promise.all(
      productRows.map(async (product) => {
        const category = categoryMap.get(product.categoryId) ?? null;
        const signedImageUrl = await this.storageService.getSignedObjectUrl(product.imageUrl);

        const units = (unitsByProduct.get(product.id) ?? []).map((unit) => {
          const pool = poolMap.get(unit.stockPoolId);
          const availableBaseScaled =
            pool && pool.isActive
              ? parseScaled3(pool.onHandQty) - parseScaled3(pool.reservedQty)
              : 0n;
          const deductionScaled = parseScaled3(unit.deductionQty);
          const availableBaseNonNeg = availableBaseScaled > 0n ? availableBaseScaled : 0n;
          const inStock = availableBaseNonNeg >= deductionScaled;

          return {
            id: unit.id,
            name: unit.name,
            unitSymbol: unit.unitSymbol,
            deductionQty: unit.deductionQty,
            sellPrice: unit.sellPrice,
            originalPrice: unit.originalPrice,
            allowFractionalQty: unit.allowFractionalQty,
            isDefaultWebUnit: unit.isDefaultWebUnit,
            availableBaseQty: formatScaled3(availableBaseNonNeg),
            inStock,
          };
        });

        const defaultUnit = units.find((u) => u.isDefaultWebUnit) ?? units[0] ?? null;

        return {
          id: product.id,
          sku: product.sku,
          name: product.name,
          slug: product.slug,
          description: product.description,
          imageUrl: signedImageUrl,
          isFeatured: product.isFeatured,
          category,
          defaultUnit,
          units,
        };
      }),
    );
  }

  async listPublicProducts(query: ListProductsQueryDto): Promise<PaginatedResult<unknown>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;

    const conditions = [
      eq(schema.products.isActive, true),
      eq(schema.categories.isActive, true),
      // Hanya tampilkan produk yang memiliki minimal 1 satuan aktif & tampil di website
      // agar produk internal (mis. Rokok) tidak muncul sebagai kartu "Rp0 / Habis".
      sql`EXISTS (
        SELECT 1
        FROM product_units pu
        WHERE pu.product_id = ${schema.products.id}
          AND pu.is_active = true
          AND pu.is_web_visible = true
      )`,
    ];

    if (query.featured !== undefined) {
      conditions.push(eq(schema.products.isFeatured, query.featured));
    }

    if (query.category) {
      const catFilter = query.category.trim();
      if (UUID_REGEX.test(catFilter)) {
        conditions.push(eq(schema.products.categoryId, catFilter));
      } else {
        conditions.push(eq(schema.categories.slug, catFilter.toLowerCase()));
      }
    }

    if (query.q && query.q.trim().length > 0) {
      const pattern = `%${query.q.trim()}%`;
      const searchCond = or(ilike(schema.products.name, pattern), ilike(schema.products.sku, pattern));
      if (searchCond) {
        conditions.push(searchCond);
      }
    }

    const whereClause = and(...conditions);

    const [{ total }] = await this.db
      .select({ total: sql<number>`COUNT(*)::int` })
      .from(schema.products)
      .innerJoin(schema.categories, eq(schema.products.categoryId, schema.categories.id))
      .where(whereClause);

    const minWebPriceExpr = sql<number>`COALESCE((
      SELECT MIN(pu.sell_price)
      FROM product_units pu
      WHERE pu.product_id = ${schema.products.id}
        AND pu.is_active = true
        AND pu.is_web_visible = true
    ), 0)`;

    const orderBy = (() => {
      switch (query.sort) {
        case 'newest':
          return [desc(schema.products.createdAt), asc(schema.products.name)];
        case 'name_asc':
          return [asc(schema.products.name)];
        case 'name_desc':
          return [desc(schema.products.name)];
        case 'price_asc':
          return [asc(minWebPriceExpr), asc(schema.products.name)];
        case 'price_desc':
          return [desc(minWebPriceExpr), asc(schema.products.name)];
        case 'featured':
        default:
          return [desc(schema.products.isFeatured), asc(schema.products.name)];
      }
    })();

    const joinedRows = await this.db
      .select({ product: schema.products })
      .from(schema.products)
      .innerJoin(schema.categories, eq(schema.products.categoryId, schema.categories.id))
      .where(whereClause)
      .orderBy(...orderBy)
      .limit(limit)
      .offset(offset);

    const items = await this.hydratePublicProducts(joinedRows.map((r) => r.product));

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

  async getPublicProductDetail(idOrSlug: string) {
    const trimmed = idOrSlug.trim();
    const matchCondition = UUID_REGEX.test(trimmed)
      ? eq(schema.products.id, trimmed)
      : eq(schema.products.slug, trimmed.toLowerCase());

    const [row] = await this.db
      .select({ product: schema.products })
      .from(schema.products)
      .innerJoin(schema.categories, eq(schema.products.categoryId, schema.categories.id))
      .where(
        and(
          matchCondition,
          eq(schema.products.isActive, true),
          eq(schema.categories.isActive, true),
          sql`EXISTS (
            SELECT 1
            FROM product_units pu
            WHERE pu.product_id = ${schema.products.id}
              AND pu.is_active = true
              AND pu.is_web_visible = true
          )`,
        ),
      )
      .limit(1);

    if (!row) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'Produk tidak ditemukan.',
      });
    }

    const [hydrated] = await this.hydratePublicProducts([row.product]);
    return hydrated;
  }

  /**
   * Hard delete permanen untuk barang yang belum pernah digunakan di transaksi komersial
   * (sale_items, web_order_items, purchase_items, owner_approval_token_consumptions).
   * Menggunakan flag transaksi lokal `app.allow_unused_product_hard_delete` untuk membersihkan
   * stock_movements/price_histories awal produk yang sama sambil mencatat audit_logs permanen.
   */
  async hardDeleteProduct(actor: AuthenticatedUser, productId: string) {
    const client = await this.pool.connect();
    let imageObjectKeyToDelete: string | null = null;
    let deletedSummary: { id: string; name: string; sku: string | null; slug: string } | null = null;

    try {
      await client.query('BEGIN');
      const txDb = drizzle(client, { schema });

      const lockedRes = await client.query<{
        id: string;
        name: string;
        sku: string | null;
        slug: string;
        image_url: string | null;
      }>(
        `SELECT id, name, sku, slug, image_url FROM products WHERE id = $1 FOR UPDATE`,
        [productId],
      );
      const productRow = lockedRes.rows[0];
      if (!productRow) {
        throw new NotFoundException({
          code: 'RESOURCE_NOT_FOUND',
          message: 'Produk tidak ditemukan.',
        });
      }

      const usageRes = await client.query<{
        sales_count: number;
        orders_count: number;
        purchases_count: number;
        approvals_count: number;
      }>(
        `SELECT
           (SELECT COUNT(*)::int FROM sale_items WHERE product_id = $1) AS sales_count,
           (SELECT COUNT(*)::int FROM web_order_items WHERE product_id = $1) AS orders_count,
           (SELECT COUNT(*)::int FROM purchase_items WHERE product_id = $1) AS purchases_count,
           (SELECT COUNT(*)::int
              FROM owner_approval_token_consumptions oatc
              JOIN product_units pu ON pu.id = oatc.product_unit_id
             WHERE pu.product_id = $1) AS approvals_count`,
        [productId],
      );
      const usage = usageRes.rows[0];
      if (
        usage &&
        (usage.sales_count > 0 ||
          usage.orders_count > 0 ||
          usage.purchases_count > 0 ||
          usage.approvals_count > 0)
      ) {
        throw new ConflictException({
          code: 'PRODUCT_IN_USE',
          message:
            'Barang ini sudah tercatat pada transaksi penjualan, pesanan website, atau pembelian sehingga tidak bisa dihapus permanen demi menjaga laporan keuangan. Gunakan tombol Nonaktifkan agar barang tidak tampil lagi.',
        });
      }

      const poolRows = await client.query<{ id: string }>(
        `SELECT id FROM stock_pools WHERE product_id = $1`,
        [productId],
      );
      const unitRows = await client.query<{ id: string }>(
        `SELECT id FROM product_units WHERE product_id = $1`,
        [productId],
      );
      const poolIds = poolRows.rows.map((r) => r.id);
      const unitIds = unitRows.rows.map((r) => r.id);

      await client.query(`SET LOCAL app.allow_unused_product_hard_delete = 'on'`);

      await client.query(`DELETE FROM package_breaks WHERE product_id = $1`, [productId]);

      if (poolIds.length > 0) {
        await client.query(`DELETE FROM stock_movements WHERE stock_pool_id = ANY($1::uuid[])`, [
          poolIds,
        ]);
      }

      if (unitIds.length > 0) {
        await client.query(`DELETE FROM price_histories WHERE product_unit_id = ANY($1::uuid[])`, [
          unitIds,
        ]);
        await client.query(`DELETE FROM product_codes WHERE product_unit_id = ANY($1::uuid[])`, [
          unitIds,
        ]);
      }

      await client.query(`DELETE FROM product_units WHERE product_id = $1`, [productId]);
      await client.query(`DELETE FROM stock_pools WHERE product_id = $1`, [productId]);
      await client.query(`DELETE FROM products WHERE id = $1`, [productId]);

      await insertAuditLog(txDb, {
        actorId: actor.userId,
        actorRole: actor.role,
        deviceId: actor.deviceId,
        action: 'PRODUCT_HARD_DELETED',
        entityType: 'product',
        entityId: productId,
        beforeData: {
          id: productRow.id,
          name: productRow.name,
          sku: productRow.sku,
          slug: productRow.slug,
          deletedPoolCount: poolIds.length,
          deletedUnitCount: unitIds.length,
        },
      });

      await client.query('COMMIT');
      imageObjectKeyToDelete =
        productRow.image_url && !productRow.image_url.startsWith('http')
          ? productRow.image_url
          : null;
      deletedSummary = {
        id: productRow.id,
        name: productRow.name,
        sku: productRow.sku,
        slug: productRow.slug,
      };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }

    if (imageObjectKeyToDelete) {
      try {
        await this.storageService.deleteObject(imageObjectKeyToDelete);
      } catch (err) {
        this.logger.warn(
          `Gagal menghapus foto MinIO untuk produk hard-deleted ${productId}: ${(err as Error).message}`,
        );
      }
    }

    return {
      deleted: true,
      product: deletedSummary,
    };
  }
}
