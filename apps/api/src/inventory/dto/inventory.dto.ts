import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

const DECIMAL_3_REGEX = /^\d+(?:\.\d{1,3})?$/;
const DECIMAL_4_REGEX = /^\d+(?:\.\d{1,4})?$/;

export const ADJUSTMENT_DIRECTIONS = ['IN', 'OUT'] as const;
export type AdjustmentDirection = (typeof ADJUSTMENT_DIRECTIONS)[number];

export class CreateStockPoolDto {
  @ApiProperty({ example: 'Stok Eceran', maxLength: 100 })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;

  @ApiProperty({ example: 'pcs', maxLength: 32 })
  @IsString()
  @MinLength(1)
  @MaxLength(32)
  baseUnit!: string;

  @ApiPropertyOptional({ example: '10.000', default: '0.000' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_3_REGEX)
  minStockQty?: string;

  @ApiPropertyOptional({ example: '50.000', default: '0.000' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_3_REGEX)
  targetStockQty?: string;
}

/**
 * Sengaja TIDAK menyediakan onHandQty, reservedQty, avgUnitCost, atau lastMovementSeq
 * karena mutasi saldo hanya boleh melalui InventoryEngineService + stock_movements.
 */
export class UpdateStockPoolDto {
  @ApiPropertyOptional({ example: 'Stok Utama Rak A', maxLength: 100 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({ example: '15.000' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_3_REGEX)
  minStockQty?: string;

  @ApiPropertyOptional({ example: '60.000' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_3_REGEX)
  targetStockQty?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class OpeningBalanceDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  stockPoolId!: string;

  @ApiProperty({ example: '50.000', description: 'Jumlah saldo awal dalam base_unit (> 0).' })
  @IsString()
  @Matches(DECIMAL_3_REGEX)
  qty!: string;

  @ApiProperty({
    example: '2800.0000',
    description: 'Harga modal awal per 1 base_unit dalam Rupiah (presisi hingga 4 desimal, >= 0).',
  })
  @IsString()
  @Matches(DECIMAL_4_REGEX)
  unitCost!: string;

  @ApiPropertyOptional({ example: 'Stok opname awal pembukaan sistem' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class StockAdjustmentDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  stockPoolId!: string;

  @ApiProperty({ enum: ADJUSTMENT_DIRECTIONS, example: 'OUT' })
  @IsIn(ADJUSTMENT_DIRECTIONS)
  direction!: AdjustmentDirection;

  @ApiProperty({ example: '2.000', description: 'Kuantitas penyesuaian (> 0).' })
  @IsString()
  @Matches(DECIMAL_3_REGEX)
  qty!: string;

  @ApiPropertyOptional({
    example: '2800.0000',
    description: 'Opsional hanya untuk ADJUSTMENT_IN; bila kosong memakai avg_unit_cost pool saat ini.',
  })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_4_REGEX)
  unitCost?: string;

  @ApiProperty({ example: 'Kemasan sobek saat penataan rak', maxLength: 500 })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;
}

export class PackageBreakDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  sourcePoolId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  targetPoolId!: string;

  @ApiProperty({ example: '1.000', description: 'Kuantitas yang dikurangi dari sourcePool (> 0).' })
  @IsString()
  @Matches(DECIMAL_3_REGEX)
  sourceQtyDeducted!: string;

  @ApiProperty({
    example: '40.000',
    description: 'Faktor konversi dari 1 unit sourcePool ke targetPool (> 0).',
  })
  @IsString()
  @Matches(DECIMAL_3_REGEX)
  conversionFactor!: string;

  @ApiPropertyOptional({ example: 'Pecah 1 dus mi menjadi 40 bungkus eceran' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class CreatePurchaseItemDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  productId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  stockPoolId!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  productUnitId?: string | null;

  @ApiProperty({ example: 'Karton isi 40', maxLength: 64 })
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  purchaseUnitLabel!: string;

  @ApiProperty({ example: '2.000', description: 'Jumlah dalam satuan beli (> 0).' })
  @IsString()
  @Matches(DECIMAL_3_REGEX)
  qtyReceived!: string;

  @ApiProperty({ example: '80.000', description: 'Jumlah dalam base_unit pool yang ditambahkan (> 0).' })
  @IsString()
  @Matches(DECIMAL_3_REGEX)
  baseQtyAdded!: string;

  @ApiProperty({ example: 224000, description: 'Total biaya beli baris ini dalam integer Rupiah (>= 0).' })
  @IsInt()
  @Min(0)
  lineTotalCost!: number;
}

export class CreatePurchaseDto {
  @ApiProperty({ example: 'Distributor Sembako Makmur', maxLength: 160 })
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  supplierName!: string;

  @ApiPropertyOptional({ example: 'Faktur #INV-2026-081' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;

  @ApiProperty({ type: [CreatePurchaseItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CreatePurchaseItemDto)
  items!: CreatePurchaseItemDto[];
}

export class ListMovementsQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  stockPoolId?: string;

  @ApiPropertyOptional({ example: 'PURCHASE_IN' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  movementType?: string;

  @ApiPropertyOptional({ example: '2026-12-01' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class ReconcileInventoryDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Opsional: batasi rekonsiliasi ke satu stock pool tertentu.',
  })
  @IsOptional()
  @IsUUID()
  stockPoolId?: string;
}
