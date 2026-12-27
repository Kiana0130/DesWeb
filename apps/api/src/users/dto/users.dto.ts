import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

import { USERNAME_PATTERN } from '../../common/security/password.util.js';

export class CreateCashierDto {
  @ApiProperty({
    description: 'Username unik lowercase untuk akun CASHIER (3-64 karakter)',
    example: 'kasir_ani',
  })
  @IsString()
  @Matches(USERNAME_PATTERN, {
    message:
      'Username harus huruf kecil (lowercase), 3-64 karakter (huruf kecil, angka, titik, underscore, atau strip).',
  })
  username!: string;

  @ApiProperty({ example: 'Ani Keluarga' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  fullName!: string;

  @ApiProperty({ minLength: 8, maxLength: 128, example: 'KasirRahasia#2026' })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;
}

export class UpdateUserDto {
  @ApiPropertyOptional({ example: 'Ani Maspul' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  fullName?: string;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({
    description: 'Password baru untuk reset password oleh Owner (min. 8 karakter)',
    minLength: 8,
    maxLength: 128,
  })
  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password?: string;
}
