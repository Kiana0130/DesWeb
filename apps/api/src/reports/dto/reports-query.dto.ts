import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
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
} from 'class-validator';

import type { ReportPeriodType } from '../reports.utils.js';

export class ReportDateRangeQueryDto {
  @ApiPropertyOptional({
    enum: ['daily', 'weekly', 'monthly', 'range'],
    description: 'Mode periode WITA (Asia/Makassar).',
  })
  @IsOptional()
  @IsIn(['daily', 'weekly', 'monthly', 'range'])
  period?: ReportPeriodType;

  @ApiPropertyOptional({ example: '2026-12-01', description: 'Tanggal mulai (YYYY-MM-DD, WITA).' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'from harus berformat YYYY-MM-DD.' })
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-28', description: 'Tanggal akhir (YYYY-MM-DD, WITA).' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'to harus berformat YYYY-MM-DD.' })
  to?: string;
}

export class PaginatedReportQueryDto extends ReportDateRangeQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({ description: 'Kata kunci pencarian (nama/SKU produk).' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;
}

export class SalesByProductQueryDto extends PaginatedReportQueryDto {
  @ApiPropertyOptional({ enum: ['ALL', 'POS', 'WEB'], default: 'ALL' })
  @IsOptional()
  @IsIn(['ALL', 'POS', 'WEB'])
  channel?: 'ALL' | 'POS' | 'WEB' = 'ALL';
}

export class InventoryValuationQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({ description: 'Cari nama produk, SKU, atau nama stock pool.' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ enum: ['SHARED', 'SEPARATE'] })
  @IsOptional()
  @IsIn(['SHARED', 'SEPARATE'])
  stockMode?: 'SHARED' | 'SEPARATE';

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  lowStockOnly?: boolean = false;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  includeInactive?: boolean = false;
}

export class ReconciliationStatusQueryDto {
  @ApiPropertyOptional({
    default: true,
    description: 'Jika true, menjalankan rekonsiliasi read-only terbaru secara langsung.',
  })
  @IsOptional()
  @Transform(({ value }) => value !== false && value !== 'false' && value !== '0')
  @IsBoolean()
  runNow?: boolean = true;
}

export class AuditLogQueryDto {
  @ApiPropertyOptional({ description: 'Filter UUID aktor.' })
  @IsOptional()
  @IsUUID('4')
  actorId?: string;

  @ApiPropertyOptional({ description: 'Filter nama action (exact atau prefix).' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  action?: string;

  @ApiPropertyOptional({ description: 'Filter entity_type.' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  entityType?: string;

  @ApiPropertyOptional({ description: 'Filter UUID entity_id.' })
  @IsOptional()
  @IsUUID('4')
  entityId?: string;

  @ApiPropertyOptional({ example: '2026-12-01', description: 'Tanggal mulai (YYYY-MM-DD, WITA).' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'from harus berformat YYYY-MM-DD.' })
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-28', description: 'Tanggal akhir (YYYY-MM-DD, WITA).' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'to harus berformat YYYY-MM-DD.' })
  to?: string;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 25, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 25;
}
