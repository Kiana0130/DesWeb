import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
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

import { PAYMENT_METHODS, type PaymentMethod } from '../../payments/dto/payments.dto.js';

const DECIMAL_3_REGEX = /^\d+(?:\.\d{1,3})?$/;

export class PosSyncCatalogQueryDto {
  @ApiPropertyOptional({
    description: 'ISO-8601 timestamp delta sync; bila kosong mengembalikan snapshot katalog penuh.',
    example: '2026-12-27T00:00:00.000Z',
  })
  @IsOptional()
  @IsISO8601()
  updatedSince?: string;
}

export class PosCartItemDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  productUnitId!: string;

  @ApiProperty({ example: '2.000', description: 'Kuantitas dalam satuan jual (> 0).' })
  @IsString()
  @Matches(DECIMAL_3_REGEX)
  qty!: string;

  @ApiPropertyOptional({ example: '8991234567890', maxLength: 128, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  codeScanned?: string | null;

  @ApiPropertyOptional({
    example: 17500,
    nullable: true,
    description:
      'Opsional: harga jual baku yang diketahui klien saat draft dibuat; server menolak bila harga baku sudah berubah.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  expectedDefaultUnitPrice?: number | null;

  @ApiPropertyOptional({
    example: 16500,
    nullable: true,
    description: 'Harga khusus per satuan jual untuk baris transaksi ini saja.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  overridePrice?: number | null;

  @ApiPropertyOptional({ example: 'Langganan beli banyak', maxLength: 500, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  overrideReason?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'approvalToken dari POST /api/v1/auth/owner-approval bila override butuh persetujuan Owner.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  approvalToken?: string | null;
}

export class ValidatePosCartDto {
  @ApiProperty({ type: [PosCartItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PosCartItemDto)
  items!: PosCartItemDto[];
}

export class PosCheckoutPaymentDto {
  @ApiProperty({ enum: PAYMENT_METHODS, example: 'CASH' })
  @IsIn(PAYMENT_METHODS)
  method!: PaymentMethod;

  @ApiProperty({ example: 50000 })
  @IsInt()
  @Min(1)
  amount!: number;

  @ApiPropertyOptional({ example: 100000, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1)
  tenderedAmount?: number | null;

  @ApiPropertyOptional({ example: 'QRIS-8821', maxLength: 128, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  externalReference?: string | null;

  @ApiPropertyOptional({ maxLength: 500, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}

export class CreatePosSaleDto {
  @ApiProperty({ type: [PosCartItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PosCartItemDto)
  items!: PosCartItemDto[];

  @ApiProperty({ type: [PosCheckoutPaymentDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => PosCheckoutPaymentDto)
  payments!: PosCheckoutPaymentDto[];

  @ApiPropertyOptional({ maxLength: 1000, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string | null;
}

export class ListPosSalesQueryDto {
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

export const SALE_RETURN_TYPES = ['PARTIAL_RETURN', 'FULL_RETURN', 'REVERSAL'] as const;
export type SaleReturnType = (typeof SALE_RETURN_TYPES)[number];

export const RESTOCK_CONDITIONS = ['GOOD_RESTOCK', 'DAMAGED_NO_RESTOCK'] as const;
export type RestockCondition = (typeof RESTOCK_CONDITIONS)[number];

export const RETURN_GOODS_CATEGORIES = ['PACKAGED_SEALED', 'BULK_PERISHABLE_OPENED'] as const;
export type ReturnGoodsCategory = (typeof RETURN_GOODS_CATEGORIES)[number];

export class SaleReturnItemInputDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  saleItemId!: string;

  @ApiProperty({ example: '1.000' })
  @IsString()
  @Matches(DECIMAL_3_REGEX)
  qtyReturned!: string;

  @ApiProperty({ enum: RESTOCK_CONDITIONS, example: 'GOOD_RESTOCK' })
  @IsIn(RESTOCK_CONDITIONS)
  restockCondition!: RestockCondition;

  @ApiPropertyOptional({
    enum: RETURN_GOODS_CATEGORIES,
    default: 'PACKAGED_SEALED',
    description:
      'Klasifikasi fisik barang pada retur pelanggan (OPEN-04): PACKAGED_SEALED (tersegel utuh) atau BULK_PERISHABLE_OPENED (curah/timbang/mudah rusak/kemasan terbuka).',
  })
  @IsOptional()
  @IsIn(RETURN_GOODS_CATEGORIES)
  goodsCategory?: ReturnGoodsCategory;

  @ApiPropertyOptional({
    default: false,
    description:
      'Wajib true untuk barang BULK_PERISHABLE_OPENED karena retur hanya diterima bila barang cacat/bermasalah saat pembelian (bukan perubahan pikiran).',
  })
  @IsOptional()
  @IsBoolean()
  isDefectiveAtPurchase?: boolean;
}

export class RefundPaymentInputDto {
  @ApiProperty({ enum: PAYMENT_METHODS, example: 'CASH' })
  @IsIn(PAYMENT_METHODS)
  method!: PaymentMethod;

  @ApiProperty({ example: 17500 })
  @IsInt()
  @Min(1)
  amount!: number;

  @ApiPropertyOptional({ maxLength: 128, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  externalReference?: string | null;

  @ApiPropertyOptional({ maxLength: 500, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}

export class CreateSaleReturnDto {
  @ApiProperty({ enum: SALE_RETURN_TYPES, example: 'PARTIAL_RETURN' })
  @IsIn(SALE_RETURN_TYPES)
  returnType!: SaleReturnType;

  @ApiProperty({ example: 'Kemasan mi salah pilih oleh pembeli', maxLength: 500 })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;

  @ApiPropertyOptional({
    example: 'POS-20261227-ABCD1234',
    description: 'Nomor struk transaksi (wajib ditunjukkan pada retur barang kemasan sesuai OPEN-04 B).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(48)
  receiptNumber?: string;

  @ApiProperty({ type: [SaleReturnItemInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SaleReturnItemInputDto)
  items!: SaleReturnItemInputDto[];

  @ApiProperty({ type: [RefundPaymentInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => RefundPaymentInputDto)
  refundPayments!: RefundPaymentInputDto[];

  @ApiPropertyOptional({
    description: 'Wajib true (oleh OWNER) untuk refund CASH atas pembayaran non-tunai (OPEN-04 D).',
  })
  @IsOptional()
  @IsBoolean()
  allowCashRefundForNonCash?: boolean;

  @ApiPropertyOptional({
    description: 'Alasan persetujuan Owner untuk refund tunai atas pembayaran non-tunai.',
    maxLength: 500,
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  cashRefundApprovalReason?: string;
}
