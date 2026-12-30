import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

import {
  SHOPPING_SOURCE_CHANNELS,
  type ShoppingSourceChannel,
} from '../../database/schema/shopping-notes.schema.js';

export class ListShoppingNotesQueryDto {
  @ApiPropertyOptional({ enum: SHOPPING_SOURCE_CHANNELS })
  @IsOptional()
  @IsIn(SHOPPING_SOURCE_CHANNELS)
  sourceChannel?: ShoppingSourceChannel;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return undefined;
    if (typeof value === 'boolean') return value;
    return String(value).toLowerCase() === 'true';
  })
  @IsBoolean()
  includeBought?: boolean;
}

export class CreateShoppingNoteDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  productId?: string | null;

  @ApiProperty({ example: 'Telur Ayam', maxLength: 200 })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  itemName!: string;

  @ApiProperty({ example: '20 rak', maxLength: 80 })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  qtyLabel!: string;

  @ApiPropertyOptional({ enum: SHOPPING_SOURCE_CHANNELS, default: 'BENGALON' })
  @IsOptional()
  @IsIn(SHOPPING_SOURCE_CHANNELS)
  sourceChannel?: ShoppingSourceChannel;

  @ApiPropertyOptional({ example: 'Sales Pak Budi / merk Darmi', maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  supplierOrNote?: string | null;
}

export class UpdateShoppingNoteDto {
  @ApiPropertyOptional({ example: 'Telur Ayam', maxLength: 200 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  itemName?: string;

  @ApiPropertyOptional({ example: '15 rak', maxLength: 80 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  qtyLabel?: string;

  @ApiPropertyOptional({ enum: SHOPPING_SOURCE_CHANNELS })
  @IsOptional()
  @IsIn(SHOPPING_SOURCE_CHANNELS)
  sourceChannel?: ShoppingSourceChannel;

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  supplierOrNote?: string | null;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isBought?: boolean;
}
