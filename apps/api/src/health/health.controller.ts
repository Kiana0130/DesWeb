import { Controller, Get, Req, ServiceUnavailableException } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';

import { Public, Roles, TokenScopes } from '../common/auth/auth.decorators.js';
import { getRequestId, type RequestWithId } from '../common/constants/request-id.constant.js';
import { ErrorResponseDto } from '../common/dto/error-response.dto.js';
import { HealthResponseDto } from './dto/health-response.dto.js';
import { HealthService } from './health.service.js';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Public()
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

  @Public()
  @Get('ready')
  @ApiOperation({
    summary: 'Readiness probe',
    description:
      'Memeriksa apakah aplikasi telah selesai bootstrap serta konektivitas PostgreSQL dan Object Storage (MinIO) tersedia.',
  })
  @ApiOkResponse({
    description: 'Aplikasi, PostgreSQL, dan Object Storage siap menerima request.',
    type: HealthResponseDto,
  })
  @ApiServiceUnavailableResponse({
    description: 'Aplikasi belum siap, sedang shutdown, atau PostgreSQL/Object Storage tidak tersedia.',
    type: ErrorResponseDto,
  })
  async getReadiness(@Req() req: RequestWithId): Promise<HealthResponseDto> {
    if (!this.healthService.isReady()) {
      throw new ServiceUnavailableException({
        code: 'SERVICE_UNAVAILABLE',
        message: 'Application is not ready to accept traffic',
      });
    }

    const deps = await this.healthService.checkDependencies();
    if (!deps.database || !deps.storage) {
      const unavailable: string[] = [];
      if (!deps.database) unavailable.push('Database');
      if (!deps.storage) unavailable.push('Object storage');

      throw new ServiceUnavailableException({
        code: 'SERVICE_UNAVAILABLE',
        message: `${unavailable.join(' and ')} connection is unavailable`,
        details: [
          {
            database: deps.database ? 'up' : 'down',
            storage: deps.storage ? 'up' : 'down',
          },
        ],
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

  @Get('monitoring')
  @Roles('OWNER')
  @TokenScopes('WEB_ADMIN')
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary: 'Status monitoring operasional sistem (khusus OWNER, tanpa informasi rahasia)',
  })
  @ApiOkResponse({ description: 'Ringkasan kesehatan dependency, scheduled job, memori, dan disk.' })
  async getMonitoring(@Req() req: RequestWithId) {
    const data = await this.healthService.getOwnerMonitoringStatus();
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }
}
