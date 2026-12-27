import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class HealthMetaDto {
  @ApiProperty({ example: 'req_0196f8f4-4c6e-7a50-98a9-6a31d7f9f2ab' })
  requestId!: string;

  @ApiProperty({ example: '2026-12-27T13:00:00.000Z' })
  timestamp!: string;
}

export class HealthStatusDataDto {
  @ApiProperty({ enum: ['ok'], example: 'ok' })
  status!: 'ok';

  @ApiProperty({ enum: ['live', 'ready'], example: 'live' })
  check!: 'live' | 'ready';

  @ApiPropertyOptional({ enum: ['up'], example: 'up' })
  database?: 'up';

  @ApiPropertyOptional({ enum: ['up'], example: 'up' })
  storage?: 'up';

  @ApiProperty({ example: 12.34 })
  uptimeSeconds!: number;
}

export class HealthResponseDto {
  @ApiProperty({ type: HealthStatusDataDto })
  data!: HealthStatusDataDto;

  @ApiProperty({ type: HealthMetaDto })
  meta!: HealthMetaDto;
}
