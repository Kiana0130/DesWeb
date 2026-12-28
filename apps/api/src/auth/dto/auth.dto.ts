import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'owner_utama' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  username!: string;

  @ApiProperty({ example: 'PasswordRahasia#2026' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  password!: string;

  @ApiProperty({ enum: ['WEB_ADMIN', 'POS'], example: 'WEB_ADMIN' })
  @IsIn(['WEB_ADMIN', 'POS'])
  clientType!: 'WEB_ADMIN' | 'POS';

  @ApiPropertyOptional({
    description: 'UUID v4 acak buatan aplikasi Flutter (wajib saat clientType = POS)',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  @ValidateIf((o: LoginDto) => o.clientType === 'POS')
  @IsUUID('4')
  deviceIdentifier?: string;

  @ApiPropertyOptional({
    description: 'Nama perangkat POS (wajib saat clientType = POS)',
    example: 'HP Kasir 1',
  })
  @ValidateIf((o: LoginDto) => o.clientType === 'POS')
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  deviceName?: string;

  @ApiPropertyOptional({ example: 'Android 14' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  osVersion?: string;

  @ApiPropertyOptional({ example: '1.0.0' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  appVersion?: string;
}

export class RefreshTokenDto {
  @ApiPropertyOptional({
    description:
      'Opaque refresh token untuk sesi POS Android (untuk WEB_ADMIN dibaca otomatis dari HttpOnly cookie cm_refresh_token)',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  refreshToken?: string;
}

export class LogoutDto {
  @ApiPropertyOptional({
    description: 'Opaque refresh token untuk dicabut (opsional untuk WEB_ADMIN yang memakai cookie)',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  refreshToken?: string;
}

export class SetOwnerPinDto {
  @ApiProperty({ description: 'Password akun OWNER aktif untuk verifikasi ulang.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  currentPassword!: string;

  @ApiProperty({ example: '482916', description: 'PIN persetujuan Owner tepat 6 digit angka.' })
  @IsString()
  @Matches(/^\d{6}$/, { message: 'PIN Owner harus tepat 6 digit angka.' })
  pin!: string;

  @ApiProperty({ example: '482916', description: 'Konfirmasi PIN 6 digit (harus cocok dengan pin).' })
  @IsString()
  @Matches(/^\d{6}$/, { message: 'Konfirmasi PIN Owner harus tepat 6 digit angka.' })
  confirmPin!: string;
}

export class OwnerApprovalDto {
  @ApiProperty({ example: '482916', description: 'PIN 6 digit Owner yang dimasukkan di perangkat POS.' })
  @IsString()
  @Matches(/^\d{6}$/, { message: 'PIN Owner harus tepat 6 digit angka.' })
  ownerPin!: string;

  @ApiProperty({ format: 'uuid', description: 'UUID satuan jual target override harga.' })
  @IsUUID()
  productUnitId!: string;

  @ApiProperty({
    example: 14000,
    description: 'Harga akhir per satuan (integer Rupiah > 0) yang dimintakan persetujuan.',
  })
  @IsInt()
  @Min(1)
  finalUnitPrice!: number;

  @ApiPropertyOptional({ example: 'Harga khusus pelanggan grosir', maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
