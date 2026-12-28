import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';

export class UpdateStoreSettingsDto {
  @ApiPropertyOptional({ example: 'Cahaya Maspul' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  storeName?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  address?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  whatsapp?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  openingHours?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  mapUrl?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  mapEmbedUrl?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  receiptHeader?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  receiptFooter?: string | null;

  @ApiPropertyOptional({
    description:
      'Batas maksimal perangkat POS aktif (>= 1 dan tidak boleh lebih kecil dari jumlah perangkat ACTIVE saat ini)',
    example: 5,
    minimum: 1,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  maxActivePosDevices?: number;

  @ApiPropertyOptional({
    description:
      'Batas persentase diskon kasir tanpa persetujuan Owner (0.00 s.d. 100.00, nilai awal 5.00; OPEN-03)',
    example: '5.00',
  })
  @IsOptional()
  @IsString()
  @Matches(/^\d{1,3}(?:\.\d{1,2})?$/, {
    message: 'maxCashierDiscountPct harus angka persentase 0.00 hingga 100.00.',
  })
  maxCashierDiscountPct?: string;
}
