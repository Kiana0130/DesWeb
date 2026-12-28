import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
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

export const WEB_ORDER_STATUSES = [
  'baru',
  'diproses',
  'siap_diambil',
  'selesai',
  'dibatalkan',
] as const;
export type WebOrderStatus = (typeof WEB_ORDER_STATUSES)[number];

export class CreateWebOrderItemDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  productUnitId!: string;

  @ApiProperty({ example: '2.000' })
  @IsString()
  @Matches(DECIMAL_3_REGEX)
  qty!: string;
}

export class CreatePublicWebOrderDto {
  @ApiProperty({ example: 'Ibu Rahma', maxLength: 120 })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  customerName!: string;

  @ApiProperty({ example: '081234567890', maxLength: 32 })
  @IsString()
  @MinLength(6)
  @MaxLength(32)
  customerPhone!: string;

  @ApiPropertyOptional({ example: 'Sore jam 16.00 WITA', maxLength: 120, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  pickupTimeNote?: string | null;

  @ApiPropertyOptional({ example: 'Tolong pilihkan yang tanggal kedaluwarsanya jauh', maxLength: 1000, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  customerNote?: string | null;

  @ApiProperty({ type: [CreateWebOrderItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CreateWebOrderItemDto)
  items!: CreateWebOrderItemDto[];
}

export class UpdateWebOrderStatusDto {
  @ApiProperty({
    enum: ['diproses', 'siap_diambil', 'selesai', 'dibatalkan'],
    example: 'diproses',
  })
  @IsIn(['diproses', 'siap_diambil', 'selesai', 'dibatalkan'])
  orderStatus!: 'diproses' | 'siap_diambil' | 'selesai' | 'dibatalkan';

  @ApiPropertyOptional({
    example: 'Pelanggan membatalkan pesanan via WhatsApp',
    maxLength: 500,
    nullable: true,
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  cancellationReason?: string | null;
}

export class ListWebOrdersQueryDto {
  @ApiPropertyOptional({ description: 'Pencarian nomor pesanan, nama, atau nomor HP' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;

  @ApiPropertyOptional({ enum: WEB_ORDER_STATUSES })
  @IsOptional()
  @IsIn(WEB_ORDER_STATUSES)
  orderStatus?: WebOrderStatus;

  @ApiPropertyOptional({
    enum: ['unpaid', 'partially_paid', 'paid', 'partially_refunded', 'refunded'],
  })
  @IsOptional()
  @IsIn(['unpaid', 'partially_paid', 'paid', 'partially_refunded', 'refunded'])
  paymentStatus?: string;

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
