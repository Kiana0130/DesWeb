import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export const PAYMENT_METHODS = ['CASH', 'BANK_TRANSFER', 'QRIS_MANUAL'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_DIRECTIONS = ['IN', 'OUT'] as const;
export type PaymentDirection = (typeof PAYMENT_DIRECTIONS)[number];

export class RecordWebOrderPaymentDto {
  @ApiProperty({ enum: PAYMENT_DIRECTIONS, example: 'IN' })
  @IsIn(PAYMENT_DIRECTIONS)
  direction!: PaymentDirection;

  @ApiProperty({ enum: PAYMENT_METHODS, example: 'BANK_TRANSFER' })
  @IsIn(PAYMENT_METHODS)
  method!: PaymentMethod;

  @ApiPropertyOptional({
    enum: ['PENDING', 'COMPLETED'],
    default: 'COMPLETED',
    description: 'PENDING hanya berlaku untuk direction = IN (menunggu konfirmasi bukti bayar).',
  })
  @IsOptional()
  @IsIn(['PENDING', 'COMPLETED'])
  status?: 'PENDING' | 'COMPLETED';

  @ApiProperty({ example: 50000, description: 'Nominal pembayaran/refund dalam integer Rupiah (> 0).' })
  @IsInt()
  @Min(1)
  amount!: number;

  @ApiPropertyOptional({
    example: 50000,
    nullable: true,
    description: 'Wajib untuk method = CASH dan direction = IN (>= amount).',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  tenderedAmount?: number | null;

  @ApiPropertyOptional({ example: 'TRF-BRI-9921', maxLength: 128, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  externalReference?: string | null;

  @ApiPropertyOptional({ example: 'DP 50% via transfer bank', maxLength: 500, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;

  @ApiPropertyOptional({
    description:
      'Wajib true (oleh OWNER) jika melakukan refund CASH untuk pesanan yang dibayar non-tunai (OPEN-04 D).',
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

export class CancelPaymentDto {
  @ApiProperty({ example: 'Bukti transfer tidak masuk ke rekening toko', maxLength: 500 })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;
}
