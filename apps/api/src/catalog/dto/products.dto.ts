import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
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

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DECIMAL_3_REGEX = /^\d+(?:\.\d{1,3})?$/;

export const STOCK_MODES = ['SHARED', 'SEPARATE'] as const;
export type StockMode = (typeof STOCK_MODES)[number];

export const PRODUCT_CODE_TYPES = ['FACTORY_BARCODE', 'INTERNAL_QR'] as const;
export type ProductCodeType = (typeof PRODUCT_CODE_TYPES)[number];

export class CreateInitialStockPoolDto {
  @ApiProperty({ example: 'Stok Utama', maxLength: 100 })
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
  @Matches(DECIMAL_3_REGEX, {
    message: 'minStockQty harus angka non-negatif dengan maksimal 3 angka di belakang koma.',
  })
  minStockQty?: string;

  @ApiPropertyOptional({ example: '50.000', default: '0.000' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_3_REGEX, {
    message: 'targetStockQty harus angka non-negatif dengan maksimal 3 angka di belakang koma.',
  })
  targetStockQty?: string;
}

export class CreateInitialProductCodeDto {
  @ApiProperty({ enum: PRODUCT_CODE_TYPES, example: 'FACTORY_BARCODE' })
  @IsIn(PRODUCT_CODE_TYPES)
  codeType!: ProductCodeType;

