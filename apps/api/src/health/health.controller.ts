import { Controller, Get, Req, ServiceUnavailableException } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';

import { getRequestId, type RequestWithId } from '../common/constants/request-id.constant.js';
import { ErrorResponseDto } from '../common/dto/error-response.dto.js';
import { HealthResponseDto } from './dto/health-response.dto.js';
import { HealthService } from './health.service.js';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get('live')
  @ApiOperation({
    summary: 'Liveness probe',
    description: 'Memeriksa apakah proses aplikasi API masih berjalan.',
  })
  @ApiOkResponse({
    description: 'Proses aplikasi berjalan normal.',
    type: HealthResponseDto,
  })
  getLiveness(@Req() req: RequestWithId): HealthResponseDto {
    return {
      data: this.healthService.getLiveness(),
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Get('ready')
  @ApiOperation({
    summary: 'Readiness probe',
    description:
      'Memeriksa apakah aplikasi telah selesai bootstrap dan koneksi PostgreSQL siap menerima request (MinIO belum termasuk readiness pada subtahap ini).',
  })
  @ApiOkResponse({
    description: 'Aplikasi dan PostgreSQL siap menerima request.',
    type: HealthResponseDto,
  })
  @ApiServiceUnavailableResponse({
    description: 'Aplikasi belum siap, sedang shutdown, atau koneksi PostgreSQL tidak tersedia.',
    type: ErrorResponseDto,
  })
  async getReadiness(@Req() req: RequestWithId): Promise<HealthResponseDto> {
    if (!this.healthService.isReady()) {
      throw new ServiceUnavailableException({
        code: 'SERVICE_UNAVAILABLE',
        message: 'Application is not ready to accept traffic',
      });
    }

    const dbHealthy = await this.healthService.isDatabaseReady();
    if (!dbHealthy) {
      throw new ServiceUnavailableException({
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database connection is unavailable',
      });
    }

    return {
      data: this.healthService.getReadiness(),
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }
}
