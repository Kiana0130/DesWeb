import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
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
