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
      'Memeriksa apakah aplikasi telah selesai bootstrap dan siap menerima request (tanpa pengecekan database atau object storage pada subtahap bootstrap ini).',
  })
  @ApiOkResponse({
    description: 'Aplikasi siap menerima request.',
    type: HealthResponseDto,
  })
  @ApiServiceUnavailableResponse({
    description: 'Aplikasi belum siap atau sedang melakukan shutdown.',
    type: ErrorResponseDto,
  })
  getReadiness(@Req() req: RequestWithId): HealthResponseDto {
    if (!this.healthService.isReady()) {
      throw new ServiceUnavailableException({
        code: 'SERVICE_UNAVAILABLE',
        message: 'Application is not ready to accept traffic',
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