  @ApiPropertyOptional({
    example: '8991234567890',
    description: 'Wajib untuk FACTORY_BARCODE; opsional untuk INTERNAL_QR (auto-generate bila kosong).',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  code?: string;
}

export class CreateInitialProductUnitDto {
  @ApiPropertyOptional({
    example: 0,
    default: 0,
    description: 'Indeks 0-based ke array stockPools pada payload pembuatan produk.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  stockPoolIndex?: number;

  @ApiProperty({ example: 'Bungkus Satuan', maxLength: 100 })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;

  @ApiProperty({ example: 'bks', maxLength: 32 })
  @IsString()
  @MinLength(1)
  @MaxLength(32)
  unitSymbol!: string;

  @ApiProperty({ example: '1.000', description: 'Pengurangan dari stock_pool per 1 satuan jual (> 0).' })
  @IsString()
  @Matches(DECIMAL_3_REGEX, {
    message: 'deductionQty harus angka desimal positif dengan maksimal 3 angka di belakang koma.',
  })
  deductionQty!: string;

  @ApiProperty({ example: 3500, description: 'Harga jual baku dalam integer Rupiah (> 0).' })
  @IsInt()
  @Min(1)
  sellPrice!: number;

  @ApiPropertyOptional({
    example: 4000,
    nullable: true,
    description: 'Harga coret opsional (harus > sellPrice bila diisi).',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  originalPrice?: number | null;

  @ApiPropertyOptional({ example: false, default: false })
  @IsOptional()
  @IsBoolean()
  allowFractionalQty?: boolean;

  @ApiPropertyOptional({ example: true, default: false })
  @IsOptional()
  @IsBoolean()
  isDefaultWebUnit?: boolean;

  @ApiPropertyOptional({ example: true, default: true })
  @IsOptional()
  @IsBoolean()
  isWebVisible?: boolean;

  @ApiPropertyOptional({ type: [CreateInitialProductCodeDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => CreateInitialProductCodeDto)
  codes?: CreateInitialProductCodeDto[];
}

export class CreateProductDto {
  @ApiPropertyOptional({ example: 'MI-GRG-001', maxLength: 64, nullable: true })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  sku?: string | null;

  @ApiProperty({ example: 'Mi Instan Goreng Original', maxLength: 160 })
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  name!: string;

  @ApiProperty({ example: 'mi-instan-goreng-original', maxLength: 160 })
  @IsString()
  @Matches(SLUG_REGEX, {
    message: 'slug harus lowercase alfanumerik dipisahkan tanda hubung (-).',
  })
  @MaxLength(160)
  slug!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  categoryId!: string;

  @ApiPropertyOptional({ example: 'Mi instan goreng kemasan standar.', nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiProperty({ enum: STOCK_MODES, example: 'SHARED' })
  @IsIn(STOCK_MODES)
  stockMode!: StockMode;

  @ApiPropertyOptional({ example: false, default: false })
  @IsOptional()
  @IsBoolean()
  isFeatured?: boolean;

  @ApiPropertyOptional({ example: true, default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiProperty({
    type: [CreateInitialStockPoolDto],
    description:
      'Stock pool awal produk (saldo selalu dimulai dari 0). Mode SHARED tepat 1 pool; SEPARATE minimal 1 pool.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => CreateInitialStockPoolDto)
  stockPools!: CreateInitialStockPoolDto[];

  @ApiProperty({
    type: [CreateInitialProductUnitDto],
    description: 'Satuan jual awal yang mengacu ke stockPools di atas.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => CreateInitialProductUnitDto)
  units!: CreateInitialProductUnitDto[];
}

export class UpdateProductDto {
  @ApiPropertyOptional({ example: 'MI-GRG-002', maxLength: 64, nullable: true })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  sku?: string | null;

  @ApiPropertyOptional({ example: 'Mi Instan Goreng Spesial', maxLength: 160 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  name?: string;

  @ApiPropertyOptional({ example: 'mi-instan-goreng-spesial', maxLength: 160 })
  @IsOptional()
  @IsString()
  @Matches(SLUG_REGEX, {
    message: 'slug harus lowercase alfanumerik dipisahkan tanda hubung (-).',
  })
  @MaxLength(160)
  slug?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional({ example: 'Deskripsi baru.', nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isFeatured?: boolean;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateProductUnitDto {
  @ApiProperty({ format: 'uuid', description: 'Stock pool milik produk yang sama.' })
  @IsUUID()
  stockPoolId!: string;

  @ApiProperty({ example: 'Pack Isi 5', maxLength: 100 })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;

  @ApiProperty({ example: 'pack', maxLength: 32 })
  @IsString()
  @MinLength(1)
  @MaxLength(32)
  unitSymbol!: string;

  @ApiProperty({ example: '5.000' })
  @IsString()
  @Matches(DECIMAL_3_REGEX, {
    message: 'deductionQty harus angka desimal positif dengan maksimal 3 angka di belakang koma.',
  })
  deductionQty!: string;

  @ApiProperty({ example: 16500 })
  @IsInt()
  @Min(1)
  sellPrice!: number;

  @ApiPropertyOptional({ example: 17500, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1)
  originalPrice?: number | null;

  @ApiPropertyOptional({ example: false, default: false })
  @IsOptional()
  @IsBoolean()
  allowFractionalQty?: boolean;

  @ApiPropertyOptional({ example: false, default: false })
  @IsOptional()
  @IsBoolean()
  isDefaultWebUnit?: boolean;

  @ApiPropertyOptional({ example: true, default: true })
  @IsOptional()
  @IsBoolean()
  isWebVisible?: boolean;
}

/**
 * Sengaja TIDAK menyediakan `productId` atau `stockPoolId` agar relasi historis
 * satuan jual tidak pernah dapat dipindahkan ke produk atau stock pool lain.
 */
export class UpdateProductUnitDto {
  @ApiPropertyOptional({ example: 'Pack Isi 5 Promo', maxLength: 100 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({ example: 'pack', maxLength: 32 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(32)
  unitSymbol?: string;

  @ApiPropertyOptional({ example: '5.000' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_3_REGEX, {
    message: 'deductionQty harus angka desimal positif dengan maksimal 3 angka di belakang koma.',
  })
  deductionQty?: string;

  @ApiPropertyOptional({ example: 17000, description: 'Perubahan harga wajib menyertakan reason.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  sellPrice?: number;

  @ApiPropertyOptional({
    example: 18000,
    nullable: true,
    description: 'Perubahan harga coret wajib menyertakan reason.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  originalPrice?: number | null;

  @ApiPropertyOptional({ example: 'Penyesuaian harga distributor bulan ini.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  allowFractionalQty?: boolean;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  isDefaultWebUnit?: boolean;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isWebVisible?: boolean;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateProductCodeDto {
  @ApiProperty({ enum: PRODUCT_CODE_TYPES, example: 'FACTORY_BARCODE' })
  @IsIn(PRODUCT_CODE_TYPES)
  codeType!: ProductCodeType;

  @ApiPropertyOptional({
    example: '8991234567890',
    description: 'Wajib untuk FACTORY_BARCODE; opsional untuk INTERNAL_QR (auto-generate acak bila kosong).',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  code?: string;
}

export class UpdateProductCodeDto {
  @ApiPropertyOptional({ example: '8991234567899' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  code?: string;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export const PRODUCT_SORT_OPTIONS = [
  'featured',
  'newest',
  'name_asc',
  'name_desc',
  'price_asc',
  'price_desc',
] as const;
export type ProductSortOption = (typeof PRODUCT_SORT_OPTIONS)[number];

export class ListProductsQueryDto {
  @ApiPropertyOptional({ description: 'Pencarian berdasarkan nama atau SKU produk' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;

  @ApiPropertyOptional({ description: 'Filter kategori menggunakan slug atau UUID' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  category?: string;

  @ApiPropertyOptional({ description: 'Filter produk unggulan (true/false)' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === 'true' || value === true) return true;
    if (value === 'false' || value === false) return false;
    return value;
  })
  @IsBoolean()
  featured?: boolean;

  @ApiPropertyOptional({ description: 'Filter status aktif (hanya berlaku pada endpoint admin)' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === 'true' || value === true) return true;
    if (value === 'false' || value === false) return false;
    return value;
  })
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ enum: PRODUCT_SORT_OPTIONS, default: 'featured' })
  @IsOptional()
  @IsIn(PRODUCT_SORT_OPTIONS)
  sort?: ProductSortOption;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
